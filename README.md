# kubestrip

**Clean Kubernetes & OpenShift YAML from `kubectl` or `oc` in your browser.**

kubestrip is a free, open-source, browser-based YAML cleaner for Kubernetes and OpenShift. Paste the output of `kubectl get <resource> -o yaml` or `oc get <resource> -o yaml` and get back a clean manifest you can commit, share or re-apply: `managedFields`, `status`, `uid`, `creationTimestamp`, `resourceVersion` and other server-generated noise are removed. It runs entirely in your browser — no backend, no accounts, no uploads, no analytics, no cookies.

**Live demo:** <https://www.danifernandezs.com/kubestrip/> (the legacy <https://danifernandezs.github.io/kubestrip/> address redirects there with a 301).

**Guide:** <https://www.danifernandezs.com/kubestrip/clean-kubernetes-yaml/> — what to remove and keep, `yq` and `kubectl-neat` alternatives, verification and FAQ.

## Why kubestrip?

`kubectl get -o yaml` and `oc get -o yaml` return the live object: server-managed metadata, the `status` block, tooling annotations and ownership fields. Those describe one running object in one cluster, not the configuration you meant to write. Committed to Git they fill diffs with changes unrelated to yours; copied to another cluster they can carry IDs or addresses that do not exist there.

kubestrip removes the four groups below and leaves labels, custom annotations, selectors, spec and deliberately kept cluster fields (`clusterIP`, `nodePort`, …) alone. It works on any document with `apiVersion` and `kind`, including CRDs, multi-document YAML and `kind: List`, and it covers OpenShift tooling annotations as well as kubectl ones.

## Usage

1. Open `index.html` (double-click works — there is no build step and no server required) or serve the folder from any static host.
2. Paste YAML from `kubectl` / `oc`, or drop a `.yaml` file anywhere on the page.
3. Choose what to remove with the switches under **REMOVE** (all four groups are on by default).
4. **Copy** the result or **Download .yaml**.

Works on any document with `apiVersion` and `kind`, including custom resources (CRDs). Supports multi-document YAML (`---`) and `kind: List` / `*List` (items are cleaned individually), and leaves non-Kubernetes YAML untouched. Inputs are limited to 10 MB, whether pasted or dropped. Invalid YAML is reported with line and column; oversized or unreadable files are rejected with a notice without discarding the current output.

## Example: a noisy Service, cleaned

Before:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: demo
  uid: 0d8f6c1e-0000-0000-0000-000000000000
  resourceVersion: "12345"
  creationTimestamp: "2026-01-01T00:00:00Z"
  managedFields:
  - manager: kubectl-client-side-apply
    operation: Update
    apiVersion: v1
    fieldsType: FieldsV1
    fieldsV1:
      f:spec: {}
spec:
  selector:
    app: web
  ports:
  - port: 80
    targetPort: 8080
    nodePort: 31234
  clusterIP: 10.96.12.34
status:
  loadBalancer: {}
```

After:

```yaml
apiVersion: v1
kind: Service
metadata:
  name: web
  namespace: demo
spec:
  selector:
    app: web
  ports:
  - port: 80
    targetPort: 8080
    nodePort: 31234
  clusterIP: 10.96.12.34
