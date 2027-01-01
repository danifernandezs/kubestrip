'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const cleaner = require('../assets/js/cleaner.js');
const jsyaml = require('../assets/vendor/js-yaml.umd.min.js');

// Same schema the cleaner builds: CORE + YAML 1.1 ints + merge keys.
const YAML_SCHEMA = jsyaml.CORE_SCHEMA.withTags(jsyaml.mergeTag, jsyaml.intYaml11Tag);

function loadOne(text) {
  return jsyaml.loadAll(text, { schema: YAML_SCHEMA, maxAliases: 50 })[0];
}

function bytes(text) {
  return Buffer.byteLength(text);
}

const ALL_OFF = { serverMeta: false, status: false, annotations: false, ownership: false };

const noisyDeployment = `apiVersion: apps/v1
kind: Deployment
metadata:
  annotations:
    deployment.kubernetes.io/revision: "3"
    kubectl.kubernetes.io/last-applied-configuration: |
      {"apiVersion":"apps/v1","kind":"Deployment","metadata":{"name":"web"}}
    team.example.com/owner: platform
  creationTimestamp: "2026-04-12T08:23:11Z"
  finalizers:
  - apps.example.com/cleanup
  generation: 4
  labels:
    app: web
  managedFields:
  - apiVersion: apps/v1
    fieldsType: FieldsV1
    fieldsV1:
      f:spec: {}
    manager: kubectl
    operation: Update
    time: "2026-04-12T08:23:11Z"
  name: web
  namespace: shop
  ownerReferences:
  - apiVersion: apps/v1
    blockOwnerDeletion: true
    controller: true
    kind: ReplicaSet
    name: web-abc
    uid: 1234
  resourceVersion: "98765"
  selfLink: /apis/apps/v1/namespaces/shop/deployments/web
  uid: 1111-2222
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      creationTimestamp: null
      labels:
        app: web
    spec:
      containers:
      - image: nginx:1.27
        name: web
        resources: {}
status:
  availableReplicas: 3
  conditions:
  - status: "True"
    type: Available
  observedGeneration: 4
  readyReplicas: 3
`;

test('cleans a noisy Deployment, reports counts and is idempotent', () => {
  const result = cleaner.clean(noisyDeployment);

  assert.equal(result.ok, true);
  assert.equal(result.objects, 1);
  assert.equal(result.docs, 1);
  assert.equal(result.removed, 12);
  assert.deepEqual(result.byGroup, { serverMeta: 7, status: 1, annotations: 2, ownership: 2 });

  for (const gone of [
    'managedFields',
    'status:',
    'uid:',
    'creationTimestamp',
    'last-applied-configuration',
    'ownerReferences',
    'finalizers',
    'selfLink',
    'resourceVersion',
    'generation'
  ]) {
    assert.ok(!result.output.includes(gone), `removed ${gone}`);
  }

  assert.ok(result.output.includes('team.example.com/owner: platform'), 'custom annotation kept');
  assert.ok(result.output.includes('replicas: 3'));
  assert.ok(result.output.includes('labels:\n        app: web\n    spec:'), 'pod template labels kept');
  assert.ok(result.output.includes('containers:\n      - image: nginx:1.27'), 'containers intact');

  const again = cleaner.clean(result.output);
  assert.equal(again.removed, 0);
  assert.equal(again.output, result.output, 'idempotent');
});

test('toggles select which groups are removed', () => {
  const off = cleaner.clean(noisyDeployment, ALL_OFF);
  assert.equal(off.removed, 0);
  assert.ok(off.output.includes('managedFields'));
  assert.ok(off.output.includes('status:'));

  const statusOff = cleaner.clean(noisyDeployment, { status: false });
  assert.equal(statusOff.removed, 11);
  assert.equal(statusOff.byGroup.status, 0);
  assert.ok(statusOff.output.includes('status:\n  availableReplicas'));
});

test('handles multi-document YAML and keeps block scalars and date strings intact', () => {
  const multi = `apiVersion: v1
kind: Service
metadata:
  name: svc
  uid: aaaa
  resourceVersion: "1"
  creationTimestamp: "2026-01-01T00:00:00Z"
spec:
  ports:
  - port: 80
status:
  loadBalancer: {}
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: cfg
  resourceVersion: "2"
data:
  script: |
    echo "hello"
    foo: bar
  date: 2024-01-01
`;

  const result = cleaner.clean(multi);
  assert.equal(result.ok, true);
  assert.equal(result.docs, 2);
  assert.equal(result.objects, 2);
  assert.equal(result.removed, 5);
  assert.ok(/\n---\n/.test(result.output));
  assert.ok(!result.output.includes('loadBalancer'));
  assert.ok(result.output.includes('script: |'));
  assert.ok(result.output.includes('echo "hello"\n    foo: bar'));
  assert.ok(result.output.includes('date: "2024-01-01"'), 'date-like string stays quoted string');

  const parsed = loadOne(result.output);
  assert.equal(typeof parsed.metadata.name, 'string');
});

