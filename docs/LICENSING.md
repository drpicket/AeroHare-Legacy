# AeroHare Licensing Policy

## 1. Proprietary License Direction

AeroHare's original code is **proprietary, closed-source, and commercially
distributable**. The project owner intends to distribute AeroHare as a
commercial product without granting recipients any rights to the source code
beyond what is required to run the application.

This policy applies to all original project code:

- `src/` — browser flight simulation modules (JavaScript)
- `src-tauri/` — native desktop wrapper (Rust)
- `tools/` — build, packaging, and license tooling scripts
- `docs/` — project documentation
- `assets/` panel prototypes generated locally (`c172-common-panel-proto.gltf/.bin`)
- Any future original code, assets, or documentation created by the project

No open-source license is granted for these components. The repository is kept
private and source code is not published.

## 2. Component Classification

| Component | License status | Distribution obligation |
|-----------|---------------|------------------------|
| Original code (`src/`, `src-tauri/`, `tools/`, `docs/`) | Proprietary (owner) | No source distribution; closed-source |
| Three.js (`vendor/three.module.js`, `vendor/jsm/*`) | MIT | Retain copyright notice and permission notice in distributed builds |
| Tauri (`src-tauri/` dependencies) | MIT OR Apache-2.0 | Retain notices; Apache-2.0 also requires NOTICE retention where applicable |
| Rust crate dependencies | Mostly MIT / Apache-2.0 / Unicode-3.0 / Zlib; a few MPL-2.0 (weak copyleft) | Retain notices; comply with MPL file-level terms for the 5 MPL packages (cssparser, cssparser-macros, dtoa-short, option-ext, selectors) |
| C172 aircraft assets (`assets/c172p/`) | GPL-2.0 (FlightGear c172p-team) | GPL obligations apply; see section 3 |
| LICENSES/ directory license texts | Third-party licenses | Must be included in distributed builds (unchanged) |

Third-party license texts are preserved unchanged. Nothing in this policy
alters any third-party license grant.

## 3. GPL-Covered Assets and Distribution Obligations

The C172 aircraft model and textures under `assets/c172p/` originate from the
FlightGear `c172p-team/c172p` project (branch `2024.2.0`, commit
`38aeeeb0c4e02ba1e7cd56128366e54778dffdda`) and are licensed under **GPL-2.0**.

Key facts established during provenance review:

- Texture PNGs and `c172-common.bin` are byte-identical to upstream.
- `c172-common.gltf` differs from upstream (one added material, references to
  absent images); geometry counts match upstream.
- `c172-common-panel-proto.gltf/.bin` are local derivatives generated with
  Blender; they do not exist upstream.
- Upstream `.blend` sources and export scripts are not present locally, so the
  derivative chain cannot be fully reproduced from local files alone.

**Open legal question (unresolved):** whether distributing GPL-2.0 assets
alongside proprietary AeroHare code in a commercial product creates a "combined
work" whose distribution is subject to GPL terms, potentially requiring source
code disclosure of the combined work. This question requires qualified legal
review and has **not** been resolved. Until resolved:

- Do not claim proprietary clearance for the combined distributed product.
- Do not treat GPL assets as freely combinable with proprietary code.
- Any commercial release that ships the GPL assets must be reviewed by counsel
  first.

## 4. Investigation: Replacing GPL Assets with Independently Licensed Assets

The owner asked whether replacing the GPL C172 assets with independently
licensed or commissioned assets would simplify future commercial distribution.
This is an investigation only; no assets have been removed or replaced.

**Analysis:**

1. **Commissioned original assets** — commissioning a C172-like aircraft model
   (mesh, textures) from an artist or studio under a work-for-hire or explicit
   assignment agreement gives AeroHare full ownership. This removes the GPL
   combined-work question entirely for the aircraft assets and allows clean
   proprietary distribution. Cost: modeling/artist fees plus QA time.

2. **Permissively licensed replacement assets** — sourcing an equivalent model
   under CC0 (e.g., Poly Haven models) or a permissive license (MIT, Apache-2.0,
   CC-BY with attribution) avoids GPL obligations while retaining third-party
   attribution requirements. CC0 is the cleanest option: no attribution needed,
   no copyleft. Cost: finding a visually suitable model; license verification.

3. **Commercially licensed assets** — purchasing a licensed model with an
   explicit commercial/redistribution license. Varies by vendor; terms must be
   checked per asset.

4. **Keep GPL assets and resolve via legal review** — retain current assets and
   obtain counsel's determination on combined-work distribution. If counsel
   concludes GPL compliance (e.g., distribution of the assets as separate files
   with GPL notices and source availability for the assets themselves) can be
   met without disclosing proprietary code, this is the lowest-cost path but
   carries residual risk and ongoing compliance burden.

**Conclusion:** replacing the GPL assets with commissioned or CC0 assets would
remove the unresolved combined-work question for the aircraft and simplify
commercial distribution. Whether to do so is an owner decision; no replacement
has been performed. The existing GPL assets remain in place pending that
decision.

## 5. Commercial Release Requirements

Before any commercial release:

1. **Legal review of GPL assets** — counsel must resolve the combined-work
   question (section 3) or the GPL assets must be replaced (section 4).
2. **Third-party notices** — include `THIRD_PARTY_NOTICES.md` and the
   `LICENSES/` directory texts in the distributed build.
3. **MPL compliance** — the 5 MPL-2.0 Rust packages require their license text
   to be included; no modification of MPL-covered files is assumed.
4. **MIT/Apache notices** — retain Three.js and Tauri copyright/license notices.
5. **Cargo license field** — intentionally left empty (UNSPECIFIED); consistent
   with proprietary/no-open-source-grant direction. Do not populate it with an
   open-source license without owner approval. See
   `docs/cargo-license-field-explanation.md`.
6. **No source publication** — do not publish source code to public repositories,
   package registries, or release artifacts that include source.

## 6. Repository Handling

- The GitHub repository (`drpicket/AeroHare`) is **private**. Source code is not
  published.
- Do not convert the repository to public, publish branches, or push source to
  public mirrors.
- Release artifacts (DMG, installer bundles) may be distributed commercially;
  they contain compiled binaries and third-party notices, not original source.

## 7. Contributor Considerations

Because the project is proprietary:

- Contributions should be made under an agreement assigning rights to the owner
  (work-for-hire or explicit assignment). No open-source contributor license
  grant applies.
- Existing commits in the private repository are owned by the project owner;
  no third-party contributions have been accepted that would require relicensing.
- Any future external contributors must sign a contribution agreement before
  code is merged.

## 8. Outstanding Legal Questions

1. **GPL combined-work question** — unresolved; requires qualified legal review
   (section 3). Blocks commercial release if GPL assets are retained.
2. **Asset replacement decision** — owner has not decided whether to commission
   or source replacement aircraft assets (section 4).
3. **Cargo license field** — intentionally empty; any future change requires
   owner approval and should reflect proprietary status, not an open-source grant.
4. **MPL-2.0 package compliance** — confirm license texts for cssparser,
   cssparser-macros, dtoa-short, option-ext, selectors are included in the
   distributed build.
5. **Reproducibility gap** — upstream `.blend` sources and export scripts for the
   C172 assets are not present locally; the derivative chain cannot be fully
   reproduced from local files. This should be noted in any legal review of the
   GPL assets.