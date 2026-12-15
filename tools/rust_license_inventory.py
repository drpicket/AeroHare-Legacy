#!/usr/bin/env python3
"""
Reproducible Rust dependency license inventory for src-tauri.

Reads Cargo.lock (read-only), builds the dependency graph, resolves each
package's license from cached crate sources when available, falling back to
the crates.io API. Writes JSON + Markdown reports into docs/.

No files outside the workspace are modified; no crates are downloaded.
Usage: python3 tools/rust_license_inventory.py
"""

import json
import os
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOCK_PATH = ROOT / "src-tauri" / "Cargo.lock"
CARGO_TOML = ROOT / "src-tauri" / "Cargo.toml"
CACHE_DIR = Path(os.path.expanduser("~/.cargo/registry/src"))
OUT_JSON = ROOT / "docs" / "rust-dependency-license-inventory.json"
OUT_MD = ROOT / "docs" / "rust-dependency-license-summary.md"

USER_AGENT = "AeroHare-license-inventory/1.0 (license audit; contact: jingegabriel)"


def parse_cargo_lock(path: Path):
    """Parse Cargo.lock v4 into a list of package dicts."""
    packages = []
    current = None
    in_deps = False
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if line.strip() == "[[package]]":
                if current is not None:
                    packages.append(current)
                current = {"dependencies": []}
                in_deps = False
            elif current is None:
                continue  # header lines before first package block
            elif line.startswith("name = "):
                current["name"] = strip_quotes(line.split("=", 1)[1].strip())
            elif line.startswith("version = "):
                current["version"] = strip_quotes(line.split("=", 1)[1].strip())
            elif line.startswith("dependencies = ["):
                in_deps = True
            elif line.startswith("]") and in_deps:
                in_deps = False
            elif in_deps:
                dep = strip_quotes(line.strip().rstrip(","))
                if dep:
                    current["dependencies"].append(dep)
            elif line.startswith("source = "):
                current["source"] = strip_quotes(line.split("=", 1)[1].strip())
            elif line.startswith("checksum = "):
                current["checksum"] = strip_quotes(line.split("=", 1)[1].strip())
    if current is not None:
        packages.append(current)
    return packages


def strip_quotes(s: str) -> str:
    s = s.strip()
    if len(s) >= 2 and s[0] == '"' and s[-1] == '"':
        return s[1:-1]
    return s


def parse_dep(dep_str: str):
    """Return (name, version_constraint_or_None) from a Cargo.lock dep entry."""
    parts = dep_str.split()
    name = parts[0]
    version = None
    if len(parts) >= 2 and re.match(r"^\d", parts[1]):
        version = parts[1]
    return name, version


def find_cached_cargo_toml(name: str, version: str):
    """Locate cached crate source Cargo.toml if present."""
    # Registry dirs look like index.crates.io-<hash>
    for reg in CACHE_DIR.glob("index.crates.io-*"):
        candidate = reg / f"{name}-{version}" / "Cargo.toml"
        if candidate.exists():
            return candidate
    return None


def parse_license_from_cargo_toml(path: Path):
    """Extract license identifier or license-file path from a Cargo.toml."""
    text = path.read_text(encoding="utf-8", errors="replace")
    m = re.search(r'^\s*license\s*=\s*"([^"]*)"', text, re.MULTILINE)
    if m:
        return {"license": m.group(1), "source": "cached Cargo.toml"}
    m = re.search(r'^\s*license-file\s*=\s*"([^"]*)"', text, re.MULTILINE)
    if m:
        lf = m.group(1)
        # Try to read the license file content's first line as identifier hint
        full = path.parent / lf
        note = {"license": f"license-file:{lf}", "source": "cached Cargo.toml"}
        if full.exists():
            try:
                content = full.read_text(encoding="utf-8", errors="replace")
                # SPDX identifiers often appear in the file header
                first = content.strip().splitlines()[0] if content.strip() else ""
                note["license_file_first_line"] = first
            except Exception:
                pass
        return note
    return {"license": None, "source": "cached Cargo.toml (no license field)"}


def fetch_license_from_crates_io(name: str, version: str):
    """Query crates.io crate endpoint and return the license for the matching version.

    The per-version endpoint does not reliably expose `license`; the crate-level
    endpoint lists every published version with its license field.
    """
    url = f"https://crates.io/api/v1/crates/{name}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    try:
        time.sleep(0.2)  # polite rate limiting
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            for v in data.get("versions", []):
                if v.get("num") == version:
                    return v.get("license")  # may be None
            return None  # version not published (yanked/renamed)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise
    except Exception as e:
        return f"ERROR:{e}"