test('cleans kind: List items, including workloads inside lists', () => {
  const list = `apiVersion: v1
kind: List
metadata:
  resourceVersion: "777"
items:
- apiVersion: v1
  kind: Pod
  metadata:
    name: a
    uid: u1
    creationTimestamp: "2026-01-01T00:00:00Z"
  spec:
    containers: []
  status:
    phase: Running
- apiVersion: v1
  kind: Pod
  metadata:
    name: b
    uid: u2
    annotations:
      kubectl.kubernetes.io/last-applied-configuration: "{}"
  status:
    phase: Pending
`;

  const result = cleaner.clean(list);
  assert.equal(result.ok, true);
  assert.equal(result.objects, 2);
  assert.equal(result.removed, 7);
  assert.ok(!result.output.includes('resourceVersion'));
  assert.ok(!result.output.includes('uid:'));
  assert.ok(!result.output.includes('phase:'));
  assert.ok(!result.output.includes('annotations'), 'emptied annotations map removed');
  assert.ok(
    result.output.includes('- apiVersion: v1\n  kind: Pod\n  metadata:\n    name: a'),
    'list item shape preserved'
  );

  const workloads = `apiVersion: v1
kind: List
items:
- apiVersion: apps/v1
  kind: Deployment
  metadata:
    name: a
  spec:
    template:
      metadata:
        creationTimestamp: null
      spec:
        containers: []
`;
  const rw = cleaner.clean(workloads);
  assert.equal(rw.removed, 1);
  assert.ok(!rw.output.includes('creationTimestamp'));
});

test('cleans workload templates only for the workload kinds', () => {
  const cronJob = `apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly
  uid: c1
  creationTimestamp: "2026-01-01T00:00:00Z"
spec:
  schedule: "0 2 * * *"
  jobTemplate:
    metadata:
      creationTimestamp: null
    spec:
      template:
        metadata:
          creationTimestamp: null
          labels:
            app: nightly
          annotations:
            team.example.com/owner: platform
        spec:
          containers:
          - name: job
            image: busybox:1.36
status:
  lastScheduleTime: "2026-01-01T02:00:00Z"
`;

  const rc = cleaner.clean(cronJob);
  assert.equal(rc.ok, true);
  assert.equal(rc.removed, 5); // top uid + creationTimestamp + status + jobTemplate.ct + template.ct
  assert.equal(rc.byGroup.serverMeta, 4);
  assert.equal(rc.byGroup.status, 1);
  assert.equal(rc.byGroup.annotations, 0, 'template annotations are not tooling-cleaned');
  assert.ok(!/jobTemplate:\n      metadata:/.test(rc.output), 'empty jobTemplate metadata removed');
  assert.ok(rc.output.includes('team.example.com/owner: platform'));
  assert.ok(rc.output.includes('labels:\n            app: nightly'));
  assert.ok(!rc.output.includes('creationTimestamp'));
  assert.ok(!rc.output.includes('lastScheduleTime'));

  const workloadKinds = [
    ['Deployment', 'apps/v1'],
    ['DeploymentConfig', 'apps.openshift.io/v1'],
    ['StatefulSet', 'apps/v1'],
    ['DaemonSet', 'apps/v1'],
    ['ReplicaSet', 'apps/v1'],
    ['ReplicationController', 'v1'],
    ['Job', 'batch/v1']
  ];
  for (const [kind, api] of workloadKinds) {
    const doc = `apiVersion: ${api}\nkind: ${kind}\nmetadata:\n  name: w\n  uid: "u"\nspec:\n  template:\n    metadata:\n      creationTimestamp: null\n    spec: {}\n`;
    const rw = cleaner.clean(doc);
    assert.equal(rw.ok, true, `${kind} parses`);
    assert.equal(rw.removed, 2, `${kind} removes top-level uid + template creationTimestamp`);
    assert.ok(!rw.output.includes('creationTimestamp'), `${kind} template cleaned`);
  }

  // A CRD that happens to use spec.template for user data is left alone.
  const widget = `apiVersion: example.com/v1
kind: Widget
metadata:
  name: my-widget
  uid: "u1"
spec:
  template:
    metadata:
      creationTimestamp: "2026-01-01T00:00:00Z"
      uid: user-supplied
      name: my-template
`;
  const rw = cleaner.clean(widget);
  assert.equal(rw.ok, true);
  assert.equal(rw.removed, 1, 'only top-level uid removed from the CRD');
  assert.ok(rw.output.includes('creationTimestamp: "2026-01-01T00:00:00Z"'));
  assert.ok(rw.output.includes('uid: user-supplied'));
  assert.ok(!rw.output.includes('uid: "u1"'));
});

