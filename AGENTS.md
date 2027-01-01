# AGENTS.md

Guidance for AI agents and contributors working on kubestrip. Read this before changing code.

## What this project is

kubestrip is a static, client-side web tool that strips server-generated noise from Kubernetes and OpenShift YAML (`kubectl get <resource> -o yaml` / `oc get <resource> -o yaml`). Users paste or drop YAML and get back a clean manifest they can commit or re-apply.

Hard constraints:

- Everything runs in the browser. No backend, no network requests, no analytics, no CDN, no cookies or local storage.
- No build step, no bundler, no package install. Plain `index.html` + CSS + classic scripts; must work when opened directly via `file://` and from any static host.
- The only runtime third-party code is the vendored YAML parser; fonts are self-hosted. All third-party files, versions, licenses and SHA-256 checksums are tracked in `docs/third-party.md`.
- Keep the Apache-2.0 project license and third-party notices intact.

## Repository map

- `index.html` — single page: masthead, REMOVE deck (four switches), 01 INPUT / 02 OUTPUT wells, readout strip, drop overlay, screen-reader live region, noscript notice, and a compact `.brief` overview below the instrument linking to the guide; plus `canonical`, Open Graph/Twitter card meta tags, `rel="describedby"` and JSON-LD (`WebPage`, `WebApplication`, `Person`).
- `clean-kubernetes-yaml/index.html` — static guide page sharing `assets/css/styles.css` (no app JS): answer-first intro, what kubectl/oc add, what to remove and keep, browser steps, privacy, yq and kubectl-neat, comparison table, verification, limits, FAQ and author byline; own canonical/OG/Twitter tags and JSON-LD (`WebPage`, `TechArticle`, `Person`).
- `sitemap.xml` — sitemap for the canonical page and the guide (served at `/kubestrip/sitemap.xml`).
- `llms.txt` — short project map for AI agents (llms.txt v2.1) pointing at the tool, guide anchors, README, AGENTS.md and alternatives.
- `assets/css/styles.css` — Instrument theme and all layout. Tokens at the top; no decorative gradients/glows/blur; single signal orange accent; 0–2px radii; visible focus states. Includes `.brief` overview styles, `.notes` guide article styles, and the `.mission`/`.lede` reserved heights that protect CLS from the Archivo swap.
- `assets/social-preview.png` — 1280×640 PNG used by the page's `og:image` / `twitter:image` (absolute URLs on the public site domain). Refresh it if the UI changes noticeably.
- `assets/js/cleaner.js` — pure cleanup logic. Works as browser global `window.KubestripCleaner` and as a Node CommonJS module (`module.exports`).
- `assets/js/app.js` — UI wiring: debounced cleaning, readout, typed error states, announcements, copy/download, drag & drop, file loading, YAML highlighter.
- `assets/vendor/` — js-yaml 5.6.2 browser UMD build + source map + license. Do not edit; if it ever changes, update `docs/third-party.md` and its checksums.
- `assets/fonts/` — Archivo variable (OFL, no Reserved Font Name) and IBM Plex Mono official split woff2 from `@ibm/plex-mono` (OFL, Reserved Font Name "Plex") + licenses. Do not subset, convert or rename the IBM Plex files. Do not add fonts without their licenses and checksums.
- `tests/cleaner.test.js` — Node test suite for the cleaner (`node --test tests/`).
- `docs/third-party.md` — third-party inventory, versions, sources, licenses and SHA-256 checksums.
- `README.md` — user documentation. Keep it in sync with behavior.

## Commands

```sh
node --test tests/          # cleaner tests (Node 18+; no dependencies)
```

Manual/UI checks: open `index.html` directly (`file://`) or serve the folder statically. There is no npm script, lint config or build.

## Functional contract

Cleaning applies to any document with both `apiVersion` and `kind` (including CRDs); other YAML is left byte-identical (`untouched: true`).

Four switch groups, all on by default:

- **Server metadata** (`serverMeta`): removes `metadata.managedFields`, `uid`, `resourceVersion`, `generation`, `creationTimestamp`, `selfLink` on each object and on workload templates. Template cleaning applies ONLY to these kinds: `Deployment`, `DeploymentConfig`, `StatefulSet`, `DaemonSet`, `ReplicaSet`, `ReplicationController`, `Job`, `CronJob` (`spec.template.metadata`, plus CronJob `spec.jobTemplate.metadata` / `spec.jobTemplate.spec.template.metadata`). Labels, annotations and everything else in templates stay.
- **Status** (`status`): removes the top-level `status` block.
- **Tooling annotations** (`annotations`): removes the known kubectl / Deployment / OpenShift annotations from top-level `metadata.annotations` only (list in `cleaner.js`: `TOOLING_ANNOTATIONS`).
- **Ownership & lifecycle** (`ownership`): removes `metadata.ownerReferences` and `metadata.finalizers`.

Other rules that must not regress (covered by tests):

- Multi-document YAML and `kind: List` / `*List` are supported (items cleaned recursively). A `kind: List` without `apiVersion` is not treated as a Kubernetes object.
- An empty `metadata` / `annotations` / template `metadata` map is only deleted when that pass actually removed something from it.
- YAML 1.1 semantics matching Kubernetes (go-yaml v2): leading-zero ints are octal (`0644` → `420`), `<<` merge keys are resolved (own keys win), integers outside ±2^53 are preserved exactly with a BigInt-backed tag (digit runs longer than 1024 chars fall back to strings), strings (`yes/no`, dates, quoted numbers) stay strings.
- Alias bombs are capped (`maxAliases: 50`) and shared references stay as anchors/aliases (`noRefs: false`) instead of being expanded.
- `clean()` returns `{ ok, empty?, error?, output, docs, objects, removed, byGroup, untouched }`. Errors are typed: `code: 'parse'` (with 1-based `line`/`column` when available), `'serialize'` (e.g. a scalar too large for the serializer) or `'parser-missing'`.
- Non-Kubernetes, comments-only and `null`-only inputs are returned byte-identical with `untouched: true`.
- Cleaning is idempotent: cleaning cleaned output removes nothing and does not change it.

## UI behavior and invariants

- Input cap: 10 MB, whether pasted or dropped (UTF-8 byte size; decoded text can be larger than the raw file). Oversized pasted input → error state “Input too large”. Oversized or unreadable files (including files that expand past 10 MB when decoded) are rejected with a non-destructive notice (`showFileNotice`) that leaves current output, readout and buttons untouched.
- Errors are typed in the UI: parse errors show `LINE`/`COL` + parser message + “Fix the YAML in 01 INPUT…”; `serialize` → “Too large to serialize”; missing parser → “YAML parser unavailable”. Hints live in `#outputErrorHint`.
- Race safety: `state.loadSeq` invalidates stale file reads on newer drops, Clear and manual edits. Copy only shows “Copied” if `state.output` still equals the copied text; a late clipboard promise must not paint over newer state or erase a file notice.
- Rendering: output up to 300,000 chars is syntax-highlighted; larger output is plain text (`textContent`) to keep the DOM small. Inputs over 500,000 chars use a 300 ms debounce (110 ms otherwise). `countLines` counts lines without allocating arrays.
- Highlighter uses `[\s\S]` and only spaces/tabs for indentation so U+2028/U+2029 and CR never crash it; rendering falls back to plain text if it ever throws. Always escape text with `escapeHtml` before assigning `innerHTML`.
- Accessibility: editors show a 2 px solid focus outline (`:focus-visible`, offset −2px); switches are described with `aria-describedby` (`#hint-*`), counters are `aria-hidden`, the readout is `role="group"`; a single visually hidden live region (`#srStatus`, `role="status"`, `aria-live="polite"`, `aria-atomic`) announces cleaning summaries, errors, file notices, copy success/failure and “Output cleared.” Do not add a second live region or `role="alert"` that would double-announce.
- Mobile (≤640 px): keys are 40 px tall, switches 42 px, `.well-head` does not wrap, the well body is `clamp(240px, 34vh, 330px)` so Copy/Download fit in the first 390×844 viewport. Re-check this if you touch mobile spacing.
- Non-file drops are prevented from navigating the page outside editable fields; textareas keep native text-drop behavior.
- `showCopied()` only restores `outputMeta` when it was showing “Copy failed”, so it never erases a file-rejection notice.

