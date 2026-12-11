// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import fs from "node:fs";
import path from "node:path";

// Dev-only: the masking panel saves each photo's AI masks (Subject / People /
// Background) to public/ai-masks/<file>.json, so they're computed once ever.
const aiMaskStore = {
  name: "ai-mask-store",
  configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
    // Cross-origin isolation: lets the ONNX runtime use every CPU core
    // (SharedArrayBuffer threads) for the AI masks. "credentialless" keeps
    // cross-origin images (imported albums) loading without CORP headers.
    server.middlewares.use((_req, res, next) => {
      res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
      res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
      next();
    });
    server.middlewares.use((req, res, next) => {
      const m = /^\/__ai-masks\/([A-Za-z0-9_-]+)$/.exec(req.url ?? "");
      if (!m || req.method !== "POST") return next();
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const dir = path.resolve("public/ai-masks");
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${m[1]}.json`), Buffer.concat(chunks));
        res.statusCode = 204;
        res.end();
      });
    });
  },
};

export default defineConfig({
  // faceWorker is an ES module worker (it uses fetch+eval to load the UMD ONNX runtime).
  vite: {
    worker: {
      format: "es",
      // "-coi" in worker file names: copies cached (for a year) before /assets
      // sent the cross-origin headers can't start, so new names force a fresh
      // download. Bump the tag if worker headers ever change again.
      rollupOptions: {
        output: { entryFileNames: "assets/[name]-coi-[hash].js", chunkFileNames: "assets/[name]-coi-[hash].js" },
      },
    },
    plugins: [aiMaskStore],
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  // Force-enable Nitro outside Lovable's CI and target Vercel instead of the Cloudflare default.
  // The lovable wrapper otherwise pins Nitro's output to `dist/`, which breaks Vercel's
  // Build Output API auto-detection — we override that so Nitro emits to `.vercel/output/`.
  nitro: {
    preset: "vercel",
    // Same cross-origin isolation as the dev server (see aiMaskStore), so the
    // deployed app's AI masks also run on every CPU core. Nitro writes these
    // into Vercel's Build Output routes.
    // "/assets/**" needs its own rule: Vercel's built-in /assets route (long
    // cache) ends routing there, so the "/**" headers never reach the bundled
    // worker scripts, and the isolated page then refuses to start them.
    routeRules: {
      "/assets/**": {
        headers: {
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "credentialless",
        },
      },
      "/**": {
        headers: {
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "credentialless",
        },
      },
    },
    output: {
      dir: ".vercel/output",
      serverDir: ".vercel/output/functions/__server.func",
      publicDir: ".vercel/output/static",
    },
  },
});
