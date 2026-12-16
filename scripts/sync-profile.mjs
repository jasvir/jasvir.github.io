import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { hash, profileOwner, profileSources } from "../profile/provenance.mjs";
import { profileConfig } from "../profile/config.js";
import { assetName } from "../profile/output.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

function profileFiles(manifest, highlights = profileConfig.highlights) {
  if (manifest.exporter !== profileOwner) throw new Error("This directory does not contain an island profile export.");
  if (!Array.isArray(highlights) || highlights.some(id => !/^[a-z0-9][a-z0-9-]*$/.test(id))) throw new Error("Invalid profile highlight IDs.");
  const ids = ["overview", ...highlights];
  if (JSON.stringify(manifest.views?.map(view => view.id)) !== JSON.stringify(ids)) throw new Error("The profile views do not match the island configuration.");
  if (manifest.views.some(view => view.file !== assetName(view))) throw new Error("Unexpected asset path in the profile views.");
  const expected = [...ids.map(id => assetName({ id })), "README.md", "preview.html", "content.json"].sort();
  if (JSON.stringify(Object.keys(manifest.files || {}).sort()) !== JSON.stringify(expected)) throw new Error("Unexpected files in the profile manifest.");
  for (const file of expected) {
    const metadata = manifest.files[file];
    if (!Number.isSafeInteger(metadata?.bytes) || metadata.bytes <= 0 || !/^[a-f0-9]{64}$/.test(metadata.sha256)) throw new Error(`Invalid profile asset metadata: ${file}`);
    if (file.endsWith(".svg") && metadata.bytes > profileConfig.maxAssetBytes) throw new Error(`Profile asset exceeds its size budget: ${file}`);
  }
  if (!(manifest.svgBytes > 0 && manifest.svgBytes <= profileConfig.maxTotalBytes)) throw new Error("The profile exceeds its size budget.");
  return expected;
}

function installedReadme(readme, generated) {
  const begin = "<!-- BEGIN GENERATED ISLAND PROFILE -->";
  const end = "<!-- END GENERATED ISLAND PROFILE -->";
  if (readme.split(begin).length !== 2 || readme.split(end).length !== 2 || readme.indexOf(begin) > readme.indexOf(end)) throw new Error("The profile README needs one correctly ordered generated section.");
  const section = generated.trim().replace(/src="\.\/(island(?:-[a-z0-9-]+)?\.svg)"/g, 'src="./assets/profile/$1"');
  return readme.slice(0, readme.indexOf(begin) + begin.length) + "\n\n" + section + "\n\n" + readme.slice(readme.indexOf(end));
}

export async function checkProfile(websiteRoot, profileDir) {
  const directory = resolve(profileDir, "assets/profile");
  const manifest = JSON.parse(await readFile(resolve(directory, "manifest.json"), "utf8"));
  const files = profileFiles(manifest);
  const current = await profileSources(websiteRoot);
  const installed = manifest.sources || {};
  const changed = [...new Set([...Object.keys(current.sources), ...Object.keys(installed)])]
    .filter(file => current.sources[file] !== installed[file]).sort();
  if (changed.length || manifest.sourceHash !== current.sourceHash) {
    throw new Error(`The profile copy needs a refresh${changed.length ? `: ${changed.join(", ")}.` : "."} Run npm run profile:sync.`);
  }
  const expected = [...files, "manifest.json"].sort();
  if (JSON.stringify((await readdir(directory)).sort()) !== JSON.stringify(expected)) throw new Error("Unexpected files in the profile package.");
  let svgBytes = 0;
  for (const file of files) {
    const data = await readFile(resolve(directory, file));
    if (data.length !== manifest.files[file].bytes || hash(data) !== manifest.files[file].sha256) throw new Error(`The profile asset is damaged: ${file}`);
    if (file.endsWith(".svg")) svgBytes += data.length;
  }
  if (svgBytes !== manifest.svgBytes) throw new Error("The profile asset sizes do not match the package.");
  const readme = await readFile(resolve(profileDir, "README.md"), "utf8");
  const generated = await readFile(resolve(directory, "README.md"), "utf8");
  if (installedReadme(readme, generated) !== readme) throw new Error("The profile README needs a refresh. Run npm run profile:sync.");
  return manifest;
}

export async function syncProfile(websiteRoot, profileDir) {
  // Check the selected consumer before rendering or replacing its generated files.
  const manifest = JSON.parse(await readFile(resolve(profileDir, "assets/profile/manifest.json"), "utf8"));
  // The installed package can predate a change to the highlight list.
  profileFiles(manifest, manifest.config?.highlights);
  await readFile(resolve(profileDir, "scripts/import-profile.mjs"));
  const tests = (await readdir(resolve(profileDir, "tests"))).filter(file => file.endsWith(".test.mjs")).sort();
  if (!tests.length) throw new Error("The profile checkout has no verification tests.");
  const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: "inherit" });
  run("npm", ["run", "build:profile"], websiteRoot);
  run("npm", ["run", "verify:profile"], websiteRoot);
  run(process.execPath, ["scripts/import-profile.mjs", resolve(websiteRoot, "build/profile")], profileDir);
  run(process.execPath, ["--test", ...tests.map(file => `tests/${file}`)], profileDir);
  await checkProfile(websiteRoot, profileDir);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { check: { type: "boolean" }, "profile-dir": { type: "string" } } });
    const profileDir = values["profile-dir"] ? resolve(values["profile-dir"]) : resolve(root, "../jasvir");
    if (values.check) {
      await checkProfile(root, profileDir);
      console.log("The profile copy matches the island’s current content and artwork. No files were changed.");
    } else {
      await syncProfile(root, profileDir);
      console.log("The local profile copy is up to date and verified. Ready to review.");
    }
  } catch (error) {
    console.error(`Profile ${process.argv.includes("--check") ? "check" : "refresh"} failed: ${error.message}`);
    process.exitCode = 1;
  }
}