## Design system (Instrument)

- Palette tokens live at the top of `styles.css`: olive-graphite surfaces (`--bench`, `--panel`, `--panel-2`, `--well`, `--key`), bone text (`--bone`, `--bone-2`, `--muted`), one signal orange (`--signal`), danger only for errors.
- Rules: no decorative gradients, no glows, no blur; depth via 1px rules and recessed wells; radii 0–2px (LED dots excepted); 1px hairlines; tabular monospace for readouts/YAML; sentence-case English UI copy.
- Do not reintroduce the previously removed masthead privacy plate or footer title block; do not switch back to pill toggles or generic rounded cards. Keep CSS variables used (no orphans) and responsive rules consistent.
- The main page must stay tool-first: keep `.brief` to a short answer-first summary plus links. Long-form content (removal table, what to keep, yq/kubectl-neat comparison, verification, limits, privacy, FAQ) lives on `clean-kubernetes-yaml/index.html`, styled with `.notes` in Instrument (prose at a readable measure, hairline rules, recessed table/pre frames, no cards/gradients). On mobile the comparison table scrolls inside a focusable `.notes-table-wrap` region; do not let the page overflow horizontally.
- The `.mission` (`min-height: 2.7em`) and `.lede` (`min-height: 4.8em`; `6.4em` at ≤390px) reservations compensate for the Archivo webfont swap and keep desktop CLS low. Re-measure CLS (Lighthouse or layout-shift observer) if masthead copy, widths or font sizes change.
- UI copy is English, concise and action-oriented (“Copy”, “Download .yaml”, “Open file”, “Clear”, “Fix the YAML in 01 INPUT…”). Keep the English `README.md` in sync with behavior, and keep the `.notes` FAQ/comparison/limits aligned with the README.

## Working on changes

- Read the code first; preserve existing behavior unless the task asks otherwise. Prefer small, targeted diffs.
- When changing cleaner rules, add/adjust tests in `tests/cleaner.test.js` and run `node --test tests/`.
- When changing UI behavior, verify by opening `index.html` in a browser (desktop and 390×844 mobile) and exercise: clean, invalid YAML, oversized input, drop, copy, Clear, toggles. Headless Chromium may be used for automated checks; keep ad-hoc scripts out of the repo unless they are dependency-free tests that belong in `tests/`.
- Do not add external requests, analytics, CDNs, new runtime dependencies or build tooling.
- Never commit secrets, tokens, credentials, environment details or personal paths.
- Update `docs/third-party.md` (versions, licenses, SHA-256) whenever vendored files change, and `README.md` when user-facing behavior changes.
- Keep `link rel="canonical"`, `og:url`, `og:image`, `twitter:image` and the JSON-LD URLs/`@id`s in `index.html` and `clean-kubernetes-yaml/index.html` pointing at the public site domain (use `../` for shared assets on the guide), and keep `assets/social-preview.png` in sync with the UI. The `Person` `@id` (`https://github.com/danifernandezs`) must match across both pages; keep the author linked via GitHub, not the personal site root.
- Keep `sitemap.xml` `lastmod` (both URLs), JSON-LD `dateModified`/`softwareVersion` and the visible “Last reviewed” dates consistent; change the dates only for substantive content or release changes, not cosmetic commits.
- Keep `llms.txt` in sync with the guide anchors (`#what-kubectl-adds`, `#what-kubestrip-removes`, `#what-to-keep`, `#browser`, `#privacy`, `#yq`, `#kubectl-neat`, `#compare`, `#verify`, `#limits`, `#faq`) and docs links. It is a map for agents, not a ranking lever.
- Do not add `FAQPage`/`HowTo` JSON-LD, ratings/reviews, keyword-variant pages, analytics, cookies, CDN scripts or remote requests. The FAQ must stay visible HTML, and the privacy promise (“no runtime network requests”) is a hard constraint.
- Git: work on `main`; commit messages follow the existing style (`fix(cleaner): …`, `fix(ui): …`, `test: …`, `docs: …`, `style: …`). Do not rewrite history or force-push without explicit approval from the repository owner. Ask before large refactors or scope changes.
- License: Apache-2.0 for the project; third-party components keep their own licenses (see `docs/third-party.md`).
