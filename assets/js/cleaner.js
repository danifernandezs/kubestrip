/*!
 * kubestrip — cleaner.js
 * Pure cleanup logic for Kubernetes / OpenShift manifests.
 *
 * Works in the browser (exposes window.KubestripCleaner) and in Node
 * (module.exports) so the rules can be unit-tested without a DOM.
 */
(function (root, factory) {
  'use strict';

  var jsyaml = root.jsyaml;
  if (!jsyaml && typeof require === 'function') {
    try {
      jsyaml = require('../vendor/js-yaml.umd.min.js');
    } catch (err) {
      /* leave null: clean() reports a readable error */
    }
  }

  var api = factory(jsyaml);
  root.KubestripCleaner = api;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (jsyaml) {
  'use strict';

  var SERVER_META_FIELDS = [
    'managedFields',
    'uid',
    'resourceVersion',
    'generation',
    'creationTimestamp',
    'selfLink'
  ];

  var OWNERSHIP_FIELDS = ['ownerReferences', 'finalizers'];

  // Anchors and aliases are rare in Kubernetes manifests. Cap alias resolution
  // at load time so a tiny alias bomb cannot burn memory; normal files with a
  // handful of anchors stay well below this limit.
  var MAX_ALIASES = 50;

  // Only these kinds have a pod/job template whose server-assigned metadata
  // we clean. Other kinds (CRDs, custom resources) may use spec.template for
  // arbitrary user data and must be left alone.
  var WORKLOAD_KINDS = {
    Deployment: true,
    DeploymentConfig: true,
    StatefulSet: true,
    DaemonSet: true,
    ReplicaSet: true,
    ReplicationController: true,
    Job: true,
    CronJob: true
  };

  // Kubernetes reads manifests with YAML 1.1 semantics (go-yaml v2):
  // - a leading-zero integer such as 0644 is octal (420), not decimal 644
  // - `<<: *anchor` merges the referenced mapping into the current one
  // - integers outside Number's safe range must not lose precision
  // Keep CORE_SCHEMA for everything else (dates and yes/no/on/off stay
  // strings) and add only the YAML 1.1 integer and merge tags.
  var YAML_INT_PATTERN = /^(?:[-+]?0b[0-1_]+|[-+]?0[0-7_]+|[-+]?0x[0-9a-fA-F_]+|[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+|[-+]?(?:0|[1-9][0-9_]*))$/;
  var LOAD_SCHEMA = null;
  var DUMP_SCHEMA = null;

  if (jsyaml) {
    var baseSchema = jsyaml.CORE_SCHEMA || jsyaml.JSON_SCHEMA;
    var intTag = jsyaml.intYaml11Tag;
    var dumpSchema = jsyaml.DUMP_SCHEMA;

    if (
      typeof BigInt === 'function' &&
      jsyaml.defineScalarTag &&
      intTag &&
      dumpSchema &&
      typeof dumpSchema.withTags === 'function'
    ) {
      var MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

      // Use BigInt(...) calls instead of `1n` literals so this file still
      // parses in engines without BigInt support (the fallback tag is used).
      var BIG_ZERO = BigInt(0);
      var BIG_ONE = BigInt(1);
      var BIG_SIXTY = BigInt(60);

      var parseExactInt = function (source) {
        var value = source.replace(/_/g, '');
        var sign = BIG_ONE;
        if (value.charAt(0) === '-' || value.charAt(0) === '+') {
          if (value.charAt(0) === '-') {
            sign = BigInt(-1);
          }
          value = value.slice(1);
        }
        var abs;
        if (value.startsWith('0b')) {
          abs = BigInt('0b' + value.slice(2));
        } else if (value.startsWith('0x')) {
          abs = BigInt('0x' + value.slice(2));
        } else if (value.indexOf(':') !== -1) {
          abs = BIG_ZERO;
          var parts = value.split(':');
          for (var p = 0; p < parts.length; p++) {
            abs = abs * BIG_SIXTY + BigInt(parts[p]);
          }
        } else if (value !== '0' && value.charAt(0) === '0') {
          abs = BigInt('0o' + value.slice(1));
        } else {
          abs = BigInt(value || '0');
        }
        return sign * abs;
      };

      intTag = jsyaml.defineScalarTag('tag:yaml.org,2002:int', {
        implicit: true,
        implicitFirstChars: ['-', '+', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'],
        checkPattern: function (source) {
          return YAML_INT_PATTERN.test(source);
        },
        resolve: function (source) {
          if (!YAML_INT_PATTERN.test(source)) {
            return jsyaml.NOT_RESOLVED;
          }
          // Long digit runs fall back to strings (as the vendor number tag
          // does when Number overflows) so BigInt cannot block for seconds.
          if (source.length > 1024) {
            return jsyaml.NOT_RESOLVED;
          }
          var exact;
          try {
            exact = parseExactInt(source);
          } catch (err) {
            // e.g. `0b_` / `0x_`: loose YAML 1.1 pattern with no digits.
            return jsyaml.NOT_RESOLVED;
          }
          if (exact >= -MAX_SAFE && exact <= MAX_SAFE) {
            return Number(exact);
          }
          return exact;
        },
        identify: function (value) {
          if (typeof value === 'bigint') {
            return true;
          }
          return (
            typeof value === 'number' &&
            Number.isInteger(value) &&
            !Object.is(value, -0) &&
            value.toString(10).indexOf('e') < 0
          );
        },
        represent: function (value) {
          return value.toString(10);
        }
      });

      dumpSchema = dumpSchema.withTags({
        tagName: intTag.tagName,
        nodeKind: intTag.nodeKind,
        implicit: intTag.implicit,
        matchByTagPrefix: intTag.matchByTagPrefix,
        implicitFirstChars: intTag.implicitFirstChars,
        resolve: intTag.resolve,
        // Keep quoting strings that YAML 1.1 (or core) could read as integers.
        checkPattern: function (source) {
          return (
            jsyaml.intYaml11Tag.checkPattern(source) ||
            (jsyaml.intCoreTag ? jsyaml.intCoreTag.checkPattern(source) : false)
          );
        },
        identify: intTag.identify,
        represent: intTag.represent,
        representTagName: intTag.representTagName
      });
    }

    LOAD_SCHEMA =
      baseSchema && typeof baseSchema.withTags === 'function'
        ? jsyaml.mergeTag && intTag
          ? baseSchema.withTags(jsyaml.mergeTag, intTag)
          : baseSchema
        : baseSchema;
    DUMP_SCHEMA = dumpSchema || null;
  }

  var TOOLING_ANNOTATIONS = [
    // kubectl
    'kubectl.kubernetes.io/last-applied-configuration',
    // Deployment controller
    'deployment.kubernetes.io/revision',
    // OpenShift DeploymentConfig / Deployment controllers
    'openshift.io/encoded-deployment-config',
    'openshift.io/deployment-config.latest-version',
    'openshift.io/deployment-config.name',
    'openshift.io/deployment.name',
    'openshift.io/deployment.phase',
    'openshift.io/deployment.replicas',
    'openshift.io/deployment.status-reason',
    'openshift.io/generated-by',
    // SecurityContextConstraint assigned by the cluster
    'openshift.io/scc'
  ];

  var GROUPS = [
    {
      id: 'serverMeta',
      label: 'Server metadata',
      hint: 'managedFields, uid, resourceVersion, generation, creationTimestamp, selfLink'
    },
    {
      id: 'status',
      label: 'Status',
      hint: 'The live status block'
    },
    {
      id: 'annotations',
      label: 'Tooling annotations',
      hint: 'kubectl, deployment and OpenShift generated annotations'
    },
    {
      id: 'ownership',
      label: 'Ownership & lifecycle',
      hint: 'ownerReferences and finalizers'
    }
  ];

  var DEFAULTS = {
    serverMeta: true,
    status: true,
    annotations: true,
    ownership: true
  };

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function isK8sObject(doc) {
    return isPlainObject(doc) && typeof doc.kind === 'string' && typeof doc.apiVersion === 'string';
  }

  function isList(doc) {
    if (typeof doc.kind !== 'string') {
      return false;
    }
    if (doc.kind !== 'List' && !/List$/.test(doc.kind)) {
      return false;
    }
    return doc.items === undefined || doc.items === null || Array.isArray(doc.items);
  }

  function bump(stats, group) {
    stats.removed += 1;
    stats.byGroup[group] += 1;
  }

  function cleanTemplateMetadata(meta, stats) {
    var removed = 0;
    for (var i = 0; i < SERVER_META_FIELDS.length; i++) {
      var field = SERVER_META_FIELDS[i];
      if (has(meta, field)) {
        delete meta[field];
        bump(stats, 'serverMeta');
        removed += 1;
      }
    }
    return removed;
  }

  // Removes server-assigned metadata from a pod template (or job template):
  // spec.template, CronJob's spec.jobTemplate, or spec.jobTemplate.spec.template.
  // Labels, annotations and any other template metadata are left untouched.
  function cleanTemplate(template, stats) {
    if (!isPlainObject(template) || !isPlainObject(template.metadata)) {
      return;
    }
    var removed = cleanTemplateMetadata(template.metadata, stats);
    if (removed > 0 && Object.keys(template.metadata).length === 0) {
      delete template.metadata;
    }
  }

  function cleanWorkloadTemplates(obj, stats) {
    var spec = obj.spec;
    if (!isPlainObject(spec)) {
      return;
    }

    // Deployment, DeploymentConfig, StatefulSet, DaemonSet, ReplicaSet,
    // ReplicationController, Job and friends.
    cleanTemplate(spec.template, stats);

    // CronJob: spec.jobTemplate.metadata and spec.jobTemplate.spec.template.metadata.
    if (isPlainObject(spec.jobTemplate)) {
      cleanTemplate(spec.jobTemplate, stats);
      if (isPlainObject(spec.jobTemplate.spec)) {
        cleanTemplate(spec.jobTemplate.spec.template, stats);
      }
    }
  }

  function cleanObject(obj, opts, stats) {
    stats.detected += 1;
    if (!isList(obj)) {
      stats.objects += 1;
    }

    var meta = isPlainObject(obj.metadata) ? obj.metadata : null;
    var removedFromMeta = 0;

    if (opts.serverMeta && meta) {
      for (var i = 0; i < SERVER_META_FIELDS.length; i++) {
        var field = SERVER_META_FIELDS[i];
        if (has(meta, field)) {
          delete meta[field];
          bump(stats, 'serverMeta');
          removedFromMeta += 1;
        }
      }
    }

    // Templates are only cleaned for the workload kinds that have a pod
    // template; other objects (CRDs) may use spec.template for user data.
    if (opts.serverMeta && has(WORKLOAD_KINDS, obj.kind)) {
      cleanWorkloadTemplates(obj, stats);
    }

    if (opts.status && has(obj, 'status')) {
      delete obj.status;
      bump(stats, 'status');
    }

    if (opts.annotations && meta && isPlainObject(meta.annotations)) {
      var annotations = meta.annotations;
      var removedAnnotations = 0;
      for (var j = 0; j < TOOLING_ANNOTATIONS.length; j++) {
        var key = TOOLING_ANNOTATIONS[j];
        if (has(annotations, key)) {
          delete annotations[key];
          bump(stats, 'annotations');
          removedAnnotations += 1;
        }
      }
      removedFromMeta += removedAnnotations;
      if (removedAnnotations > 0 && Object.keys(annotations).length === 0) {
        delete meta.annotations;
      }
    }

    if (opts.ownership && meta) {
      for (var k = 0; k < OWNERSHIP_FIELDS.length; k++) {
        var own = OWNERSHIP_FIELDS[k];
        if (has(meta, own)) {
          delete meta[own];
          bump(stats, 'ownership');
          removedFromMeta += 1;
        }
      }
    }

    // Only drop a now-empty metadata map if this pass actually removed
    // something from it; untouched `metadata: {}` stays as authored.
    if (meta && removedFromMeta > 0 && Object.keys(meta).length === 0) {
      delete obj.metadata;
    }
  }

  function cleanValue(value, opts, stats) {
    if (!isK8sObject(value)) {
      return;
    }
    cleanObject(value, opts, stats);
    if (isList(value) && Array.isArray(value.items)) {
      for (var i = 0; i < value.items.length; i++) {
        cleanValue(value.items[i], opts, stats);
      }
    }
  }

  function resolveOptions(options) {
    var opts = {};
    for (var i = 0; i < GROUPS.length; i++) {
      var id = GROUPS[i].id;
      opts[id] = options && has(options, id) ? !!options[id] : DEFAULTS[id];
    }
    return opts;
  }

  function clean(input, options) {
    var opts = resolveOptions(options);
    var stats = {
      detected: 0,
      objects: 0,
      removed: 0,
      byGroup: { serverMeta: 0, status: 0, annotations: 0, ownership: 0 }
    };

    function emptyResult() {
      return {
        ok: true,
        empty: true,
        output: '',
        docs: 0,
        objects: 0,
        removed: 0,
        byGroup: stats.byGroup,
        untouched: false
      };
    }

    if (!jsyaml) {
      return {
        ok: false,
        error: {
          code: 'parser-missing',
          message: 'The YAML parser failed to load.',
          line: null,
          column: null
        }
      };
    }

    if (typeof input !== 'string' || input.trim() === '') {
      return emptyResult();
    }

    var parsed;
    try {
      parsed = jsyaml.loadAll(input, {
        schema: LOAD_SCHEMA || jsyaml.CORE_SCHEMA || jsyaml.JSON_SCHEMA,
        maxAliases: MAX_ALIASES
      });
    } catch (err) {
      var mark = err && err.mark;
      return {
        ok: false,
        error: {
          code: 'parse',
          message: String((err && (err.reason || err.message)) || 'Invalid YAML'),
          line: mark && typeof mark.line === 'number' ? mark.line + 1 : null,
          column: mark && typeof mark.column === 'number' ? mark.column + 1 : null
        }
      };
    }

    var docs = [];
    for (var i = 0; i < parsed.length; i++) {
      if (parsed[i] !== null && parsed[i] !== undefined) {
        docs.push(parsed[i]);
      }
    }

    if (docs.length === 0) {
      // Non-blank input made only of comments or null documents: leave it alone.
      return {
        ok: true,
        empty: false,
        output: input,
        docs: 0,
        objects: 0,
        removed: 0,
        byGroup: stats.byGroup,
        untouched: true
      };
    }

    for (var d = 0; d < docs.length; d++) {
      if (isK8sObject(docs[d])) {
        cleanValue(docs[d], opts, stats);
      }
    }

    // Not a Kubernetes / OpenShift document: leave the text exactly as it was.
    if (stats.detected === 0) {
      return {
        ok: true,
        empty: false,
        output: input,
        docs: docs.length,
        objects: 0,
        removed: 0,
        byGroup: stats.byGroup,
        untouched: true
      };
    }

    var dumpOptions = {
      lineWidth: -1,
      // Keep shared references as anchors/aliases instead of inlining them:
      // inlining (noRefs: true) expands alias bombs into huge outputs.
      noRefs: false,
      quoteStyle: 'double',
      forceQuotes: false,
      seqNoIndent: true
    };
    if (DUMP_SCHEMA) {
      dumpOptions.schema = DUMP_SCHEMA;
    }

    var parts = [];
    for (var k = 0; k < docs.length; k++) {
      try {
        // Do not trim the dumped text: trailing spaces can belong to the last
        // line of a literal/folded block scalar.
        var dumped = jsyaml.dump(docs[k], dumpOptions);
        if (dumped.charAt(dumped.length - 1) !== '\n') {
          dumped += '\n';
        }
        parts.push(dumped);
      } catch (err) {
        var rawMessage = String((err && err.message) || err);
        var tooLarge = (err && err.name === 'RangeError') || /call stack/i.test(rawMessage);
        return {
          ok: false,
          error: {
            code: 'serialize',
            message: tooLarge
              ? 'This manifest is too large to serialize in the browser.'
              : 'The cleaned manifest could not be serialized.',
            line: null,
            column: null
          }
        };
      }
    }

    return {
      ok: true,
      empty: false,
      output: parts.join('---\n'),
      docs: docs.length,
      objects: stats.objects,
      removed: stats.removed,
      byGroup: stats.byGroup,
      untouched: false
    };
  }

  return {
    GROUPS: GROUPS,
    DEFAULTS: DEFAULTS,
    SERVER_META_FIELDS: SERVER_META_FIELDS,
    OWNERSHIP_FIELDS: OWNERSHIP_FIELDS,
    TOOLING_ANNOTATIONS: TOOLING_ANNOTATIONS,
    clean: clean
  };
});
