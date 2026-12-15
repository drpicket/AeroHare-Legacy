# AeroHare — C172 GPL-2.0 Compliance Audit

**Audit type:** READ-ONLY. No assets were modified, removed, replaced, or downloaded.
No application functionality or license files were changed. Nothing was staged,
committed, or pushed.

**Date:** 2026-12-15
**Upstream reference:** FlightGear `c172p-team/c172p`, branch `2024.2.0`, commit
`38aeeeb0c4e02ba1e7cd56128366e54778dffdda`, `Models/` directory.

---

## 1. Complete Asset Inventory

### `assets/c172/` (distributed with the app)

| File | Size (bytes) | SHA-256 |
|------|-------------|---------|
| `c172-common.gltf` | 173,245 | `f158d0cf63b40d5f0f0a5c1468dbcb32d6f41ca6a2df0dbc2c057735c3f74318` |
| `c172-common.bin` | 1,497,128 | `693a89b81166ee89cef9e747ca0388023516c99c79e10bb68d3e6f0ff9d29a8a` |
| `c172-common-panel-proto.gltf` | 175,358 | `a2b9b128811fc2b7a7495d5bc61207f74130a586af5f2edf3b84a893b14e7c6d` |
| `c172-common-panel-proto.bin` | 1,575,292 | `5047b8aa83616d7ebf142151b4c3f81d704dbfc64427aaeaee87c7bef79dca15` |
| `fuselage.png` | 1,567,201 | `0abd235787aff3875e4925dbdea66548ab4ebf777817f2f6440861555586a004` |
| `fuselage-normal.png` | 593,986 | `678129b798af241442b72d07f04855b93f10d1228ca8912783eb13525c461cfd` |
| `wing.png` | 836,854 | `bac29254864db96988d8f4917df04d04e0a9915e5b0de52d9b9bd75a32553950` |
| `wing-normal.png` | 397,016 | `7b4f1f73ce6f3c699b7e215ac7f7722296619dbb9232ca49acc68c6cc1a0bc01` |
| `tail.png` | 882,373 | `2248e1fb506af432dd06904e79e6b2d42d228642226b1261ad982b1bae17f0ac` |
| `tail-normal.png` | 400,148 | `a58a9e5074af24010718f3bd45685bedcfa260f84eccdfd6086f8d560d3af465` |
| `glass-alpha.png` | 128 | `1f7a9d02158433c4865e8968bf8e19fde8f69691884da95347f6be3aebdb98ce` |
| `panel.png` | 3,054,403 | `d9f2bb0ca47ee8aa4503854e253bcfa3dc284e13f991df73ea6951a012c9574e` |
| `plastic-scuffed-orm.png` | 4,937,261 | `5b623f57cc37db1e1310a25d13b7d6ee56d231effd3cb22b7e7c3362a0628e57` |
| `scuffed-plastic-white-albedo.png` | 27,563 | `746c7f1f13814a0a47986b1e306597ebed7153b0db26434a43cea61e1f49d13c` |
| `worn-shiny-metal-albedo.png` | 3,597,006 | `4efee4f9b59edf554ab0ba8a105e7d7fd2d42d269f202d3529e835f255c79f9e` |
| `worn-shiny-metal-normal.png` | 2,390,041 | `2b5dd179d5b18d45d28bf41fb9ea23e3c6e6ca4360c7beb55d35486df9f3d58f` |
| `worn-shiny-metal-orm.png` | 2,324,179 | `5d21d3788c2a3993552a2af1f1f7ac12966cbd560df33fe71c9f50b210d5becd` |
| `synth-rubber-albedo.png` | 7,475,804 | `8ee34ef0b9e88e7c7910309ad7f32e8a398cf332a42e34b05fae4bfbd67c3721` |
| `synth-rubber-normal.png` | 12,336,144 | `461d8bbb0b86811bb2e5306dd961b5bc87ddeeb3abedb989878f06e0e1a503aa` |
| `synth-rubber-orm.png` | 5,034,807 | `58a9f64e16ec307f64ffb61fc0ba035f79412b2ab0ba58d5890f0ebc207d896b` |

### `assets_c172/` (reference material, NOT referenced by application code)

| File | Size (bytes) | SHA-256 |
|------|-------------|---------|
| `c172p.ac` | 210,845 | `3b1e98bca46d5d8a057d3855c7fd44a7a473dd51f0bfee8b5ed1fc377afc1b1a` |
| `c172p-01.rgb` | 52,993 | `054c278f16a750ef890e979577f26a2a7231e53baff2abc61ecf1b2c5e18025a` |

