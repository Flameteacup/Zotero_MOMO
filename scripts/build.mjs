import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const addonDir = path.join(rootDir, "addon");
const buildDir = path.join(rootDir, "build");
const distDir = path.join(rootDir, "dist");
const xpiPath = path.join(distDir, "zotero-momo-translate.xpi");

function resetDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
}

function copyStaticFiles(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyStaticFiles(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

async function build() {
  const manifest = JSON.parse(fs.readFileSync(path.join(addonDir, "manifest.json"), "utf8"));
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, "package.json"), "utf8"));
  const lock = JSON.parse(fs.readFileSync(path.join(rootDir, "package-lock.json"), "utf8"));
  if ([manifest.version, lock.version, lock.packages[""].version].some(v => v !== pkg.version)) {
    throw new Error("Version mismatch in package.json, package-lock.json or addon/manifest.json");
  }
  for (const key of ["id", "update_url", "strict_max_version"]) {
    if (!manifest.applications?.zotero?.[key]) {
      throw new Error(`Missing required Zotero manifest field: applications.zotero.${key}`);
    }
  }

  console.log("[build] Cleaning build/ and dist/ ...");
  resetDir(buildDir);
  fs.mkdirSync(distDir, { recursive: true });
  if (fs.existsSync(xpiPath)) {
    fs.rmSync(xpiPath, { force: true });
  }

  console.log("[build] Copying addon/ static assets ...");
  copyStaticFiles(addonDir, buildDir);

  const contentDir = path.join(buildDir, "content");
  fs.mkdirSync(contentDir, { recursive: true });

  console.log("[build] Bundling src/main.ts -> build/content/main.js ...");
  await esbuild.build({
    entryPoints: [path.join(rootDir, "src", "main.ts")],
    outfile: path.join(contentDir, "main.js"),
    bundle: true,
    format: "iife",
    globalName: "MomoTranslateBundle",
    platform: "browser",
    target: "firefox115",
    charset: "utf8",
    sourcemap: false,
    minify: false,
    footer: {
      js: "globalThis.MomoTranslatePlugin = MomoTranslateBundle.MomoTranslatePlugin || MomoTranslateBundle.default;",
    },
  });

  console.log("[build] Bundling src/ui/preferences.ts -> build/content/preferences.js ...");
  await esbuild.build({
    entryPoints: [path.join(rootDir, "src", "ui", "preferences.ts")],
    outfile: path.join(contentDir, "preferences.js"),
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "firefox115",
    charset: "utf8",
    sourcemap: false,
    minify: false,
  });

  console.log("[build] Packing XPI archive (root = build/) ...");
  execFileSync("zip", ["-r", "-q", xpiPath, "."], { cwd: buildDir, stdio: "inherit" });

  const stat = fs.statSync(xpiPath);
  console.log(`[build] Done! Created ${path.relative(rootDir, xpiPath)} (${stat.size} bytes)`);
}

build().catch((err) => {
  console.error("[build] Failed:", err);
  process.exit(1);
});
