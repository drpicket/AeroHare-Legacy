# Third-Party Notices

AeroHare bundles the following third-party components. The project's own source
code (`src/`, `src-tauri/`, `tools/`, `docs/`) is **proprietary, closed-source,
and commercially distributable** — no open-source license is granted for it.
The obligations below apply only to the third-party components listed here and
are unaffected by the proprietary direction. See `docs/LICENSING.md` for the
full licensing policy.

## 1. Three.js r160 — MIT License

**Components:**
- `vendor/three.module.js` (core library, r160)
- `vendor/jsm/loaders/GLTFLoader.js`
- `vendor/jsm/utils/BufferGeometryUtils.js`

**License:** MIT (Copyright © 2010-2023 three.js authors)
**Full license text:** `LICENSES/threejs-MIT.txt`
**Upstream:** https://github.com/mrdoob/three.js (tag r160)

MIT requires retention of the copyright notice and license text in distributed
copies. Keep `LICENSES/threejs-MIT.txt` in every distribution.

**Header / provenance status (verified by SHA-256 against raw upstream files at tag r160):**
- `vendor/three.module.js` is a verbatim copy of upstream r160 and already carries
  the upstream SPDX license header. Its hash matches upstream exactly.
- `vendor/jsm/loaders/GLTFLoader.js` and `vendor/jsm/utils/BufferGeometryUtils.js`
  are verbatim copies of upstream r160 **except** that upstream's `examples/jsm`
  files do **not** ship license headers. Local copies carry an added attribution
  header (comment-only, no functional change):

  ```js
  /**
   * @license
   * Copyright 2010-2023 Three.js Authors
   * SPDX-License-Identifier: MIT
   */
  ```

  Because of this added header, these two files are **modified from verbatim
  upstream r160** (comment-only change permitted by the MIT license). The core
  `three.module.js` remains byte-identical to upstream.

## 2. FlightGear C172 model package — GNU GPL-2.0

**Components:** files under `assets/c172/` and `assets_c172/`:
- `c172-common.gltf`, `c172-common.bin` (model geometry + binary buffers)
- `c172-common-panel-proto.gltf`, `c172-common-panel-proto.bin` (local derivative)
- Texture files: `fuselage*.png`, `wing*.png`, `tail*.png`, `panel.png`,
  `glass-alpha.png`, `synth-rubber-*.png`, `worn-shiny-metal-*.png`,
  `plastic-scuffed-orm.png`, `scuffed-plastic-white-albedo.png`
- `assets_c172/c172p.ac` (AC3Db ASCII scene file) and `assets_c172/c172p-01.rgb`
  (SGI image data, RLE, 3-D, 256×256, 4 channels)

**License:** GNU General Public License, Version 2
**Full license text:** `LICENSES/flightgear-c172-GPL-2.0.txt`
**Upstream:** https://github.com/c172p-team/c172p, branch `2024.2.0`, commit
`38aeeeb0c4e02ba1e7cd56128366e54778dffdda`, `Models/` directory

**Provenance (verified by SHA-256 against raw upstream files at the above commit):**

*Verbatim copies (byte-identical to upstream):*
- All texture PNGs listed above.
- `c172-common.bin` — hash `693a89b81166ee89cef9e747ca0388023516c99c79e10bb68d3e6f0ff9d29a8a`.

*Derivative (differs from upstream):*
- `c172-common.gltf` — local copy differs from upstream:
  - Local adds material `seat-mounts.005` (25 materials vs 24 upstream).
  - Upstream references three images absent locally: `brushed-metal-albedo.png`,
    `brushed-metal-normal.png`, `brushed-metal-orm.png` (19 images vs 16 local).
  - Geometry counts are identical (nodes=153, meshes=141, accessors=548); the
    buffer URI points to the same `c172-common.bin`.
  - This is a derivative work of the GPL-2.0 package.

*Local derivatives not present upstream:*
- `c172-common-panel-proto.gltf` and `c172-common-panel-proto.bin` do **not**
  exist in the upstream repository (HTTP 404 at the above commit). They are local
  derivatives: 154 nodes, 142 meshes, 26 materials, referencing
  `c172-common-panel-proto.bin`.

*Additional assets:*
- `assets_c172/c172p.ac` and `assets_c172/c172p-01.rgb` are present locally; their
  upstream provenance was not independently confirmed in this audit.

**Missing source materials (reproducibility gap):**
- The upstream repository ships `.blend` source files (e.g.
  `dev/blender/c172-common.blend`), but those sources are **not** present in this
  working tree. No Blender export scripts were shipped alongside the local GLTF
  derivatives, and the git history contains no references to asset-creation or
  export scripts beyond the initial commit. Consequently the exact conversion
  pipeline that produced `c172-common.gltf` and the panel-proto derivative cannot
  be reproduced from the materials present here.

**GPL-2.0 obligations when distributing:**
1. Include `LICENSES/flightgear-c172-GPL-2.0.txt` with every distributed build.
2. The C172 asset files and their derivatives must remain under GPL-2.0; do not
   add further restrictions on them.
3. Modified versions must carry prominent notices stating that they were changed
   (the GLTF export from Blender qualifies; document the conversion pipeline).
4. Provide the source for the GPL-covered parts. For these assets, the model and
   texture files themselves are the preferred form; keep verbatim copies unmodified
   in the distribution and reference the upstream repository URL and commit.

The game code in `src/` is separate from these assets and may be licensed
independently (GPL applies to the assets and their derivatives, not automatically
to unrelated code that merely loads them — though bundling them in one product
means the whole distributed product must comply with GPL terms for the covered
parts).

## 3. Tauri — MIT License

**Components:** `src-tauri/` (Rust wrapper, compiled into the macOS app binary)
**License:** MIT
**Upstream:** https://github.com/tauri-apps/tauri

Tauri's license text should be included in distributed builds alongside the
above licenses. Tauri is a build/packaging framework; its obligations are the
standard MIT notice retention.

## Notes

- `@tauri-apps/cli` and `puppeteer-core` are development tools only; they are
  not bundled into distributed builds.
- No other runtime dependencies exist (`package.json` has no production deps).
- The Rust crate license declaration (`src-tauri/Cargo.toml`) currently has an
  empty `license` field. Options and trade-offs are documented separately in
  `docs/cargo-license-field-explanation.md`; no license has been selected here.
- A reproducible inventory of Rust dependency licenses is generated by
  `tools/rust_license_inventory.py` into `docs/rust-dependency-license-inventory.json`
  and `docs/rust-dependency-license-summary.md`.