`assets_c172/` is not copied into `dist/` and no code in `src/` or `tools/`
references it (verified by grep). It appears to be retained upstream reference
material (AC3Db scene + SGI texture).

### Git tracking status

- `assets/c172/*` (base gltf/bin/textures) and `assets_c172/*`: tracked in git
  (committed in `1b65843` "Initial Commit").
- `assets/c172/c172-common-panel-proto.gltf/.bin`: **untracked** (working-tree
  only).

---

## 2. Upstream Provenance and Hash Verification

Provenance was verified in a prior session by SHA-256 comparison against raw
upstream files at commit `38aeeeb0c4e02ba1e7cd56128366e54778dffdda` (documented
in `THIRD_PARTY_NOTICES.md`). Local hashes recomputed in this audit match the
documented values.

- **Byte-identical to upstream:** all 16 texture PNGs referenced by
  `c172-common.gltf`, plus `glass-alpha.png`, and `c172-common.bin` (hash
  `693a89b8...` confirmed identical to the documented upstream hash).
- **Not present upstream:** `c172-common-panel-proto.gltf/.bin` — HTTP 404
  confirmed against upstream in the prior session; these are local derivatives.

---

## 3. Original vs Modified File Classification

| Classification | Files | Evidence |
|---------------|-------|----------|
| **Verbatim upstream copies** | All texture PNGs, `c172-common.bin` | SHA-256 byte-identical to upstream (prior verification) |
| **Modified derivative** | `c172-common.gltf` | Local has 25 materials vs 24 upstream (adds `seat-mounts.005`); upstream references 3 images absent locally (`brushed-metal-albedo.png`, `brushed-metal-normal.png`, `brushed-metal-orm.png`); geometry counts identical (nodes=153, meshes=141, accessors=548); buffer URI points to the same `c172-common.bin` |
| **Local derivative (no upstream counterpart)** | `c172-common-panel-proto.gltf/.bin` | Generated locally with Blender; 154 nodes, 142 meshes, 26 materials; does not exist upstream (404 confirmed) |
| **Reference material** | `assets_c172/c172p.ac`, `c172p-01.rgb` | AC3Db scene referencing `c172p-01.rgb`; not used by the application. Repository identification (metadata only): `c172p.ac` corresponds to `Models/c172p.ac` in **FGMEMBERS/c172p**; `c172p-01.rgb` corresponds to `AI/Aircraft/c172/Textures/tf-sex/c172p-01.rgb` in **FGDATA/fgdata**. Neither is present in `c172p-team/c172p` at the pinned commit (confirmed by listing). Byte-level hash verification not performed under the no-download constraint. |

Note: neither `c172-common.gltf` nor `c172p.ac` contains embedded copyright or
license strings (grep confirmed). Attribution relies on external notices.

---

## 4. Available and Missing Source Materials

**Available locally:**
- `assets/c172/` gltf/bin/textures (as inventoried above).
- `assets_c172/` AC3Db reference files.
- `render_cockpit.py` — Blender script that imports `assets/c172/c172-common.glb`
  and sets up a cockpit camera. Note: it references `c172-common.glb`, which is
  **not present** in `assets/c172/` (only `.gltf`/`.bin`). This script is a
  rendering helper, not an export script for the distributed assets.

**Missing locally:**
- Upstream `.blend` source files for the C172 model — absent; the derivative
  chain cannot be fully reproduced from local files alone.
- Upstream export/conversion scripts (FlightGear model export pipeline) — absent.
- `c172-common.glb` referenced by `render_cockpit.py` — absent.
- The three `brushed-metal-*` images referenced by upstream `c172-common.gltf` —
  absent locally (upstream references them; local gltf does not).
- No script that regenerates `c172-common-panel-proto.gltf/.bin` from a `.blend`
  is present in the repository.

**Recoverable upstream source materials (verified by directory listing at commit
`38aeeeb0c4e02ba1e7cd56128366e54778dffdda`; nothing downloaded):**
- `dev/blender/` contains **50 `.blend` files** (`c172p-01.blend` through
  `c172p-50.blend`), plus `FDM-Datum-axes/` and `Instruments/` subdirectories.
  These are the recoverable model sources for the C172 package.
- Repo root contains `io_scene_ac3d.zip` (Blender AC3D import/export addon).
- `dev/` contains `.xcf` texture-mask source files (glass masks, ice, panel
  parts) but **no Python export/conversion scripts** — the upstream repo ships
  no glTF export pipeline script at this commit.
- `Models/` at this commit contains **only PNG textures** — no `c172p.ac` or
  `c172p-01.rgb` (confirmed by listing).

