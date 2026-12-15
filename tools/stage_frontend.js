#!/usr/bin/env node
// stage_frontend.js — Build a clean frontend staging directory for Tauri.
//
// Copies only the files the browser app needs into dist/:
//   index.html, src/, vendor/, assets/
// Everything else (src-tauri, node_modules, tests, debug scripts, output,
// tools, docs, .diag) is excluded. Run via `node tools/stage_frontend.js`,
// which Tauri invokes through build.beforeBuildCommand.

import { mkdirSync, rmSync, cpSync, existsSync } from "node:fs";
import { join } from "node:path";

// macOS metadata files are never needed by the app.
import { readdirSync, statSync } from "node:fs";
function stripDotStores(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (e === ".DS_Store") rmSync(p, { force: true });
    else if (statSync(p).isDirectory()) stripDotStores(p);
  }
}

const ROOT = join(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");

// Frontend entries to stage (paths relative to repo root).
// LICENSES/ and THIRD_PARTY_NOTICES.md are distributed alongside the app so
// recipients receive the third-party license texts (MIT, GPL-2.0).
const INCLUDE = ["index.html", "src", "vendor", "assets", "LICENSES", "THIRD_PARTY_NOTICES.md"];

function stage() {
  // Rebuild dist from scratch so stale files never linger.
  rmSync(DIST, { force: true, recursive: true });
  mkdirSync(DIST, { recursive: true });

  for (const entry of INCLUDE) {
    const srcPath = join(ROOT, entry);
    if (!existsSync(srcPath)) {
      throw new Error(`Missing frontend entry: ${entry}`);
    }
    cpSync(srcPath, join(DIST, entry), { recursive: true });
  }

  // Verify the staged tree matches what the app loads at runtime.
  const required = [
    "index.html",
    "src/main.js",
    "vendor/three.module.js",
    "vendor/jsm/loaders/GLTFLoader.js",
    "vendor/jsm/utils/BufferGeometryUtils.js",
    "assets/c172/c172-common.gltf",
    "assets/c172/c172-common.bin",
    "LICENSES/threejs-MIT.txt",
    "LICENSES/flightgear-c172-GPL-2.0.txt",
    "LICENSES/tauri-MIT.txt",
    "THIRD_PARTY_NOTICES.md",
  ];
  for (const rel of required) {
    if (!existsSync(join(DIST, rel))) {
      throw new Error(`Staging incomplete: missing ${rel}`);
    }
  }

  // Confirm no forbidden directories leaked into dist.
  const forbidden = ["src-tauri", "node_modules", "tools", "output", "docs", ".diag"];
  for (const bad of forbidden) {
    if (existsSync(join(DIST, bad))) {
      throw new Error(`Staging contains forbidden directory: ${bad}`);
    }
  }

  stripDotStores(DIST);

  console.log(`Staged frontend -> dist/ (${INCLUDE.join(", ")})`);
}

stage();