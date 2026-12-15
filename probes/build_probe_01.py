# SPDX-License-Identifier: GPL-3.0-only
"""Build a subpack-only GLES diagnostic resource pack for NetEase Android."""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import sys
import zipfile
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from profiles.extract_profile import read_json, verify_baseline


def json_bytes(value):
    # Retain parent-before-child order in material tables.
    return (json.dumps(value, indent=2) + "\n").encode()


CHANNELS = ("selection_only", "fishing_only", "sky_brightness", "chunk_fade", "overview")
MANIFEST = {
    "format_version": 2,
    "header": {
        "name": "StudioProbe-01",
        "description": "NetEase 3.10.5.301327 | Select a diagnostic subpack",
        "uuid": "07430846-f21a-4ad7-9e80-1dcd96661722",
        "version": [1, 0, 0],
        "min_engine_version": [1, 18, 0],
    },
    "modules": [{
        "type": "resources",
        "uuid": "26ae2042-caa2-49ba-b048-e0e4c7e32e9c",
        "version": [1, 0, 0],
    }],
    "subpacks": [{"folder_name": name, "name": name, "memory_tier": i}
                 for i, name in enumerate(CHANNELS, 1)],
}

# The client prepends the GLSL version. Declare only the Android bindings used
# here, avoiding unavailable includes and non-square matrices in ES 100.
HEADER = "// __multiversion__\n// SPDX-License-Identifier: GPL-3.0-only\n"
VERTEX = HEADER + """precision highp float;
#if __VERSION__ >= 300
#define ATTR in
#define PASS out
#else
#define ATTR attribute
#define PASS varying
#endif
"""
FRAGMENT = HEADER + """precision mediump float;
#if __VERSION__ >= 300
#define PASS in
#define SAMPLE texture
out vec4 probePixel;
#else
#define PASS varying
#define SAMPLE texture2D
#define probePixel gl_FragColor
#endif
"""
UV = """
#if __VERSION__ >= 300 && defined(MSAA_FRAMEBUFFER_ENABLED)
centroid PASS highp vec2 uv;
#else
PASS highp vec2 uv;
#endif
"""
POSITION = """
uniform mat4 WORLDVIEWPROJ;
ATTR mediump vec4 POSITION;
"""
BOX = POSITION + """
void main() {
    gl_Position = WORLDVIEWPROJ * POSITION;
    gl_Position.z -= 0.0001;
}
"""
MAGENTA = """
void main() { probePixel = vec4(1.0, 0.0, 1.0, 1.0); }
"""

OVERLAY = UV + """
ATTR vec4 POSITION;
ATTR vec2 TEXCOORD_0;
#ifdef STUDIO_OPAQUE
uniform mat4 WORLDVIEWPROJ;
#else
uniform mat4 WORLDVIEW, PROJ;
#endif
#ifdef USE_SKINNING
ATTR float BONEID_0;
#ifdef LARGE_VERTEX_SHADER_UNIFORMS
uniform mat4 BONES[8];
#else
uniform mat4 BONE;
#endif
#endif
void main() {
    vec4 p = POSITION;
#ifdef USE_SKINNING
#ifdef LARGE_VERTEX_SHADER_UNIFORMS
    p = BONES[int(BONEID_0)] * p;
#else
    p = BONE * p;
#endif
#endif
#ifdef STUDIO_OPAQUE
    gl_Position = WORLDVIEWPROJ * p;
    gl_Position.z -= 0.0001;
#else
    gl_Position = PROJ * (WORLDVIEW * p);
#endif
    uv = TEXCOORD_0;
}
"""
# Repeated screen-space swatches remain visible even for tiny atlas UV ranges.
SWATCH = {
    "selection_overlay": "1.0, 1.0, 1.0",
    "selection_overlay_opaque": "1.0, 0.1, 0.1",
    "selection_overlay_alpha": "0.1, 1.0, 0.1",
    "selection_overlay_double_sided": "0.15, 0.25, 1.0",
    "selection_overlay_block_entity": "0.1, 1.0, 1.0",
    "selection_overlay_level": "1.0, 1.0, 0.1",
    "selection_overlay_item": "1.0, 0.1, 1.0",
    "selection_overlay_opaque_for_skeleton": "1.0, 0.45, 0.1",
}


