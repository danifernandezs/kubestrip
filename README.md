# kubestrip

**Strip the noise from Kubernetes & OpenShift YAML — right in your browser.**

Paste the output of `kubectl get <resource> -o yaml` or `oc get <resource> -o yaml` and get back a clean manifest you can commit, share or re-apply. `managedFields`, `status`, `uid`, `creationTimestamp`, `resourceVersion` and other server-generated noise are removed automatically.

No backend, no accounts, no uploads: everything runs locally in your browser tab.

**Live demo:** <https://www.danifernandezs.com/kubestrip/> (also served from <https://danifernandezs.github.io/kubestrip/>).

## Usage

1. Open `index.html` (double-click works — there is no build step and no server required) or serve the folder from any static host.
2. Paste YAML from `kubectl` / `oc`, or drop a `.yaml` file anywhere on the page.
3. Choose what to remove with the switches under **REMOVE** (all four groups are on by default).
4. **Copy** the result or **Download .yaml**.

Works on any document with `apiVersion` and `kind`, including custom resources (CRDs). Supports multi-document YAML (`---`) and `kind: List` / `*List` (items are cleaned individually), and leaves non-Kubernetes YAML untouched. Inputs are limited to 10 MB, whether pasted or dropped. Invalid YAML is reported with line and column; oversized or unreadable files are rejected with a notice without discarding the current output.

## What gets removed

| Switch | Fields |
| --- | --- |
| Server metadata | `metadata.managedFields`, `uid`, `resourceVersion`, `generation`, `creationTimestamp`, `selfLink` — on each object and on the templates of these workload kinds: `Deployment`, `DeploymentConfig`, `StatefulSet`, `DaemonSet`, `ReplicaSet`, `ReplicationController`, `Job`, `CronJob` (`spec.template.metadata`; for CronJob also `spec.jobTemplate.metadata` and `spec.jobTemplate.spec.template.metadata`) |
| Status | top-level `status` block |
| Tooling annotations | `kubectl.kubernetes.io/last-applied-configuration`, `deployment.kubernetes.io/revision`, `openshift.io/encoded-deployment-config`, `openshift.io/deployment-config.latest-version`, `openshift.io/deployment-config.name`, `openshift.io/deployment.name`, `openshift.io/deployment.phase`, `openshift.io/deployment.replicas`, `openshift.io/deployment.status-reason`, `openshift.io/generated-by`, `openshift.io/scc` |
| Ownership & lifecycle | `metadata.ownerReferences`, `metadata.finalizers` |

Server metadata is cleaned on each object and inside the templates of those workload kinds only; other kinds (including CRDs) keep `spec.template` untouched even when they use it for user data. Labels, annotations and everything else in a template are left intact. Tooling annotations are only removed from top-level `metadata.annotations`. Custom annotations and labels are preserved everywhere else. An empty `metadata` or `annotations` map is only removed when this pass actually removed something from it. Cleaning is idempotent.

Kubernetes-style YAML 1.1 semantics are preserved: a leading-zero integer such as `0644` is read as octal (`420`), `<<` merge keys are resolved, and integers beyond 2^53 keep every digit exactly. Pathological alias bombs are capped and legitimate shared mappings stay as anchors/aliases instead of being expanded.

Not included on purpose (semantics can break when copying manifests between clusters): `spec.clusterIP`, `spec.clusterIPs`, `spec.ports[].nodePort`, `spec.healthCheckNodePort`.

## Project layout

```
index.html              single page, classic scripts (works from file://)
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
