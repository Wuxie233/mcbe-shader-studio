# SPDX-License-Identifier: GPL-3.0-only
"""Offline contracts for the pinned extraction and generated Android pack."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import struct
import subprocess
import tempfile
import unittest
import uuid
import zipfile
import zlib

import build_probe_01 as probe
from profiles.extract_profile import extract_profile, read_json, strip_comments

ROOT = Path(__file__).resolve().parents[1]
BASE = Path(os.environ.get("MCBE_BASELINE", "/wuxie/data/mc-assets/netease-1.21.50/raw"))
VANILLA = BASE / "resource_packs/vanilla/materials"
NETEASE = BASE / "resource_packs/vanilla_netease/materials"
PROFILE = ROOT / "profiles/netease-3.10-gl/profile.json"
CHANNELS = {"overview", "selection_only", "fishing_only", "sky_brightness", "chunk_fade"}
SKY = {"skyplane", "cubemap"}
FISH = {"entity_flat_color_line"}
SKELETON = "selection_overlay_opaque_for_skeleton"


def nodes(files):
    for path, data in files.items():
        if path.endswith(".material"):
            table = json.loads(data)
            for key, props in table.get("materials", table).items():
                if key != "version":
                    yield key, props


def shader(files, path):
    return files[path.replace("shaders/", "shaders/glsl/", 1)].decode()


class ProbeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temp.cleanup)
        cls.tmp = Path(temp.name)
        cls.path = cls.tmp / "first.mcpack"
        probe.build(BASE, cls.path)
        cls.profile = json.loads(PROFILE.read_bytes())
        with zipfile.ZipFile(cls.path) as archive:
            cls.manifest = json.loads(archive.read("manifest.json"))
            cls.packs = {ch: {} for ch in CHANNELS}
            for path in archive.namelist():
                if path != "manifest.json":
                    prefix, channel, name = path.split("/", 2)
                    if prefix != "subpacks":
                        raise AssertionError(path)
                    cls.packs[channel][name] = archive.read(path)

    def test_profile(self):
        p = self.profile
        self.assertEqual(p, extract_profile(BASE))
        self.assertEqual(p["id"], "netease-3.10-gl")
        self.assertEqual(p["client_version"], "3.10.5.301327")
        self.assertEqual(len(p["files"]), 449)
        self.assertEqual(len(p["materials"]), 28)
        self.assertEqual(len(p["shaders"]), 222)
        ui = p["materials"]["resource_packs/vanilla/materials/ui3D.material"]
        self.assertEqual(ui["selection_overlay_alpha"]["parent"], "selection_overlay_level")
        self.assertEqual(ui["selection_box"]["vertex_fields"], ["Position"])
        shaders = p["shaders"]
        headers = {Path(path).name for path in shaders}
        for entry in shaders.values():
            for include in entry["includes"]:
                self.assertIn(include.removeprefix("shaders/"), headers)
        self.assertIn("ALLOW_FADE", shaders["shaders/glsl/renderchunk.vertex"]["macros"])
        header = shaders["shaders/glsl/uniformRenderChunkConstants.h"]
        self.assertEqual(header["uniforms"]["RENDER_CHUNK_FOG_ALPHA"], "float")
        player = p["player_entities"]["vanilla_netease"]
        self.assertEqual(player["identifier"], "minecraft:player")
        self.assertEqual(player["animation_count"], 526)
        self.assertEqual(player["animate"], ["root"])

    def test_reject_drift_before_output(self):
        damaged = self.tmp / "damaged"
        damaged.mkdir()
        manifest = damaged / "_baseline_manifest.json"
        manifest.write_bytes(b"{}")
        with self.assertRaisesRegex(ValueError, "manifest"):
            extract_profile(damaged)
        manifest.write_bytes((BASE / manifest.name).read_bytes())
        first = damaged / next(iter(json.loads(manifest.read_bytes())))
        first.parent.mkdir(parents=True)
        first.write_bytes(b"corrupt")
        output = self.tmp / "rejected.mcpack"
        with self.assertRaisesRegex(ValueError, "mismatch"):
            probe.build(damaged, output)
        self.assertFalse(output.exists())

    def test_comment_parser(self):
        source = r'''{"url":"https://a/\"/*keep*/", // i
                     /* x
                     */ "count": 1}'''
        self.assertEqual(json.loads(strip_comments(source)), {"url": 'https://a/"/*keep*/', "count": 1})

    def test_deterministic_archive(self):
        second = self.tmp / "second.mcpack"
        probe.build(BASE, second)
        self.assertEqual(self.path.read_bytes(), second.read_bytes())
        with zipfile.ZipFile(second) as archive:
            self.assertIsNone(archive.testzip())
            names = archive.namelist()
            self.assertEqual(names, sorted(names))
            self.assertEqual(len(names), len({n.casefold() for n in names}))
            for info in archive.infolist():
                self.assertEqual(info.date_time, (1980, 1, 1, 0, 0, 0))
                path = PurePosixPath(info.filename)
                self.assertFalse(path.is_absolute())
                self.assertNotIn("..", path.parts)
                self.assertNotIn("\\", info.filename)
                self.assertEqual(str(path), info.filename)

    def test_manifest(self):
        m = self.manifest
        self.assertEqual(m["format_version"], 2)
        header = m["header"]
        module, = m["modules"]
        self.assertEqual(module["type"], "resources")
        self.assertNotEqual(uuid.UUID(module["uuid"]), uuid.UUID(header["uuid"]))
        for version in (header["version"], header["min_engine_version"], module["version"]):
            self.assertEqual(len(version), 3)
            self.assertTrue(all(type(i) is int and i >= 0 for i in version))
        self.assertEqual(len(m["subpacks"]), 5)
        self.assertEqual({s["folder_name"] for s in m["subpacks"]}, CHANNELS)
        self.assertEqual({s["memory_tier"] for s in m["subpacks"]}, set(range(1, 6)))
        self.assertEqual({s["name"] for s in m["subpacks"]}, CHANNELS)

    def test_isolation_and_material_contracts(self):
        ui = read_json(VANILLA / "ui3D.material")["materials"]
        selection = {k.partition(":")[0] for k in ui if k.startswith("selection_")} | {SKELETON}
        targets = {"selection_only": selection, "fishing_only": FISH, "sky_brightness": SKY,
                   "overview": selection | FISH | SKY, "chunk_fade": {"terrain_opaque"}}
        original = dict(ui)
        original.update(read_json(VANILLA / "sky.material"))
        original.update(read_json(VANILLA / "entity.material")["materials"])
        original.update(read_json(NETEASE / "entity.material")["materials"])
        original["selection_overlay"] = {**ui["block_overlay"], **ui["selection_overlay:block_overlay"]}
        terrain = read_json(VANILLA / "terrain.material")["materials"]
        original["terrain_opaque"] = {**terrain["terrain_base"],
                                      **read_json(NETEASE / "terrain.material")["materials"]["terrain_base"],
                                      **terrain["terrain_opaque:terrain_base"]}
        opaque = original["terrain_opaque"]
        opaque["variants"].extend(opaque.pop("+variants"))

        def state(node):
            return {k: v for k, v in node.items() if not k.endswith("Shader")}

        for channel, files in self.packs.items():
            names = [k.partition(":")[0] for k, _ in nodes(files)]
            self.assertCountEqual(names, targets[channel])
            for key, node in nodes(files):
                self.assertEqual(state(node), state(original[key]), key)
                self.assertNotIn("vrGeometryShader", node)
                self.assertIn("fragmentShader", node)
                if not key.startswith(SKELETON):
                    self.assertIn("vertexShader", node)
                else:
                    self.assertTrue(key.endswith(":entity_for_skeleton"))
                    self.assertNotIn("vertexShader", node)
            self.assertFalse(any("cracks_overlay" in p or "destroy_stage" in p for p in files))

    def test_closed_references_and_glsl_sanity(self):
        for channel, files in self.packs.items():
            referenced = set()
            for tier in ("common", "sad", "fancy", "rngl"):
                directory = NETEASE if tier == "rngl" else VANILLA
                expected = [x for x in read_json(directory / f"{tier}.json") if x["path"] in files]
                entries = json.loads(files.get(f"materials/{tier}.json", b"[]"))
                self.assertEqual(entries, expected)
                for entry in entries:
                    referenced.add(entry["path"])
                    self.assertEqual(entry.get("+defines", []), ["FANCY"] if tier == "fancy" else [])
            self.assertEqual(referenced, {p for p in files if p.endswith(".material")})
            stages = set()
            for key, node in nodes(files):
                varyings = {}
                for field, ref in node.items():
                    if field.endswith("Shader"):
                        stages.add(ref.replace("shaders/", "shaders/glsl/", 1))
                        code = shader(files, ref)
                        self.assertTrue(code.startswith("// __multiversion__\n"))
                        self.assertNotIn("#include", code)
                        self.assertNotIn("#version", code)
                        self.assertEqual(code.count("void main()"), 1)
                        self.assertEqual(code.count("{"), code.count("}"))
                        self.assertEqual(code.count("("), code.count(")"))
                        self.assertEqual(code.count("#if"), code.count("#endif"))
                        self.assertIn("gl_Position" if field == "vertexShader" else "probePixel =", code)
                        varyings[field] = set(re.findall(
                            r"\bPASS\s+((?:highp|mediump|lowp)\s+\w+\s+\w+);", code))
                if "vertexShader" in varyings:
                    self.assertLessEqual(varyings["fragmentShader"], varyings["vertexShader"], key)
                else:
                    self.assertEqual(varyings["fragmentShader"], {"highp vec2 uv"})
            self.assertEqual(stages, {p for p in files if p.startswith("shaders/")}, channel)

    def test_markers(self):
        def programs(channel):
            files = self.packs[channel]
            return {key.split(":")[0]: shader(files, node["fragmentShader"])
                    for key, node in nodes(files)}

        overview = programs("overview")
        self.assertIn("1.0, 0.0, 1.0", overview["selection_box"])
        self.assertIn("0.0, 1.0, 1.0", overview["entity_flat_color_line"])
        self.assertIn("dialect", overview["skyplane"])
        self.assertIn("localPoint *", programs("fishing_only")["entity_flat_color_line"])
        isolated = programs("selection_only")
        for name, color in probe.SWATCH.items():
            self.assertIn("fract(uv)", overview[name])
            self.assertIn("ink = vec3(" + color + ")", isolated[name])
        self.assertEqual(len(set(isolated.values())), len(isolated))
        for code in programs("sky_brightness").values():
            for token in ("readout", "TIME", "CURRENT_COLOR", "FOG_COLOR", "DARKEN"):
                self.assertIn(token, code)
        chunk = self.packs["chunk_fade"]
        _, node = next(nodes(chunk))
        self.assertIn("clamp(RENDER_CHUNK_FOG_ALPHA", shader(chunk, node["vertexShader"]))
        self.assertIn("mix(base, signal", shader(chunk, node["fragmentShader"]))

    def test_cube_faces(self):
        faces = [f"textures/environment/overworld_cubemap/cubemap_{i}.png" for i in range(6)]
        for channel, files in self.packs.items():
            actual = {p for p in files if p.startswith("textures/")}
            self.assertEqual(actual, set(faces) if channel in ("overview", "sky_brightness") else set())
        for i, path in enumerate(faces):
            data = self.packs["overview"][path]
            self.assertEqual(data, self.packs["sky_brightness"][path])
            self.assertEqual(data[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(struct.unpack(">IIBB", data[16:26]), (128, 128, 8, 2))
            pos = 8
            for kind in (b"IHDR", b"IDAT", b"IEND"):
                size = int.from_bytes(data[pos:pos+4], "big")
                block = data[pos+4:pos+8+size]
                self.assertEqual(block[:4], kind)
                pos += size + 12
                self.assertEqual(zlib.crc32(block), int.from_bytes(data[pos-4:pos], "big"))
                if kind == b"IDAT":
                    pixels = zlib.decompress(block[4:])
            self.assertEqual(pos, len(data))
            self.assertEqual(len(pixels), 128 * 385)
            self.assertEqual(pixels[1:4].hex(), probe.COLORS[i])
            grid = (y * 385 + 1 + x * 3 for y in range(44, 116, 16) for x in range(48, 88, 16))
            self.assertEqual("".join("1" if pixels[n] == 255 else "0" for n in grid), probe.DIGITS[i])

    def test_no_baseline_blobs(self):
        digests = {f["sha256"] for f in self.profile["files"].values()}
        digests.add(self.profile["manifest_sha256"])
        for files in self.packs.values():
            for name, data in files.items():
                self.assertNotIn(hashlib.sha256(data).hexdigest(), digests, name)
        if (ROOT / ".git").exists():
            paths = subprocess.check_output(
                ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
                cwd=ROOT, timeout=10).decode().split("\0")
            for path in filter(None, paths):
                self.assertFalse(path.endswith((".mcpack", ".material.bin", ".apk")), path)
                self.assertNotIn(hashlib.sha256((ROOT / path).read_bytes()).hexdigest(), digests, path)

    def test_glslang_if_available(self):
        validator = shutil.which("glslangValidator") or shutil.which("glslang")
        if not validator:
            self.skipTest("Install glslangValidator for ES 100/300 compile and link")
        seen = set()
        for files in self.packs.values():
            for key, node in nodes(files):
                # Stand in for the inherited skeleton UV interface only.
                vertex = (shader(files, node["vertexShader"]) if "vertexShader" in node
                          else probe.VERTEX + probe.CUBE)
                fragment = shader(files, node["fragmentShader"])
                variants = [""]
                if "USE_SKINNING" in vertex:
                    variants += ["USE_SKINNING", "USE_SKINNING LARGE_VERTEX_SHADER_UNIFORMS"]
                if "RENDER_CHUNK_FOG_ALPHA" in vertex:
                    variants += ["FOG", "FOG FANCY ALLOW_FADE", "FOG ALWAYS_LIT", "FOG BYPASS_PIXEL_SHADER"]
                for version in ("100", "300 es"):
                    for macros in variants:
                        prefix = "#version " + version + "\n"
                        if version == "300 es":
                            prefix += "#define MSAA_FRAMEBUFFER_ENABLED\n"
                        prefix += "".join(f"#define {m}\n" for m in macros.split())
                        case = (vertex, fragment, prefix)
                        if case in seen:
                            continue
                        seen.add(case)
                        for ext, body in (("vert", vertex), ("frag", fragment)):
                            (self.tmp / ("p." + ext)).write_text(prefix + body)
                        result = subprocess.run([validator, "-l", "p.vert", "p.frag"], cwd=self.tmp,
                                                capture_output=True, text=True, timeout=10)
                        self.assertEqual(result.returncode, 0, f"{key} {prefix} {result.stdout}{result.stderr}")
