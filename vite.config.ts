import { defineConfig } from "vite";
import { cpSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// Copies three's Draco / Basis decoders to public/decoders so
// DRACOLoader.setDecoderPath("decoders/draco/") and KTX2Loader
// .setTranscoderPath("decoders/basis/") resolve, as on Tesana.
function decoders() {
  return {
    name: "decoders",
    buildStart() {
      const src = resolve(here, "node_modules/three/examples/jsm/libs");
      for (const d of ["draco", "basis"]) {
        const from = resolve(src, d);
        if (existsSync(from)) cpSync(from, resolve(here, "public/decoders", d), { recursive: true });
      }
    },
  };
}

// The game loads files from assets/ by URL at runtime (fetch, loaders), so
// the build copies the folder next to index.html, as Tesana's build does.
// `npm run dev` serves it from the project root already.
function copyAssets() {
  let outDir = "dist";
  return {
    name: "copy-assets",
    apply: "build",
    configResolved(config) { outDir = resolve(config.root, config.build.outDir); },
    closeBundle() {
      const from = resolve(here, "assets");
      if (existsSync(from)) cpSync(from, resolve(outDir, "assets"), { recursive: true });
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [decoders(), copyAssets()],
  assetsInclude: ["**/*.glsl", "**/*.vert", "**/*.frag", "**/*.wgsl", "**/*.tmj", "**/*.tsj", "**/*.ktx2", "**/*.glb", "**/*.gltf"],
  // Safari 15 as well as es2022, as Tesana builds it: esbuild lowers class
  // static blocks (three.js ships them), which iOS/Safari parse only from
  // 16.4. CSS stays as written (TES-7323).
  build: {
    target: ["es2022", "safari15"],
    cssTarget: "es2022",
    sourcemap: false,
    assetsDir: "_app",
    chunkSizeWarningLimit: 3200,
  },
});
