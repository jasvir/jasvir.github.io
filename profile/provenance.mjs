import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const profileOwner = "jasvir-island-profile-v1";
export const hash = data => createHash("sha256").update(data).digest("hex");

export async function profileSources(root = fileURLToPath(new URL("../", import.meta.url))) {
  const files = ["dist/content.js", "dist/catalogue.js", "dist/island-layout.js", "dist/coastlines.js", "package-lock.json", "scripts/export-profile.mjs"];
  async function collect(directory) {
    for (const entry of await readdir(resolve(root, directory), { withFileTypes: true })) {
      const file = `${directory}/${entry.name}`;
      if (entry.isDirectory()) await collect(file);
      else if (entry.isFile() && /\.(?:js|mjs|html)$/.test(entry.name)) files.push(file);
    }
  }
  for (const directory of ["dist/scene", "profile"]) await collect(directory);
  const sources = Object.fromEntries(await Promise.all(files.sort().map(async file => {
    try { return [file, hash(await readFile(resolve(root, file)))]; }
    catch (error) { throw new Error(`Cannot read profile source ${file}: ${error.message}`); }
  })));
  return { sourceHash: hash(JSON.stringify(sources)), sources };
}
