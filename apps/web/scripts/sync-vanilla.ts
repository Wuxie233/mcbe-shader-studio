import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { syncAssets } from "mcbe-core/assets";

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(here, "..");

const res = syncAssets({
  manifestPath: resolve(webRoot, "vanilla-assets.manifest.json"),
  outDir: resolve(webRoot, "public/vanilla"),
  optional: true,
});

if (res.skipped) {
  console.log(
    `[mcbe-shader-studio] Vanilla asset store not found (${res.assetsDir}); using procedural fallback textures.`,
  );
} else {
  console.log(
    `[mcbe-shader-studio] Synced ${res.synced} vanilla 1.21.50 textures into public/vanilla/`,
  );
}
