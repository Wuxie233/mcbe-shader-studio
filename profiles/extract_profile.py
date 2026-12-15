# SPDX-License-Identifier: GPL-3.0-only
"""Index the pinned Android extraction without redistributing its source files."""
import argparse
import hashlib
import json
from pathlib import Path
import re


MANIFEST_SHA256 = "bcb3cdfb1b4b98f4f230a083dd28c6ad761c0507249c7fdd40fc5b1160e6cf37"


def verify_baseline(root: Path) -> dict:
    """Pin the file list before trusting any path or digest in it."""
    data = (root / "_baseline_manifest.json").read_bytes()
    if hashlib.sha256(data).hexdigest() != MANIFEST_SHA256:
        raise ValueError("Unexpected _baseline_manifest.json SHA-256 for 3.10.5.301327")
    files = json.loads(data)
    for name, expected in files.items():
        data = (root / name).read_bytes()
        if (len(data) != expected["size"] or
                hashlib.sha256(data).hexdigest() != expected["sha256"]):
            raise ValueError(f"Baseline size or SHA-256 mismatch: {name}")
    return files


# Match quoted strings first so e.g. URLs, escaped quotes and include paths survive.
_TOKEN = re.compile(r'"(?:\\.|[^"\\])*"|//[^\r\n]*|/\*.*?\*/', re.DOTALL)


def strip_comments(source: str) -> str:
    return _TOKEN.sub(lambda m: m[0] if m[0].startswith('"') else " ", source)


def read_json(path: Path) -> dict | list:
    return json.loads(strip_comments(path.read_text(encoding="utf-8-sig")))


def material_index(path: Path) -> dict:
    """Keep inheritance local to each source layer, without assuming load order."""
    data = read_json(path)
    result = {}
    for key, node in data.get("materials", data).items():
        if key == "version":
            continue
        name, _, parent = key.partition(":")
        entry = {"parent": parent or node.get("parent")}
        result[name] = entry
        # Only the diagnostic families need an expanded interface summary.
        if name.startswith(("selection_", "cracks_overlay", "terrain_")) or name in (
            "block_overlay", "entity_flat_color_line", "skyplane", "cubemap"
        ):
            if "vertexFields" in node:
                entry["vertex_fields"] = [f["field"] for f in node["vertexFields"]]
            for field in ("vertexShader", "fragmentShader", "primitiveMode",
                          "defines", "+defines", "-defines"):
                if field in node:
                    entry[field] = node[field]
            for field in ("variants", "+variants"):
                if field in node:
                    entry[field] = [v for group in node[field] for v in group]
    return result


_DECLARATION = re.compile(
    r"\b(UNIFORM|uniform|attribute)\s+(?:(?:lowp|mediump|highp)\s+)?"
    r"(\w+)\s+(\w+)\s*(?:\[(\w+)\])?\s*;"
)


def shader_index(path: Path) -> dict:
    """Direct declarations across all branches, not active driver bindings."""
    raw = path.read_text(encoding="utf-8-sig")
    source = strip_comments(raw)
    macros = set(re.findall(r"^\s*#\s*(?:define|undef)\s+(\w+)", source, re.M))
    for condition in re.findall(r"^\s*#\s*(?:if|ifdef|ifndef|elif)\b(.*)", source, re.M):
        macros.update(re.findall(r"\b[A-Za-z_]\w*", condition))
    result = {
        "multiversion": raw.lstrip().startswith("// __multiversion__"),
        "includes": re.findall(r'^\s*#\s*include\s*"([^"]+)"', source, re.M),
        "macros": sorted(macros - {"defined"}),
        "uniforms": {},
        "attributes": {},
    }
    for storage, kind, name, size in _DECLARATION.findall(source):
        if storage == "attribute":
            # BONEID_0 has both uint and float branches.
            types = result["attributes"].setdefault(name, [])
            if kind not in types:
                types.append(kind)
        else:
            result["uniforms"][name] = kind
            if size:
                result.setdefault("array_sizes", {}).setdefault(name, []).append(size)
    return result


def player_anchors(path: Path) -> dict:
    data = read_json(path)
    desc = data["minecraft:client_entity"]["description"]
    scripts = desc["scripts"]
    return {
        "format_version": data["format_version"],
        "identifier": desc["identifier"],
        "animation_count": len(desc["animations"]),
        "animate": scripts["animate"],
        "initialize_count": len(scripts.get("initialize", [])),
        "pre_animation_count": len(scripts.get("pre_animation", [])),
        "particle_effects_present": "particle_effects" in desc,
        "particle_effect_count": len(desc.get("particle_effects", {})),
        "render_controller_count": len(desc["render_controllers"]),
        "enable_attachables": desc.get("enable_attachables"),
    }


def extract_profile(root: Path) -> dict:
    files = verify_baseline(root)
    return {
        "id": "netease-3.10-gl",
        "client_version": "3.10.5.301327",
        "manifest_sha256": MANIFEST_SHA256,
        "files": files,
        "materials": {name: material_index(root / name) for name in files
                      if name.endswith(".material")},
        "shaders": {name: shader_index(root / name) for name in files
                    if "shaders/glsl/" in name},
        "player_entities": {name.split("/")[1]: player_anchors(root / name)
                            for name in files if name.endswith("/entity/player.entity.json")},
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.out.resolve().is_relative_to(args.baseline.resolve()):
        parser.error("--out must be outside the read-only baseline")
    profile = extract_profile(args.baseline)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes((json.dumps(profile, indent=2, sort_keys=True) + "\n").encode())
    print(f"Verified {len(profile['files'])} files, wrote {args.out}")


if __name__ == "__main__":
    main()