def overlay_fragment(name, isolated):
    source = UV
    opaque = name in ("selection_overlay_opaque", "selection_overlay_opaque_for_skeleton")
    if not opaque:
        source += "uniform sampler2D TEXTURE_0;\n"
    source += "void main() {\n"
    if not opaque:
        source += "    if (SAMPLE(TEXTURE_0, uv).a < 0.5) discard;\n"
    source += "    vec3 ink = vec3(fract(uv), 0.08);\n"
    if isolated:
        source += f"    if (mod(gl_FragCoord.y, 16.0) < 5.0) ink = vec3({SWATCH[name]});\n"
    return source + "    probePixel = vec4(ink, 1.0);\n}\n"


LINE = POSITION + """
PASS mediump vec3 localPoint;
void main() {
    localPoint = POSITION.xyz;
    gl_Position = WORLDVIEWPROJ * POSITION;
}
"""
CYAN = """
PASS mediump vec3 localPoint;
void main() {
    probePixel = vec4(0.0, 1.0, 1.0, 1.0);
}
"""
LINE_DETAIL = """
PASS mediump vec3 localPoint;
void main() {
    vec3 phase = fract(localPoint * 4.0);
    probePixel = vec4(phase.x * 0.65, 0.65 + phase.y * 0.35, 0.65 + phase.z * 0.35, 1.0);
}
"""

SKY = POSITION + """
ATTR vec4 COLOR;
PASS mediump float horizon;
void main() {
    horizon = COLOR.r;
    gl_Position = WORLDVIEWPROJ * POSITION;
}
"""
CUBE = UV + """
uniform mat4 WORLDVIEWPROJ;
ATTR vec4 POSITION;
ATTR vec2 TEXCOORD_0;
void main() {
    uv = TEXCOORD_0;
    gl_Position = WORLDVIEWPROJ * POSITION;
}
"""
BADGE = """
#if __VERSION__ >= 300
const vec3 dialect = vec3(0.2, 1.0, 0.0);
#else
const vec3 dialect = vec3(1.0, 0.4, 0.0);
#endif
"""
BAND = """
uniform float TIME;
uniform vec4 DARKEN;
vec3 readout(float x) {
    if (x < 32.0) return vec3(1.0);
    if (x < 64.0) return CURRENT_COLOR.rgb;
    if (x < 96.0) return FOG_COLOR.rgb;
    if (x < 128.0) return vec3(fract(TIME / 10.0));
    if (x < 160.0) return DARKEN.rgb;
    if (x < 192.0) return vec3(CURRENT_COLOR.a, FOG_COLOR.a, DARKEN.a);
    if (x < 224.0) return vec3(0.5);
    return vec3(0.0);
}
"""


def sky_fragment(cube, isolated):
    # Reserve the lower strip for skyplane. Leave it visible through cubemap.
    source = "uniform vec4 CURRENT_COLOR, FOG_COLOR;\n"
    source += UV + "uniform sampler2D TEXTURE_0;\n" if cube else "PASS mediump float horizon;\n"
    source += BAND if isolated else BADGE
    source += "void main() {\n"
    if cube:
        source += "    probePixel = vec4(SAMPLE(TEXTURE_0, uv).rgb, 0.72);\n"
    else:
        source += """    vec3 sky = mix(CURRENT_COLOR.rgb, FOG_COLOR.rgb, horizon);
    probePixel = vec4(mix(sky, vec3(0.05, 0.2, 1.0), 0.55), 1.0);
"""
    source += "    vec2 cell = mod(gl_FragCoord.xy, 256.0);\n"
    if isolated:
        if cube:
            source += """    if (cell.y < 24.0) probePixel.a = 0.0;
    else if (cell.y < 48.0) probePixel = vec4(readout(cell.x), 1.0);
"""
        else:
            source += "    if (cell.y < 24.0) probePixel = vec4(readout(cell.x), 1.0);\n"
    else:
        source += "    if (max(cell.x, cell.y) < 24.0) probePixel = vec4(dialect, 1.0);\n"
    return source + "}\n"


