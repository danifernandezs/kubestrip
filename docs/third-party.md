# Third-party components

kubestrip ships no runtime framework and makes no network requests. Everything it needs is vendored in this repository:

- the YAML parser: **js-yaml 5.6.2** (MIT)
- two type families: **Archivo** (SIL OFL 1.1, no Reserved Font Name) and **IBM Plex Mono** (SIL OFL 1.1, Reserved Font Name “Plex”)

kubestrip's own code and documentation are licensed under the [Apache License 2.0](../LICENSE). Each third-party component keeps its own license, included next to its files. This document records versions, origins, license files and SHA-256 checksums so the vendor directory can be audited at a glance.

## js-yaml 5.6.2 — MIT

- **Source:** npm [`js-yaml@5.6.2`](https://www.npmjs.com/package/js-yaml/v/5.6.2), `dist/browser/js-yaml.umd.min.js` and its source map.
- **License file:** [`assets/vendor/LICENSE-js-yaml.txt`](../assets/vendor/LICENSE-js-yaml.txt) (MIT, © 2011-2015 Vitaly Puzrin).
- **Files:** `assets/vendor/js-yaml.umd.min.js` (64,491 B), `assets/vendor/js-yaml.umd.min.js.map` (307,477 B).
- **Notes:** unmodified, byte-identical to the npm 5.6.2 browser build (the map is referenced by `//# sourceMappingURL=` at the end of the UMD file). `argparse` is a dependency of js-yaml's CLI only (`bin/js-yaml.mjs`); the UMD browser bundle does not reference or bundle it. MIT requires the copyright and permission notice to travel with the software: that is the license file above.

## Archivo (variable, wdth + wght) — SIL OFL 1.1

- **Upstream:** [Omnibus-Type/Archivo](https://github.com/Omnibus-Type/Archivo) (variable TTF, `Archivo[wdth,wght].ttf`).
- **Web build used:** [`@fontsource-variable/archivo@6.0.3`](https://www.npmjs.com/package/@fontsource-variable/archivo/v/6.0.3), `files/archivo-latin-wdth-normal.woff2` and `files/archivo-latin-ext-wdth-normal.woff2`.
- **License file:** [`assets/fonts/LICENSE-Archivo.txt`](../assets/fonts/LICENSE-Archivo.txt) (SIL OFL 1.1; identical to upstream `OFL.txt`). **No Reserved Font Name is declared**, so subsetting and modification are allowed while keeping the name, provided the copyright and license travel with the font and derivatives stay under the OFL.
- **Files:** `assets/fonts/archivo-latin-wdth-normal.woff2` (103,264 B), `assets/fonts/archivo-latin-ext-wdth-normal.woff2` (89,544 B).
- **Notes:** latin and latin-ext web subsets of the variable font (weights 100–900, widths 62%–125%). Loaded through `@font-face` in `assets/css/styles.css` with `unicode-range`; latin-ext is only fetched when a page needs those glyphs.

## IBM Plex Mono (Regular 400, Medium 500, SemiBold 600) — SIL OFL 1.1, Reserved Font Name “Plex”

- **Upstream:** [IBM/plex](https://github.com/IBM/plex) (`packages/plex-mono/fonts/split/woff2`).
- **Package used:** [`@ibm/plex-mono@2.5.0`](https://www.npmjs.com/package/@ibm/plex-mono/v/2.5.0), official IBM build, `fonts/split/woff2/`.
- **License file:** [`assets/fonts/LICENSE-IBMPlexMono.txt`](../assets/fonts/LICENSE-IBMPlexMono.txt) (SIL OFL 1.1, © 2017 IBM Corp. with Reserved Font Name “Plex”; identical to the package's `LICENSE.txt`).
- **Files:** 15 woff2 splits — 3 weights × 5 subsets (`Cyrillic`, `Latin1`, `Latin2`, `Latin3`, `Pi`), named `IBMPlexMono-<Weight>-<Subset>.woff2`.
- **Notes:** these are **IBM's own official split files**, unmodified (byte-identical to `@ibm/plex-mono@2.5.0`). They were chosen instead of third-party subset builds on purpose: OFL treats pre-cut subsets as Modified Versions, and Modified Versions may not carry the Reserved Font Name “Plex” without written permission. IBM's own splits are Original Version files distributed by the copyright holder, so the “Plex” name is used correctly. Do not subset, convert or rename these files. The `unicode-range` values in `styles.css` come from IBM's `IBMPlexMono-{Regular,Medium,SemiBold}.css` (with the `local()` sources removed so only the vendored files are used); latin-ext files are not part of this set because IBM's official splits use Latin1/Latin2/Latin3 instead.

## Development-only tools (not distributed)

Node.js (used to run the cleaner tests) and Chromium (used to verify the UI locally) are not part of the shipped app and are not vendored in this repository.

## SHA-256 checksums

Verify from the repository root with:

```sh
sha256sum -c <<'EOF'
<lines below>
EOF
```

```
78115d4bf2f456a5acd5243364a1fa512e973080f5da2e699ff412c6e6a147e1  assets/vendor/js-yaml.umd.min.js
f3a5d6c59add32b8f169dd85e3f764c25863555d20d4ebe7e6c3732770c9410a  assets/vendor/js-yaml.umd.min.js.map
a07bc24468b9654ce76a547d47a2db282d07733b715db4c73a98bd63961f9550  assets/vendor/LICENSE-js-yaml.txt
fe00637d088182d5e5c499c491a80ad1a1d4edcadf5f291bc13acd61c60ac291  assets/fonts/archivo-latin-wdth-normal.woff2
f3129bce4f5f5c84f351968e30ce3065eb3a845d99969aa8db4a2e1b1a2d50e2  assets/fonts/archivo-latin-ext-wdth-normal.woff2
108b4e57c9c796d3d38d0428ca7ee39de47ad93187302718d9b2d8864b9b716b  assets/fonts/LICENSE-Archivo.txt
7e6b2818edbd8f6a01ae80641cc8f16a51080d08fb4e532be3a0b6f74adb07da  assets/fonts/LICENSE-IBMPlexMono.txt
44e877f4d7718832f438809250ec677f75b0bba9dcb3b0076aaf00f08d9385d4  assets/fonts/IBMPlexMono-Regular-Cyrillic.woff2
e8993d946649b9d01abb1ed06d574b19d8ea3e66b5c3948602db335c44c18e56  assets/fonts/IBMPlexMono-Regular-Latin1.woff2
8c5e48e4c6ee60346744db62fd8bbf530c21e531e1a1498c3a410ed8f7d3986e  assets/fonts/IBMPlexMono-Regular-Latin2.woff2
1ff2d301f841079fa2ad3908cfb34a60edd80966e8c9dd3b82d8a8ec8e4df947  assets/fonts/IBMPlexMono-Regular-Latin3.woff2
b8002770aa636f544ba43e124da6a227301769754f295eae26e16475b469c767  assets/fonts/IBMPlexMono-Regular-Pi.woff2
b7b352381265d31cc4845ca9d6321b869ae5913c4504bf61aed30baedab77a27  assets/fonts/IBMPlexMono-Medium-Cyrillic.woff2
41201b658a328b9d00368215c2f1102770f80b15952ab82631e4006255e6365d  assets/fonts/IBMPlexMono-Medium-Latin1.woff2
86208dbe8e00256a77bc3edd09aa6a584b0da393caa1fb200d44eac1d578512c  assets/fonts/IBMPlexMono-Medium-Latin2.woff2
a90d0ca2314298c0bc32791af9996e2ea2a0c541fee8fbde9601d82556c87d45  assets/fonts/IBMPlexMono-Medium-Latin3.woff2
92bd18415e8c43a2569f615e4e84a94b1b1c4e0377ba9d8f4d894bbf6ffcc39d  assets/fonts/IBMPlexMono-Medium-Pi.woff2
52159d6f3dd7f498f4d3574502d5ef821c0b4cec08c809822dfb2f424efd48e8  assets/fonts/IBMPlexMono-SemiBold-Cyrillic.woff2
b7acd05041ab65f3b7039e218ddd893065e11a07e85ea85019473152a51b6b7d  assets/fonts/IBMPlexMono-SemiBold-Latin1.woff2
68730f933dc5bbd8b011abaf59fdc151bd1eeb8461979aafa84c14c33f5869d2  assets/fonts/IBMPlexMono-SemiBold-Latin2.woff2
96389e2f2e73a872859cd9b62e4fd1a86883af5a45a7ee44a81690f66ff7a1f5  assets/fonts/IBMPlexMono-SemiBold-Latin3.woff2
1637166246d386507b1351d59ddda93b732f781d06c0a6574e486104a00897b1  assets/fonts/IBMPlexMono-SemiBold-Pi.woff2
```
