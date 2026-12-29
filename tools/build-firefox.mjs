import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = process.cwd();
const source = resolve(root, "dist");
const out = resolve(root, "dist-firefox");

async function collectJs(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collectJs(full)));
    else if (entry.name.endsWith(".js")) files.push(full);
  }
  return files;
}

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(source, out, { recursive: true });

// Firefox MV3 uses background event pages (background.scripts), not a
// Chrome-style service_worker.
const manifestPath = join(out, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
manifest.background = { scripts: ["background.js"] };
// options_page only works from Firefox 126; options_ui (in a full tab) works
// on every MV3 Firefox and behaves the same.
delete manifest.options_page;
manifest.options_ui = { page: "src/edit/edit.html", open_in_tab: true };
manifest.author = "Abul Khayer";
manifest.developer = { name: "Abul Khayer" };
manifest.browser_specific_settings = {
  gecko: {
    id: "free-auto-job-fill@joni-sarkar",
    strict_min_version: "142.0",
    // Everything is stored locally in the browser; nothing is sent anywhere.
    data_collection_permissions: { required: ["none"] },
  },
};
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

// Firefox's promise-based namespace is browser.*; the shared source uses
// chrome.* with promises, so switch the namespace in the built scripts only.
let adapted = 0;
for (const file of await collectJs(out)) {
  const text = await readFile(file, "utf8");
  const next = text.replace(/\bchrome\./g, "browser.");
  if (next !== text) {
    await writeFile(file, next);
    adapted += 1;
  }
}

console.log(`Firefox build ready in dist-firefox (${adapted} scripts adapted).`);