# Restrict the experiment to opaque terrain. Alpha-tested plants, fluids,
# seasonal layers and entity draws retain the engine's own shaders.
CHUNK_PASS = UV + """
PASS mediump vec2 lightUV;
PASS mediump vec4 tint;
PASS mediump float fade;
#ifdef FOG
PASS mediump float mist;
#endif
"""
CHUNK = CHUNK_PASS + """
ATTR vec4 POSITION;
ATTR vec4 COLOR;
ATTR vec2 TEXCOORD_0, TEXCOORD_1;
uniform mat4 WORLDVIEW, PROJ;
uniform vec4 CHUNK_ORIGIN_AND_SCALE;
uniform float RENDER_CHUNK_FOG_ALPHA, RENDER_DISTANCE;
uniform vec2 FOG_CONTROL;
void main() {
    vec3 p = POSITION.xyz * CHUNK_ORIGIN_AND_SCALE.w + CHUNK_ORIGIN_AND_SCALE.xyz;
    gl_Position = PROJ * (WORLDVIEW * vec4(p, 1.0));
    uv = TEXCOORD_0;
    lightUV = TEXCOORD_1;
    tint = COLOR;
    fade = clamp(RENDER_CHUNK_FOG_ALPHA, 0.0, 1.0);
#ifdef FOG
#ifdef FANCY
    float depth = length(p);
#else
    float depth = gl_Position.z;
#endif
    float d = depth / max(RENDER_DISTANCE, 0.001);
#ifdef ALLOW_FADE
    d += fade;
#endif
    mist = smoothstep(FOG_CONTROL.x, max(FOG_CONTROL.x + 0.001, FOG_CONTROL.y), d);
#endif
}
"""
FADE = CHUNK_PASS + """
uniform sampler2D TEXTURE_0, TEXTURE_1;
uniform vec4 FOG_COLOR;
void main() {
#ifdef BYPASS_PIXEL_SHADER
    probePixel = vec4(0.0);
#else
    vec3 base = SAMPLE(TEXTURE_0, uv).rgb * tint.rgb;
#ifndef ALWAYS_LIT
    base *= SAMPLE(TEXTURE_1, lightUV).rgb;
#endif
#ifdef FOG
    base = mix(base, FOG_COLOR.rgb, mist);
#endif
    vec3 signal = vec3(fade, 1.0 - fade, 0.0);
#ifdef ALLOW_FADE
    signal.b = 1.0;
#endif
    probePixel = vec4(mix(base, signal, 0.35), tint.a);
#endif
}
"""

# Each 128px face has a white up-arrow, a black left fiducial and a 3x5 digit.
DIGITS = ("111101101101111", "010110010010111", "111001111100111",
          "111001111001111", "101101111001001", "111100111001111")
COLORS = ("dc3030", "20974b", "315ddb", "e6ae13", "af36c4", "0da9b7")


def png_chunk(kind, data):
    return (struct.pack(">I", len(data)) + kind + data +
            struct.pack(">I", zlib.crc32(kind + data)))


