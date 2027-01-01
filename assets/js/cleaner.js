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

  // Kubernetes reads manifests with YAML 1.1 semantics (go-yaml v2):
  // - a leading-zero integer such as 0644 is octal (420), not decimal 644
  // - `<<: *anchor` merges the referenced mapping into the current one
  // Keep CORE_SCHEMA for everything else (dates and yes/no/on/off stay
  // strings) and add only the YAML 1.1 integer tag plus the merge tag.
  var LOAD_SCHEMA = null;
  if (jsyaml) {
    var baseSchema = jsyaml.CORE_SCHEMA || jsyaml.JSON_SCHEMA;
    LOAD_SCHEMA =
      baseSchema && typeof baseSchema.withTags === 'function' && jsyaml.mergeTag && jsyaml.intYaml11Tag
        ? baseSchema.withTags(jsyaml.mergeTag, jsyaml.intYaml11Tag)
        : baseSchema;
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
    return (
      typeof doc.kind === 'string' &&
      (doc.kind === 'List' || /List$/.test(doc.kind)) &&
      Array.isArray(doc.items)
    );
  }

  function bump(stats, group) {
    stats.removed += 1;
    stats.byGroup[group] += 1;
  }

  function cleanTemplateMetadata(meta, stats) {
    for (var i = 0; i < SERVER_META_FIELDS.length; i++) {
      var field = SERVER_META_FIELDS[i];
      if (has(meta, field)) {
        delete meta[field];
        bump(stats, 'serverMeta');
      }
    }
  }

  // Removes server-assigned metadata from a pod template (or job template):
  // spec.template, CronJob's spec.jobTemplate, or spec.jobTemplate.spec.template.
  // Labels, annotations and any other template metadata are left untouched.
  function cleanTemplate(template, stats) {
    if (!isPlainObject(template) || !isPlainObject(template.metadata)) {
      return;
    }
    cleanTemplateMetadata(template.metadata, stats);
    if (Object.keys(template.metadata).length === 0) {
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

    if (opts.serverMeta && meta) {
      for (var i = 0; i < SERVER_META_FIELDS.length; i++) {
        var field = SERVER_META_FIELDS[i];
        if (has(meta, field)) {
          delete meta[field];
          bump(stats, 'serverMeta');
        }
      }
    }

    if (opts.serverMeta) {
      cleanWorkloadTemplates(obj, stats);
    }

    if (opts.status && has(obj, 'status')) {
      delete obj.status;
      bump(stats, 'status');
    }

    if (opts.annotations && meta && isPlainObject(meta.annotations)) {
      var annotations = meta.annotations;
      for (var j = 0; j < TOOLING_ANNOTATIONS.length; j++) {
        var key = TOOLING_ANNOTATIONS[j];
        if (has(annotations, key)) {
          delete annotations[key];
          bump(stats, 'annotations');
        }
      }
      if (Object.keys(annotations).length === 0) {
        delete meta.annotations;
      }
    }

    if (opts.ownership && meta) {
      for (var k = 0; k < OWNERSHIP_FIELDS.length; k++) {
        var own = OWNERSHIP_FIELDS[k];
        if (has(meta, own)) {
          delete meta[own];
          bump(stats, 'ownership');
        }
      }
    }

    if (meta && Object.keys(meta).length === 0) {
      delete obj.metadata;
    }
  }

  function cleanValue(value, opts, stats) {
    if (!isK8sObject(value)) {
      return;
    }
    cleanObject(value, opts, stats);
    if (isList(value)) {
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

    if (typeof input !== 'string' || input.trim() === '') {
      return emptyResult();
    }

    if (!jsyaml) {
      return {
        ok: false,
        error: { message: 'The YAML parser failed to load.', line: null, column: null }
      };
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
      return emptyResult();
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
        output: input.replace(/\s+$/, '') + '\n',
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

    var parts = [];
    for (var k = 0; k < docs.length; k++) {
      try {
        parts.push(jsyaml.dump(docs[k], dumpOptions).replace(/\s+$/, ''));
      } catch (err) {
        return {
          ok: false,
          error: { message: String((err && err.message) || err), line: null, column: null }
        };
      }
    }

    return {
      ok: true,
      empty: false,
      output: parts.join('\n---\n') + '\n',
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