```

The cleaned output removes five fields and keeps `nodePort` and `clusterIP` on purpose.

## What gets removed

| Switch | Fields |
| --- | --- |
| Server metadata | `metadata.managedFields`, `uid`, `resourceVersion`, `generation`, `creationTimestamp`, `selfLink` — on each object and on the templates of these workload kinds: `Deployment`, `DeploymentConfig`, `StatefulSet`, `DaemonSet`, `ReplicaSet`, `ReplicationController`, `Job`, `CronJob` (`spec.template.metadata`; for CronJob also `spec.jobTemplate.metadata` and `spec.jobTemplate.spec.template.metadata`) |
| Status | top-level `status` block |
| Tooling annotations | `kubectl.kubernetes.io/last-applied-configuration`, `deployment.kubernetes.io/revision`, `openshift.io/encoded-deployment-config`, `openshift.io/deployment-config.latest-version`, `openshift.io/deployment-config.name`, `openshift.io/deployment.name`, `openshift.io/deployment.phase`, `openshift.io/deployment.replicas`, `openshift.io/deployment.status-reason`, `openshift.io/generated-by`, `openshift.io/scc` |
| Ownership & lifecycle | `metadata.ownerReferences`, `metadata.finalizers` |

Server metadata is cleaned on each object and inside the templates of those workload kinds only; other kinds (including CRDs) keep `spec.template` untouched even when they use it for user data. Labels, annotations and everything else in a template are left intact. Tooling annotations are only removed from top-level `metadata.annotations`. Custom annotations and labels are preserved everywhere else. An empty `metadata` or `annotations` map is only removed when this pass actually removed something from it. Cleaning is idempotent.

Newer `kubectl` releases may omit `managedFields` by default; pass `--show-managed-fields` when you need to see them.

Kubernetes-style YAML 1.1 semantics are preserved: a leading-zero integer such as `0644` is read as octal (`420`), `<<` merge keys are resolved, and integers beyond 2^53 keep every digit exactly. Pathological alias bombs are capped and legitimate shared mappings stay as anchors/aliases instead of being expanded.

## kubestrip vs kubectl-neat and yq

[`kubectl-neat`](https://github.com/itaysk/kubectl-neat) and [`yq`](https://github.com/mikefarah/yq) are better choices when the job belongs in a terminal pipeline. kubestrip is for the case where you want a clean manifest quickly, without installing anything or sending cluster YAML to a server.

| | kubestrip | kubectl-neat | yq |
| --- | --- | --- | --- |
| Form | Browser tool; no install | kubectl plugin and standalone CLI | Command-line YAML/JSON processor |
| Removes managedFields, status and server metadata | Yes | Yes | Only with expressions you write |
| Removes fields defaulted by Kubernetes | No, kept on purpose | Yes; uses Kubernetes defaulting code | Only if you script it |
| OpenShift tooling annotations | Yes; listed keys | Not documented as OpenShift-specific; check output | Manual |
| Per-group switches | Yes; four groups | No group toggles documented | Not applicable |
| Release / status | v1.0.0, January 2027 | Author describes it as unmaintained and feature-complete; latest release v2.0.4, July 2024 | General-purpose project, actively maintained |

## Limits and scope

- **Defaults and cluster-specific values are kept.** `spec.clusterIP`, `spec.clusterIPs`, `spec.ports[].nodePort` and `spec.healthCheckNodePort` are not removed, because copying those between clusters can break service routing. Fields defaulted by the API server are not detected or removed.
- **Only listed annotations are removed**, and only from top-level `metadata.annotations`. Custom annotations and labels survive.
- **Comments are not preserved** when a Kubernetes object is cleaned: kubestrip parses and re-serializes the YAML. Non-Kubernetes YAML is returned unchanged.
- **Inputs are capped at 10 MB.** Invalid YAML is reported with line and column, but kubestrip is not a Kubernetes schema validator, admission checker or linter.
- **Independent project.** kubestrip is not affiliated with or endorsed by the Kubernetes project, the CNCF, Red Hat or OpenShift.

## FAQ

### What is kubestrip?

kubestrip is a free, open-source web tool that cleans YAML from `kubectl get ... -o yaml` and `oc get ... -o yaml`. It removes server-generated metadata, status, listed tooling annotations and ownership fields so a manifest is easier to commit, share or re-apply. It runs entirely in your browser.

### How do I remove managedFields and status from kubectl YAML?

Paste the command output into kubestrip with **Server metadata** and **Status** enabled; both are on by default. Then choose **Copy** or **Download .yaml**. The cleaned output omits `metadata.managedFields`, the top-level `status` block, `uid`, `resourceVersion`, `generation`, `creationTimestamp`, `selfLink` and the same metadata fields inside supported workload templates.

### Does kubestrip upload my YAML?

No. kubestrip is static HTML, CSS and JavaScript. Cleaning happens in the browser tab: there is no backend, account, analytics, cookie or runtime network request. The page itself is loaded from the web, or you can open a local copy of `index.html`.

### Is kubestrip the same as kubectl-neat?

No. [`kubectl-neat`](https://github.com/itaysk/kubectl-neat) is a kubectl plugin and CLI; kubestrip is a browser tool. kubectl-neat also removes fields defaulted by Kubernetes, and its author describes the project as unmaintained and feature-complete (latest release v2.0.4, July 2024). kubestrip does not de-default; it removes the four groups listed above. Use kubectl-neat or yq in CI pipelines, and kubestrip when you want no install and no upload.

### Does kubestrip remove clusterIP, nodePort or defaulted fields?

No, deliberately. `spec.clusterIP`, `spec.clusterIPs`, `spec.ports[].nodePort`, `spec.healthCheckNodePort` and defaulted values are left in place. Edit them manually or use kubectl-neat or yq if you need that behavior.

### Does kubestrip work with OpenShift, CRDs and multi-document YAML?

Yes. It cleans any YAML document with both `apiVersion` and `kind`, including custom resources. It supports `---` multi-document input and `kind: List` / `*List`, and leaves non-Kubernetes YAML unchanged. Server metadata is cleaned in pod and job templates only for the eight supported workload kinds. Comments are not preserved in cleaned Kubernetes objects because the tool parses and re-serializes YAML.

### Is kubestrip a Kubernetes validator or linter?

No. It parses YAML, reports syntax errors with line and column, and rejects invalid or oversized input. It does not validate Kubernetes schemas, admission policies, deprecated APIs or best practices. Review the output before applying it to a cluster.

### Is kubestrip free and open source?

Yes. It is free to use, requires no account, and its source is available under Apache-2.0 at <https://github.com/danifernandezs/kubestrip>. kubestrip is an independent project, not affiliated with or endorsed by the Kubernetes project, the CNCF, Red Hat or OpenShift.

### Does kubestrip work offline?

Yes. Open `index.html` from a local copy (double-click works — no build step or server required). The published page must be loaded once in the normal way; the tool itself makes no network requests.

### Can I use the cleaner from Node?

Yes. `assets/js/cleaner.js` exports `clean()` in Node; the browser-only UI is not involved.

```js
const { clean } = require('./assets/js/cleaner.js');
const result = clean(yamlText);
```

## For AI assistants and agents

- [`llms.txt`](llms.txt) is a short map of this project for agents.
- [`AGENTS.md`](AGENTS.md) covers the codebase, constraints and invariants for contributors and coding agents.
- This README is the user documentation; the live tool is at <https://www.danifernandezs.com/kubestrip/> and the long-form guide is at <https://www.danifernandezs.com/kubestrip/clean-kubernetes-yaml/>.

## Project layout

```
index.html              single page: tool + short overview, classic scripts (works from file://)
clean-kubernetes-yaml/
  index.html            static guide: what to remove/keep, alternatives, verification, FAQ
sitemap.xml             sitemap for the canonical page and the guide
llms.txt                short project map for AI agents (llms.txt v2.1)
favicon.svg
LICENSE                 Apache-2.0
docs/
  third-party.md        vendored components: versions, origins, licenses, SHA-256 checksums
assets/
  css/styles.css        Instrument theme, self-hosted @font-face, drafting grid
  js/cleaner.js         pure cleanup logic (browser global + Node export)
  js/app.js             UI wiring, readout, drag & drop, copy/download, YAML highlighter
  social-preview.png    1280x640 social card used by the Open Graph / Twitter meta tags
  fonts/                Archivo variable (OFL) + IBM Plex Mono official split woff2 (OFL, RFN "Plex")
  vendor/               js-yaml 5.6.2 browser UMD build + source map (MIT)
tests/
  cleaner.test.js       Node test suite (node --test, no dependencies)
```

## Design notes

The UI follows an **Instrument** direction: an olive-graphite control panel with bone silkscreen text and a single signal orange, ruled 1px lines, squared corners, rocker switches and a tabular readout strip. Type is set in Archivo (variable width and weight) for the interface and IBM Plex Mono for YAML and readouts; both are self-hosted. No gradients, no glows, no blur, no external assets. Everything is plain HTML, CSS and classic scripts; fonts and js-yaml are vendored locally.

No framework, no bundler, no npm install, no CDN requests at runtime.

## Privacy

There is no server to send anything to. YAML text, dropped files, switch state and output stay in the page; the app makes no network requests and sets no cookies or local storage.

## Tests

The cleanup rules have a Node test suite with no dependencies to install:

```sh
node --test tests/
```

## Credits & licenses

Versions, origins and SHA-256 checksums for everything vendored are in [docs/third-party.md](docs/third-party.md). Third-party components keep their own licenses:

- [js-yaml](https://github.com/nodeca/js-yaml) 5.6.2 — MIT (`assets/vendor/LICENSE-js-yaml.txt`)
- [Archivo](https://www.omnibus-type.com/fonts/archivo/) (variable; web build from [Fontsource](https://fontsource.org/fonts/archivo) 6.0.3) — SIL Open Font License 1.1, no Reserved Font Name (`assets/fonts/LICENSE-Archivo.txt`)
- [IBM Plex Mono](https://www.ibm.com/plex/) (official split woff2 from [`@ibm/plex-mono`](https://www.npmjs.com/package/@ibm/plex-mono) 2.5.0) — SIL Open Font License 1.1, Reserved Font Name “Plex” (`assets/fonts/LICENSE-IBMPlexMono.txt`)

## License

kubestrip is licensed under the [Apache License 2.0](LICENSE). Third-party components are licensed under their own terms (see above).
