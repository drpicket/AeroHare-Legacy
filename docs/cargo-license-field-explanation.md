# Cargo.toml `license` Field — Options and Trade-offs

This document explains the options for the `license` field in
`src-tauri/Cargo.toml`. **No license has been selected here** — that is a decision
for the project owner. The field currently reads:

```toml
license = ""
```

An empty string means the crate declares no license. Tooling such as
`cargo-licenses` and dependency-inventory scripts treat this as `UNSPECIFIED`
(the workspace member `AeroHare 0.1.0` appears as UNSPECIFIED in the generated
Rust dependency inventory).

## What the field accepts

Cargo's `license` field takes an SPDX license identifier or expression:

- **Single identifier:** `license = "MIT"` or `license = "Apache-2.0"`.
- **SPDX expression (multiple licenses):** `license = "MIT OR Apache-2.0"` or
  `license = "(Apache-2.0 AND MIT)"`. Cargo supports SPDX expressions for the
  `license` field; the expression is parsed and validated by cargo tooling.
- **Empty / omitted:** no license declared. This is valid but leaves the crate's
  licensing ambiguous and shows as UNSPECIFIED in inventories.

## Common choices and their implications

| Choice | Meaning | Notes |
|---|---|---|
| `license = ""` (current) | No license declared | Ambiguous; downstream consumers have no stated terms. Inventory tools report UNSPECIFIED. |
| `license = "MIT"` | Permissive MIT | Simple, widely used for application code; requires notice retention. |
| `license = "Apache-2.0"` | Permissive Apache-2.0 | Adds patent grant and attribution requirements; common for Rust crates. |
| `license = "MIT OR Apache-2.0"` | Dual permissive | Lets users pick either; standard for many Rust libraries. |
| `license = "GPL-2.0"` or `"GPL-3.0"` | Copyleft | Strong copyleft; incompatible with permissive-only distribution unless the whole product is GPL. |
| `license = "UNIQUE-ID"` | Custom/proprietary | Requires a non-standard SPDX identifier; not recommended for open distribution. |

## Relationship to the GPL-covered C172 assets

The C172 model assets under `assets/c172/` are GPL-2.0 (see
`THIRD_PARTY_NOTICES.md`). The Rust crate license is a **separate** decision about
the `src-tauri/` wrapper code. Choosing a license for the crate does not change
the license of the bundled GPL assets, and bundling them in one distributed product
means the covered parts must still comply with GPL-2.0 terms regardless of the
crate's own license field.

## Owner Decision: Proprietary Direction (applied policy, field unchanged)

Per `docs/LICENSING.md`, the project owner has decided that AeroHare's original
code is **proprietary, closed-source, and commercially distributable**, with no
open-source license granted. Accordingly:

- The `license` field is **intentionally left empty** (`license = ""`), which
  tooling reports as UNSPECIFIED. This is consistent with the proprietary
  direction: no open-source grant is declared, and the crate is not published
  to a public registry.
- The field must **not** be auto-populated with an open-source license (MIT,
  Apache-2.0, GPL, etc.) without explicit owner approval. Populating it would
  imply a license grant inconsistent with the proprietary policy.
- The recommendation above about open distribution is superseded by this
  decision; it is retained only as background context.

## Recommendation (not applied)

If the project intends to distribute openly, a permissive dual license such as
`license = "MIT OR Apache-2.0"` is a common Rust convention. If the project wants
to keep the crate's terms aligned with the GPL-covered assets, a copyleft license
would be considered — but that is a legal/ownership decision for the project owner
and is intentionally **not** made here.