test('serverMeta off keeps template creationTimestamp', () => {
  const bareTemplate = `apiVersion: v1
kind: ReplicationController
metadata:
  name: rc
spec:
  template:
    metadata:
      creationTimestamp: null
    spec:
      containers: []
`;
  const off = cleaner.clean(bareTemplate, { serverMeta: false });
  assert.equal(off.removed, 0);
  assert.ok(off.output.includes('creationTimestamp: null'));
});

test('empty maps are only removed when this pass removed something from them', () => {
  const emptyMeta = 'apiVersion: v1\nkind: ConfigMap\nmetadata: {}\n';
  const off = cleaner.clean(emptyMeta, ALL_OFF);
  assert.equal(off.removed, 0);
  assert.ok(/metadata: \{\}/.test(off.output), 'all OFF: empty metadata preserved');

  const on = cleaner.clean(emptyMeta);
  assert.equal(on.removed, 0);
  assert.ok(/metadata: \{\}/.test(on.output), 'nothing removed: empty metadata preserved');

  const emptyAnn = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: x\n  annotations: {}\n';
  const ra = cleaner.clean(emptyAnn);
  assert.equal(ra.removed, 0);
  assert.ok(/annotations: \{\}/.test(ra.output), 'empty annotations preserved');

  const emptyTpl = 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: x\nspec:\n  template:\n    metadata: {}\n    spec: {}\n';
  const rt = cleaner.clean(emptyTpl);
  assert.equal(rt.removed, 0);
  assert.ok(/template:\n    metadata: \{\}/.test(rt.output), 'empty template metadata preserved');
});

test('non-Kubernetes and comment/null-only YAML are left byte-identical', () => {
  const plain = 'foo: bar\nlist:\n  - 1\n  - 2\n';
  const rp = cleaner.clean(plain);
  assert.equal(rp.untouched, true);
  assert.equal(rp.output, plain);

  const crlf = 'foo: bar\r\nlist:\r\n  - 1\r\n';
  const rc = cleaner.clean(crlf);
  assert.equal(rc.untouched, true);
  assert.equal(rc.output, crlf, 'CRLF preserved byte for byte');

  const comment = '# just a comment\n';
  const rcomment = cleaner.clean(comment);
  assert.equal(rcomment.untouched, true);
  assert.equal(rcomment.output, comment);

  const justNull = 'null\n';
  const rnull = cleaner.clean(justNull);
  assert.equal(rnull.untouched, true);
  assert.equal(rnull.output, justNull);

  // A List without apiVersion is not a Kubernetes object by our rule.
  const listNoApi = 'kind: List\nitems:\n- apiVersion: v1\n  kind: Pod\n  metadata:\n    name: p\n    uid: x\n';
  const rl = cleaner.clean(listNoApi);
  assert.equal(rl.untouched, true);
  assert.equal(rl.output, listNoApi);
});

test('empty, whitespace-only and weird List inputs do not crash', () => {
  for (const input of ['', '   \n\n', '---\n---\n']) {
    const r = cleaner.clean(input);
    assert.equal(r.ok, true);
  }
  assert.equal(cleaner.clean('').empty, true);
  assert.equal(cleaner.clean('  \n').empty, true);

  const emptyList = cleaner.clean('apiVersion: v1\nkind: List\n');
  assert.equal(emptyList.ok, true);
  assert.equal(emptyList.objects, 0);
  assert.equal(emptyList.docs, 1);
  assert.equal(emptyList.removed, 0);

  const emptyPodList = cleaner.clean('apiVersion: v1\nkind: PodList\nitems: []\n');
  assert.equal(emptyPodList.ok, true);
  assert.equal(emptyPodList.objects, 0);

  for (const src of ['apiVersion: v1\nkind: List\nitems: null\n', 'apiVersion: v1\nkind: List\nitems: "nope"\n']) {
    const r = cleaner.clean(src);
    assert.equal(r.ok, true, 'weird List items still parse');
  }
});

