# License Files

This directory contains the full license texts for all third-party components
distributed with AeroHare. See `THIRD_PARTY_NOTICES.md` in the project root for
the component-to-license mapping.

| File | Component | License |
|------|-----------|---------|
| `threejs-MIT.txt` | Three.js r160 (`vendor/three.module.js`, `vendor/jsm/*`) | MIT |
| `flightgear-c172-GPL-2.0.txt` | FlightGear C172 model package (`assets/c172/*`) | GNU GPL-2.0 |
| `tauri-MIT.txt` | Tauri build framework (`src-tauri/`) | MIT |

These files must be included in every distributed build (macOS DMG, Windows
installer, GitHub release) so recipients receive the licenses alongside the
software, as required by both licenses.