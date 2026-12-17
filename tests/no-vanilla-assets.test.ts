import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("public repo copyright hygiene", () => {
  it("tracks zero vanilla Mojang PNGs or APK files in git", () => {
    const tracked = execFileSync("git", ["-C", repoRoot, "ls-files"], { encoding: "utf8" })
      .split(/\r?\n/)
      .filter(Boolean);
    const leaked = tracked.filter(
      (f) => f.startsWith("apps/web/public/vanilla/") || f.toLowerCase().endsWith(".apk"),
    );
    expect(leaked).toEqual([]);
  });
});