test('invalid YAML reports parse errors with line and column', () => {
  const bad = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: [unclosed\n';
  const r = cleaner.clean(bad);
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'parse');
  assert.equal(r.error.line, 5);
  assert.equal(r.error.column, 1);
  assert.ok(r.error.message.length > 0);

  // Explicit !!int with an invalid prefixed literal keeps a positioned error.
  const badTag = cleaner.clean('apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: x\ndata:\n  v: !!int 0b_\n');
  assert.equal(badTag.ok, false);
  assert.equal(badTag.error.code, 'parse');
  assert.equal(badTag.error.line, 6);
  assert.equal(badTag.error.column, 6);
});

test('applies YAML 1.1 integer semantics (octals, binary, underscores) and keeps strings', () => {
  const perms = `apiVersion: v1
kind: ConfigMap
metadata:
  name: perms
  uid: "u1"
data:
  octal: 0644
  octal2: 010
  binary: 0b1010
  underscored: 1_000
  sexagesimal: 1:20
  hex: 0x1F
  quotedOctal: "0644"
  plainYes: yes
  quotedYes: "yes"
  date: 2024-01-01
`;
  const r = cleaner.clean(perms);
  assert.equal(r.ok, true);
  assert.equal(r.removed, 1);
  for (const line of [
    '  octal: 420',
    '  octal2: 8',
    '  binary: 10',
    '  underscored: 1000',
    '  sexagesimal: 80',
    '  hex: 31',
    '  quotedOctal: "0644"',
    '  plainYes: "yes"',
    '  quotedYes: "yes"',
    '  date: "2024-01-01"'
  ]) {
    assert.ok(r.output.includes('\n' + line + '\n'), line);
  }

  const parsed = loadOne(r.output);
  assert.strictEqual(parsed.data.quotedOctal, '0644');
  assert.strictEqual(parsed.data.octal, 420);
  assert.strictEqual(parsed.data.plainYes, 'yes');
  assert.strictEqual(parsed.data.date, '2024-01-01');
});