**Conversion-process trace:**
- `c172-common.gltf` carries generator string `Khronos glTF Blender I/O v4.0.44`;
  `c172-common-panel-proto.gltf` carries `Khronos glTF Blender I/O v5.3.43`.
  The two derivatives were exported with different Blender versions, and no
  export script accompanies either locally or upstream at this commit.
- The local git history contains only two asset-touching commits (`169cd46`
  "procedural rudder toe pedals", `1b65843` "Initial Commit"); neither records
  an asset-generation or export step. The modification to `c172-common.gltf`
  (added material, dropped image references) cannot be traced to a reproducible
  pipeline from materials present in this working tree.

---

## 5. GPL Notice and Attribution Requirements

**Confirmed requirements (from GPL-2.0 text in `LICENSES/flightgear-c172-GPL-2.0.txt`):**
- The GPL-2.0 license text must be included with distributed copies.
- Attribution to FlightGear c172 contributors is required on redistribution
  (as noted in `src/aircraftAssetLoader.js` lines 71–73).

**Existing notice infrastructure:**
- `LICENSES/flightgear-c172-GPL-2.0.txt` — full GPL-2.0 text.
- `LICENSES/README.md` — maps license files to components; states these must be
  included in every distributed build.
- `THIRD_PARTY_NOTICES.md` — documents provenance, hashes, and derivative status.
- `src/aircraftAssetLoader.js` carries an inline licensing comment.

**Distribution process preservation (verified):**
- `tools/stage_frontend.js` INCLUDE list copies `assets`, `LICENSES`, and
  `THIRD_PARTY_NOTICES.md` into `dist/`.
- `dist/` currently contains: `LICENSES/` (README, threejs-MIT.txt,
  flightgear-c172-GPL-2.0.txt, tauri-MIT.txt), `THIRD_PARTY_NOTICES.md`, and
  `assets/c172/` with all 20 files. Notices are preserved in the staged build.

---

## 6. Corresponding-Source Checklist

GPL-2.0 §3(b) requires providing corresponding source for distributed code.
Status per component:

| Component | Corresponding source available? | Gap |
|-----------|-------------------------------|------|
| `c172-common.gltf` (modified derivative) | ❌ No `.blend` or export script locally | Need upstream `.blend` + export pipeline, or document the modification process |
| `c172-common.bin` (verbatim) | ✅ Upstream source available at pinned commit | Fetchable from upstream repo |
| Texture PNGs (verbatim) | ✅ Upstream source available at pinned commit | Fetchable from upstream repo |
| `c172-common-panel-proto.gltf/.bin` (local derivative) | ❌ No generation script or `.blend` present | Need the Blender project/script that produced it, or reconstruct it |
| `assets_c172/` reference files | ⚠️ Repository identified (FGMEMBERS/c172p model, FGDATA/fgdata texture); bytes not hash-verified | Confirm byte-level origin if distributed; note `c172p.ac` references 4 textures but only 1 exists locally |

**Action needed:** obtain or reconstruct corresponding source for the two
derivative files (`c172-common.gltf` modification and panel-proto generation)
before distribution, or replace them with verbatim upstream assets.

---

## 7. Recommended Distribution Layout for GPL-Covered Assets

Recommended layout (consistent with current `dist/` staging):

```
dist/
├── LICENSES/
│   ├── README.md                      # component-to-license mapping
│   ├── flightgear-c172-GPL-2.0.txt    # full GPL-2.0 text
│   ├── threejs-MIT.txt
│   └── tauri-MIT.txt
├── THIRD_PARTY_NOTICES.md            # provenance, hashes, derivative status
├── assets/
│   └── c172/
│       ├── c172-common.gltf          # modified derivative — see notices
│       ├── c172-common.bin           # verbatim upstream
│       ├── c172-common-panel-proto.gltf/.bin  # local derivative — see notices
│       └── *.png                     # verbatim upstream textures
├── index.html, src/, vendor/         # proprietary app code (no source published)
```

Requirements:
- Keep `LICENSES/flightgear-c172-GPL-2.0.txt` and `THIRD_PARTY_NOTICES.md` in
  every distributed build.
- Provide corresponding source for derivative files (see checklist above), or
  distribute them as separate files with GPL notices and source availability
  for the assets themselves — **this separation interpretation requires legal
  review** (see section 8).
- Do not claim proprietary clearance for the combined distributed product.

---

## 8. Outstanding Questions Requiring Legal Review

The following are **interpretations, not confirmed requirements**, and require
qualified legal advice:

1. **Combined-work question:** Whether distributing GPL-2.0 assets alongside
   proprietary AeroHare code in a commercial product creates a "combined work"
   whose distribution triggers GPL source-disclosure obligations for the whole
   product. **Unresolved.** Until resolved, do not claim proprietary clearance
   for the combined product.

2. **Asset separation interpretation:** Whether distributing the GPL assets as
   distinct files (with GPL notices and corresponding source for the assets)
   alongside proprietary binaries avoids GPL obligations extending to the
   proprietary code. **Requires legal review** — this is a common interpretation
   but not confirmed.

3. **Derivative modification disclosure:** The modified `c172-common.gltf`
   (added material, removed image references) and the panel-proto derivative
   must have corresponding source provided under GPL-2.0 §3(b). Whether the
   modification documentation in `THIRD_PARTY_NOTICES.md` satisfies this, or
   whether full `.blend`/export source is required, **requires legal review**.

4. **Reproducibility gap:** Upstream `.blend` sources and export scripts are not
   present locally. Whether this gap prevents compliant corresponding-source
   provision for the derivatives **requires legal review** and possibly
   obtaining upstream source files.

5. **Asset replacement decision:** Whether to commission or source replacement
   aircraft assets (see `docs/LICENSING.md` section 4) is an owner decision that
   would remove the combined-work question for the aircraft assets. No action
   taken.

---

## 9. Distribution Packaging Verification (Track B)

Verified against the current working tree and staged `dist/`:

**Notice inclusion (verified):**
- `tools/stage_frontend.js` INCLUDE list copies `assets/`, `LICENSES/`, and
  `THIRD_PARTY_NOTICES.md` into `dist/`; verification step checks required files.
- `dist/` currently contains `LICENSES/` (README.md, threejs-MIT.txt,
  flightgear-c172-GPL-2.0.txt, tauri-MIT.txt), `THIRD_PARTY_NOTICES.md`, and
  `assets/c172/` with all 20 files. GPL notices survive into the staged build.
- `LICENSES/README.md` states these files must be included in every distributed
  build (macOS DMG, Windows installer, GitHub release).
- Source-access information survives: `THIRD_PARTY_NOTICES.md` documents the
  upstream repository URL and pinned commit, satisfying the "where to obtain
  source" pointer for verbatim assets.

**Corresponding-source gap (unresolved):**
- No corresponding source for the two derivative files (`c172-common.gltf`
  modification, panel-proto generation) is present locally or in `dist/`.
- Upstream ships `.blend` sources but no export scripts at the pinned commit;
  the local repo has neither. GPL §3(b) corresponding-source provision for the
  derivatives remains unmet (see sections 4, 6, and question 8.3/8.4).

**Platform packaging gaps:**
- `src-tauri/tauri.conf.json`: productName "AeroHare", version "0.1.0-alpha.1",
  frontendDist "../dist", bundle targets "all"; icons include `.icns` (macOS)
  and `.ico` (Windows).
- macOS DMG was built locally (~56 MB); verification script passes.
- **No CI workflows exist** (`.github/workflows` absent) — no automated Windows
  build, no GitHub release automation. Windows installer packaging is unverified;
  building it requires a Windows host or cross-compilation setup that does not
  currently exist in the repo.
- `Cargo.toml` has `license = ""` (empty, intentional per proprietary direction,
  documented in `cargo-license-field-explanation.md`). This leaves the crate's
  license unspecified in metadata; confirm this is acceptable for distribution.

---

## Files Examined in This Audit

- `assets/c172/` — all 20 files (hashed)
- `assets_c172/c172p.ac`, `assets_c172/c172p-01.rgb` (hashed, header inspected)
- `LICENSES/README.md`, `LICENSES/flightgear-c172-GPL-2.0.txt`
- `THIRD_PARTY_NOTICES.md`
- `tools/stage_frontend.js` (INCLUDE list, notice preservation)
- `src/aircraftAssetLoader.js` (inline licensing comment, lines 71–73)
- `src/cockpit.js` (GPL reference comment)
- `render_cockpit.py` (Blender cockpit render helper; references absent `.glb`)
- `dist/` layout (LICENSES, THIRD_PARTY_NOTICES.md, assets/c172 presence)
- Git tracking status (`git ls-files`, `git log` for asset paths)
- Upstream repository directory listings at commit `38aeeeb0c4e02ba1e7cd56128366e54778dffdda`
  (`dev/blender/`, `dev/`, `Models/`, repo root) — metadata only, no asset bytes fetched
- `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, absence of `.github/workflows`

**No files were modified, removed, replaced, downloaded, staged, committed, or
pushed in this audit.** Upstream queries were limited to directory listings and
metadata; no external asset content was fetched into the workspace.