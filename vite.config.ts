import { defineConfig, type Plugin } from "vite";
import { resolve } from "node:path";
import { cp, writeFile } from "node:fs/promises";

function extensionManifest(): Plugin {
  return {
    name: "write-extension-manifest",
    async closeBundle() {
      const manifest = {
        manifest_version: 3,
        name: "Free Auto Job Fill",
        version: "1.7.2",
        author: "Abul Khayer",
        description:
          "Private offline autofill for Teletalk and supported Bangladesh government job application forms. Records and applicant photos stay in your browser.",
        permissions: ["storage", "unlimitedStorage", "activeTab", "scripting"],
        host_permissions: ["<all_urls>"],
        icons: {
          "16": "icons/icon16.png",
          "48": "icons/icon48.png",
          "128": "icons/icon128.png",
        },
        action: {
          default_popup: "src/popup/popup.html",
          default_icon: {
            "16": "icons/icon16.png",
            "48": "icons/icon48.png",
            "128": "icons/icon128.png",
          },
          default_title: "Free Auto Job Fill",
        },
        options_page: "src/edit/edit.html",
        background: { service_worker: "background.js", type: "module" },
        content_scripts: [
          {
            matches: ["<all_urls>"],
            js: ["content.js"],
            all_frames: true,
            match_about_blank: true,
          },
        ],
      };
      await writeFile(
        resolve(process.cwd(), "dist/manifest.json"),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );
      await cp(
        resolve(process.cwd(), "src/icons"),
        resolve(process.cwd(), "dist/icons"),
        { recursive: true },
      );
    },
  };
}

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // Keep extension icons as real files (data: URIs can be blocked by MV3 CSP).
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        "src/popup/popup": resolve(process.cwd(), "src/popup/popup.html"),
        "src/edit/edit": resolve(process.cwd(), "src/edit/edit.html"),
        background: resolve(process.cwd(), "src/background/background.ts"),
        content: resolve(process.cwd(), "src/content/content.ts"),
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
  plugins: [extensionManifest()],
});
