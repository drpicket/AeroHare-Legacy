#!/usr/bin/env python3
"""Add MIT attribution headers to vendored Three.js JSM files that lack them upstream."""
from pathlib import Path

HEADER = "/**\n * @license\n * Copyright 2010-2023 Three.js Authors\n * SPDX-License-Identifier: MIT\n */\n"

files = [
    Path("vendor/jsm/loaders/GLTFLoader.js"),
    Path("vendor/jsm/utils/BufferGeometryUtils.js"),
]

for f in files:
    content = f.read_text(encoding="utf-8")
    if "SPDX-License-Identifier" in content:
        print(f"{f}: already has SPDX header, skipping")
        continue
    f.write_text(HEADER + content, encoding="utf-8")
    print(f"{f}: added header ({len(content)} -> {len(HEADER) + len(content)} bytes)")