test('resolves merge keys and keeps own keys over merged ones', () => {
  const merged = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  uid: "u1"
  annotations:
    kubectl.kubernetes.io/last-applied-configuration: "{}"
spec:
  template:
    metadata:
      labels:
        app: web
    spec:
      containers:
      - &ctr
        name: web
        image: nginx:1.27
        securityContext: &sc
          defaultMode: 0644
          runAsNonRoot: true
      - <<: *ctr
        name: sidecar
`;
  const r = cleaner.clean(merged);
  assert.equal(r.ok, true);
  assert.equal(r.removed, 2);
  assert.ok(!r.output.includes('<<:'), 'no literal merge key left');
  assert.ok(r.output.includes('defaultMode: 420'), 'octal inside merged content is 420');
  assert.ok(!r.output.includes('defaultMode: 644'));

  const parsed = loadOne(r.output);
  assert.equal(parsed.metadata.name, 'web');
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.metadata, 'uid'), false);
  const containers = parsed.spec.template.spec.containers;
  assert.equal(containers[0].name, 'web');
  assert.equal(containers[1].name, 'sidecar', 'own key overrides merged key');
  assert.equal(containers[1].image, 'nginx:1.27', 'merged key present');
  assert.equal(containers[1].securityContext.defaultMode, 420);
  assert.equal(containers[1].securityContext.runAsNonRoot, true);

  const again = cleaner.clean(r.output);
  assert.equal(again.removed, 0);
  assert.equal(again.output, r.output, 'idempotent');
});

test('preserves integers beyond 2^53 exactly', () => {
  const big = `apiVersion: v1
kind: ConfigMap
metadata:
  name: big
data:
  big: 9007199254740993
  bigger: 123456789012345678901234567890
  negbig: -9007199254740993
  hexbig: 0xFFFFFFFFFFFFFFFF
  under: 9_007_199_254_740_993
  quotedBig: "9007199254740993"
`;
  const r = cleaner.clean(big);
  assert.equal(r.ok, true);
  for (const line of [
    '  big: 9007199254740993',
    '  bigger: 123456789012345678901234567890',
    '  negbig: -9007199254740993',
    '  hexbig: 18446744073709551615',
    '  under: 9007199254740993',
    '  quotedBig: "9007199254740993"'
  ]) {
    assert.ok(r.output.includes('\n' + line + '\n'), line);
  }
  assert.ok(!/e\+/.test(r.output), 'no scientific notation');

  const again = cleaner.clean(r.output);
  assert.equal(again.removed, 0);
  assert.equal(again.output, r.output, 'idempotent');
});

test('underscore-only integer prefixes stay strings; very long digit runs become strings', () => {
  for (const lit of ['0b_', '0b__', '0x_', '+0b_', '-0x_']) {
    const r = cleaner.clean(`apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: x\ndata:\n  v: ${lit}\n`);
    assert.equal(r.ok, true, `${lit} must not fail`);
    assert.equal(r.removed, 0);
    assert.ok(r.output.includes('"' + lit + '"'), `${lit} stays a quoted string`);
  }
  const longDigits = '1'.repeat(1200);
  const rl = cleaner.clean(`apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: x\ndata:\n  v: ${longDigits}\n`);
  assert.equal(rl.ok, true);
  assert.ok(rl.output.includes('"' + longDigits + '"'), 'very long integer becomes a quoted string');
});

function aliasBomb(levels) {
  const lines = [
    'apiVersion: v1',
    'kind: ConfigMap',
    'metadata:',
    '  name: bomb',
    '  uid: "123"',
    'data:',
    '  a0: &a0 ["lol","lol","lol","lol","lol","lol","lol","lol","lol","lol"]'
  ];
  for (let i = 1; i < levels; i++) {
    lines.push(`  a${i}: &a${i} [` + Array(10).fill(`*a${i - 1}`).join(',') + ']');
  }
  return lines.join('\n') + '\n';
}

test('caps alias bombs and keeps shared references as anchors instead of expanding them', () => {
  // 6 levels -> 50 aliases (at the limit).
  const atLimit = cleaner.clean(aliasBomb(6));
  assert.equal(atLimit.ok, true);
  assert.equal(atLimit.removed, 1);
  assert.ok(bytes(atLimit.output) < 5000, `output stays small (${bytes(atLimit.output)} bytes)`);
  assert.ok(/&ref_\d+/.test(atLimit.output) && /\*ref_\d+/.test(atLimit.output));

  const parsed = loadOne(atLimit.output);
  assert.equal(parsed.data.a5.length, 10);
  assert.equal(parsed.data.a5[0][0].length, 10);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed.metadata, 'uid'), false);

  const again = cleaner.clean(atLimit.output);
  assert.equal(again.removed, 0);
  assert.equal(again.output, atLimit.output, 'idempotent');

  // 7 levels -> 60 aliases: rejected with a positioned error, not expanded.
  const over = cleaner.clean(aliasBomb(7));
  assert.equal(over.ok, false);
  assert.match(over.error.message, /alias/i);
  assert.ok(over.error.line != null);

  // Legitimate shared mappings are preserved as anchors/aliases, not duplicated.
  const shared = `apiVersion: v1
kind: ConfigMap
metadata:
  name: shared
  uid: "u1"
data:
  one: &tpl
    a: 1
    b: 2
  two: *tpl
`;
  const rs = cleaner.clean(shared);
  assert.equal(rs.ok, true);
  assert.equal(rs.removed, 1);
  assert.ok(/&ref_\d+/.test(rs.output) && /\*ref_\d+/.test(rs.output));
  assert.ok(!rs.output.includes('uid'));
  const rsParsed = loadOne(rs.output);
  assert.deepEqual(rsParsed.data.one, { a: 1, b: 2 });
  assert.equal(rsParsed.data.one, rsParsed.data.two, 'alias still points to the same mapping');
});

test('keeps trailing spaces on the last line of block scalars', () => {
  const src = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: x\n  uid: "u"\ndata:\n  script: |\n    line one  \n    echo hi  \n';
  const r = cleaner.clean(src);
  assert.equal(r.ok, true);
  assert.ok(r.output.includes('line one  \n'), 'trailing spaces on first block line kept');
  assert.ok(r.output.includes('echo hi  \n'), 'trailing spaces on last block line kept');
  const parsed = loadOne(r.output);
  assert.equal(parsed.data.script, 'line one  \necho hi  \n');
});

test('a scalar too large for the serializer returns a typed serialize error', () => {
  const huge = 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: huge\ndata:\n  blob: "' + 'x'.repeat(2500000) + '"\n';
  const r = cleaner.clean(huge);
  assert.equal(r.ok, false);
  assert.equal(r.error.code, 'serialize');
  assert.match(r.error.message, /too large to serialize/i);
  assert.equal(r.error.line, null, 'serialize errors carry no parse position');
});