def cube_png(face):
    bg = bytes.fromhex(COLORS[face])
    pixels = bytearray()
    for y in range(128):
        pixels.append(0)
        for x in range(128):
            digit = 40 <= x < 88 and 36 <= y < 116 and (
                DIGITS[face][(y - 36) // 16 * 3 + (x - 40) // 16] == "1")
            arrow = (5 <= y <= 19 and abs(x - 64) <= y - 5) or (60 <= x <= 68 and 19 < y < 30)
            if arrow or digit:
                pixels.extend(b"\xff" * 3)
            elif x < 10 and 44 <= y < 84:
                pixels.extend(b"\x00" * 3)
            else:
                pixels.extend(bg)
    return (b"\x89PNG\r\n\x1a\n" +
            png_chunk(b"IHDR", struct.pack(">IIBBBBB", 128, 128, 8, 2, 0, 0, 0)) +
            png_chunk(b"IDAT", zlib.compress(pixels, 9)) + png_chunk(b"IEND", b""))


def subpack(root, channel):
    files = {}
    tables = {}
    isolated = channel != "overview"

    def material(table, key, props, vertex, fragment):
        # Keep the shader cache keys distinct between diagnostic settings.
        stem = "studio_" + channel + "_" + key.split(":")[0]
        node = dict(props)
        node.pop("vrGeometryShader", None)  # Android GLES has no VR geometry stage.
        for stage, header, body in (("vertex", VERTEX, vertex), ("fragment", FRAGMENT, fragment)):
            if body is not None:
                filename = f"{stem}.{stage}"
                node[stage + "Shader"] = "shaders/" + filename
                files["shaders/glsl/" + filename] = (header + body).encode()
        tables.setdefault(table, {})[key] = node

    vanilla = root / "resource_packs/vanilla/materials"
    netease = root / "resource_packs/vanilla_netease/materials"
    if channel in ("selection_only", "overview"):
        ui = read_json(vanilla / "ui3D.material")["materials"]
        material("ui3D", "selection_box", ui["selection_box"], BOX, MAGENTA)
        for key, node in ui.items():
            name = key.partition(":")[0]
            if not name.startswith("selection_overlay"):
                continue
            # Inline the shared parent only into the selection root. Never
            # publish a replacement for block_overlay or its crack children.
            if name == "selection_overlay":
                node = {**ui["block_overlay"], **node}
                key = name
            vertex = OVERLAY
            if name == "selection_overlay_opaque":
                vertex = "#define STUDIO_OPAQUE\n" + OVERLAY
            material("ui3D", key, node, vertex, overlay_fragment(name, isolated))

        # This separate NetEase family inherits the client's instanced vertex
        # stage, including its texture-backed bones. Only consume its UV.
        skeleton = "selection_overlay_opaque_for_skeleton"
        key = skeleton + ":entity_for_skeleton"
        node = read_json(netease / "entity.material")["materials"][key]
        material("entity", key, node, None, overlay_fragment(skeleton, isolated))

    if channel in ("fishing_only", "overview"):
        line = "entity_flat_color_line"
        node = read_json(vanilla / "entity.material")["materials"][line]
        material("entity", line, node, LINE, LINE_DETAIL if isolated else CYAN)

    if channel in ("sky_brightness", "overview"):
        sky = read_json(vanilla / "sky.material")
        material("sky", "skyplane", sky["skyplane"], SKY, sky_fragment(False, isolated))
        material("sky", "cubemap", sky["cubemap"], CUBE, sky_fragment(True, isolated))
        for face in range(6):
            files[f"textures/environment/overworld_cubemap/cubemap_{face}.png"] = cube_png(face)

    if channel == "chunk_fade":
        terrain = read_json(vanilla / "terrain.material")["materials"]
        base = read_json(netease / "terrain.material")["materials"]["terrain_base"]
        # NetEase adds FOG and leaves depthFunc implicit. Carry over LessEqual.
        node = {**terrain["terrain_base"], **base, **terrain["terrain_opaque:terrain_base"]}
        node["variants"] = node["variants"] + node.pop("+variants")
        material("terrain", "terrain_opaque", node, CHUNK, FADE)

    for name, table in tables.items():
        if name != "sky":
            table = {"materials": {"version": "1.0.0", **table}}
        files[f"materials/{name}.material"] = json_bytes(table)

    # Only register files present in this subpack, retaining FANCY by tier.
    for index in ("common", "sad", "fancy"):
        entries = [e for e in read_json(vanilla / (index + ".json")) if e["path"] in files]
        if entries:
            files[f"materials/{index}.json"] = json_bytes(entries)
    if "entity" in tables:
        # NetEase also registers entity materials separately in the RNGL pass.
        files["materials/rngl.json"] = json_bytes([{"path": "materials/entity.material"}])
    return files


def build(root: Path, out: Path):
    if out.resolve().is_relative_to(root.resolve()):
        raise ValueError("Output must be outside the read-only baseline")
    verify_baseline(root)
    entries = {"manifest.json": json_bytes(MANIFEST)}
    for channel in CHANNELS:
        for path, data in subpack(root, channel).items():
            entries[f"subpacks/{channel}/{path}"] = data
    out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out, "w") as archive:
        for path, data in sorted(entries.items()):
            info = zipfile.ZipInfo(path, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = 0o100644 << 16
            archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    build(args.baseline, args.out)
    print(hashlib.sha256(args.out.read_bytes()).hexdigest(), args.out)