def resolve_license(pkg, workspace_license):
    """Resolve license for a package dict."""
    name = pkg["name"]
    version = pkg["version"]

    # Workspace member
    if name == "AeroHare":
        return {
            "license": workspace_license if workspace_license else None,
            "source": "src-tauri/Cargo.toml (workspace member)",
            "note": "license field is empty/unspecified in Cargo.toml"
        }

    # Cached source
    cached = find_cached_cargo_toml(name, version)
    if cached:
        result = parse_license_from_cargo_toml(cached)
        lic = result.get("license")
        # If only a license-file is declared (no inline identifier), ask crates.io
        if lic and lic.startswith("license-file:"):
            api_lic = fetch_license_from_crates_io(name, version)
            if isinstance(api_lic, str) and not api_lic.startswith("ERROR:"):
                result["license"] = api_lic
                result["source"] = f"cached source + crates.io API ({cached})"
                return result
        result["source"] = f"cached source: {cached}"
        return result

    # crates.io API fallback
    lic = fetch_license_from_crates_io(name, version)
    if isinstance(lic, str) and lic.startswith("ERROR:"):
        return {"license": None, "source": f"crates.io API error: {lic}"}
    return {
        "license": lic,
        "source": "crates.io API" if lic else "crates.io API (no license field)"
    }


def build_graph(packages):
    """Build adjacency: package -> list of dependency names."""
    by_name = {}
    for p in packages:
        by_name.setdefault(p["name"], []).append(p)

    graph = []
    for p in packages:
        deps = []
        for dep_str in p["dependencies"]:
            dep_name, dep_ver = parse_dep(dep_str)
            candidates = by_name.get(dep_name, [])
            if dep_ver:
                matched = [c for c in candidates if c["version"] == dep_ver]
                if matched:
                    deps.append(matched[0]["name"] + " " + matched[0]["version"])
                else:
                    deps.append(dep_name + " " + dep_ver)
            else:
                # pick first version for this name (Cargo.lock v4 usually single)
                if candidates:
                    deps.append(candidates[0]["name"] + " " + candidates[0]["version"])
                else:
                    deps.append(dep_name)
        graph.append({"name": p["name"], "version": p["version"], "deps": deps})
    return graph


def main():
    if not LOCK_PATH.exists():
        print(f"ERROR: Cargo.lock not found at {LOCK_PATH}", file=sys.stderr)
        sys.exit(1)

    packages = parse_cargo_lock(LOCK_PATH)
    print(f"Parsed {len(packages)} packages from Cargo.lock")

    # Workspace license field
    workspace_license = ""
    if CARGO_TOML.exists():
        text = CARGO_TOML.read_text(encoding="utf-8")
        m = re.search(r'^\s*license\s*=\s*"([^"]*)"', text, re.MULTILINE)
        if m:
            workspace_license = m.group(1)

    inventory = []
    api_count = 0
    cache_count = 0

    for pkg in packages:
        res = resolve_license(pkg, workspace_license)
        entry = {
            "name": pkg["name"],
            "version": pkg["version"],
            "license": res.get("license"),
            "source": res.get("source"),
            "checksum": pkg.get("checksum"),
        }
        if "crates.io API" in res.get("source", ""):
            api_count += 1
        elif "cached source" in res.get("source", ""):
            cache_count += 1
        inventory.append(entry)

    graph = build_graph(packages)

    # Write JSON
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump({
            "generated": time.strftime("%Y-%m-%d %H:%M:%S"),
            "lock_file": str(LOCK_PATH),
            "package_count": len(packages),
            "cached_sources_resolved": cache_count,
            "crates_io_api_resolved": api_count,
            "workspace_license_field": workspace_license or "(empty/unspecified)",
            "packages": inventory,
            "dependency_graph": graph,
        }, f, indent=2)
    print(f"Wrote JSON inventory: {OUT_JSON}")

    # Markdown summary grouped by license
    lic_counts = {}
    for e in inventory:
        lic = e["license"] or "UNSPECIFIED"
        lic_counts[lic] = lic_counts.get(lic, 0) + 1

    lines = [
        "# Rust Dependency License Inventory (src-tauri)",
        f"Generated: {time.strftime('%Y-%m-%d %H:%M:%S')}",
        f"Packages in Cargo.lock: {len(packages)}",
        f"Resolved from cached sources: {cache_count}",
        f"Resolved via crates.io API: {api_count}",
        "",
        "## License distribution",
        "",
    ]
    for lic, count in sorted(lic_counts.items(), key=lambda x: -x[1]):
        lines.append(f"- {lic}: {count} packages")

    lines.append("")
    lines.append("## Full inventory")
    lines.append("")
    lines.append("| Package | Version | License | Source |")
    lines.append("|---------|---------|---------|--------|")
    for e in inventory:
        lic = e["license"] or "UNSPECIFIED"
        lines.append(f"| {e['name']} | {e['version']} | {lic} | {e['source']} |")

    OUT_MD.write_text("\n".join(lines), encoding="utf-8")
    print(f"Wrote Markdown summary: {OUT_MD}")


if __name__ == "__main__":
    main()