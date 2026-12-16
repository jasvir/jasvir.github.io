import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkProfile } from "../scripts/sync-profile.mjs";
import { profileConfig } from "../profile/config.js";
import { hash, profileOwner, profileSources } from "../profile/provenance.mjs";

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), "island-profile-sync-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const website = join(directory, "website");
  const profile = join(directory, "profile");
  const put = async (file, text) => {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  };
  for (const file of ["dist/content.js", "dist/catalogue.js", "dist/island-layout.js", "dist/coastlines.js", "package-lock.json", "scripts/export-profile.mjs", "dist/scene/model.js", "profile/card.js"]) {
    await put(join(website, file), `Fixture source: ${file}\n`);
  }
  const views = ["overview", ...profileConfig.highlights].map(id => ({ id, file: `island${id === "overview" ? "" : `-${id}`}.svg` }));
  const files = Object.fromEntries(views.map(view => [view.file, `<svg>${view.id}</svg>\n`]));
  files["README.md"] = '<details><summary>Island</summary><img src="./island.svg"></details>\n';
  files["preview.html"] = "<main>Profile preview</main>\n";
  files["content.json"] = "{}\n";
  const manifest = {
    exporter: profileOwner, ...await profileSources(website), views,
    svgBytes: views.reduce((total, view) => total + Buffer.byteLength(files[view.file]), 0),
    files: Object.fromEntries(Object.entries(files).map(([file, data]) => [file, { bytes: Buffer.byteLength(data), sha256: hash(data) }])),
  };
  const assets = join(profile, "assets/profile");
  for (const [file, data] of Object.entries(files)) await put(join(assets, file), data);
  await put(join(assets, "manifest.json"), JSON.stringify(manifest));
  await put(join(profile, "README.md"), `Handwritten introduction\n<!-- BEGIN GENERATED ISLAND PROFILE -->\n\n${files["README.md"].trim().replace('src="./island.svg"', 'src="./assets/profile/island.svg"')}\n\n<!-- END GENERATED ISLAND PROFILE -->\nHandwritten footer\n`);
  return { directory, website, profile, assets, manifest, put };
}

async function snapshot(directory) {
  const files = {};
  async function visit(path, prefix = "") {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const relative = `${prefix}${entry.name}`;
      const file = join(path, entry.name);
      if (entry.isDirectory()) await visit(file, `${relative}/`);
      else files[relative] = { hash: hash(await readFile(file)), modified: (await stat(file, { bigint: true })).mtimeNs.toString() };
    }
  }
  await visit(directory);
  return files;
}

test("checking a matching profile twice preserves every file and handwritten README text", async t => {
  const f = await fixture(t);
  const before = await snapshot(f.directory);
  assert.deepEqual(await checkProfile(f.website, f.profile), f.manifest);
  assert.deepEqual(await checkProfile(f.website, f.profile), f.manifest);
  assert.deepEqual(await snapshot(f.directory), before);
});

test("changed, newly added and removed source inputs require a refresh", async t => {
  for (const change of ["changed", "added", "nested", "removed"]) {
    await t.test(change, async t => {
      const f = await fixture(t);
      if (change === "changed") await writeFile(join(f.website, "dist/content.js"), "New project links\n");
      if (change === "added") await writeFile(join(f.website, "profile/new-card.js"), "New rendering input\n");
      if (change === "nested") await f.put(join(f.website, "profile/cards/new-card.js"), "New nested rendering input\n");
      if (change === "removed") await rm(join(f.website, "profile/card.js"));
      await assert.rejects(checkProfile(f.website, f.profile), /needs a refresh.*(?:dist\/content.js|profile\/(?:cards\/)?new-card.js|profile\/card.js)/);
    });
  }
});

test("a missing required source fails with its path", async t => {
  const f = await fixture(t);
  await rm(join(f.website, "dist/content.js"));
  await assert.rejects(checkProfile(f.website, f.profile), /Cannot read profile source dist\/content.js/);
});

test("a manifest cannot hide inventory changes behind a matching aggregate hash", async t => {
  const f = await fixture(t);
  f.manifest.sources["../../private.txt"] = "0".repeat(64);
  await writeFile(join(f.assets, "manifest.json"), JSON.stringify(f.manifest));
  await assert.rejects(checkProfile(f.website, f.profile), /needs a refresh.*private.txt/);
});

test("foreign and missing profile packages fail without changing the selected directory", async t => {
  for (const kind of ["foreign", "missing"]) {
    await t.test(kind, async t => {
      const f = await fixture(t);
      if (kind === "foreign") {
        f.manifest.exporter = "another-tool";
        await writeFile(join(f.assets, "manifest.json"), JSON.stringify(f.manifest));
      } else await rm(join(f.assets, "manifest.json"));
      const before = await snapshot(f.directory);
      await assert.rejects(checkProfile(f.website, f.profile), kind === "foreign" ? /does not contain an island profile/ : { code: "ENOENT" });
      assert.deepEqual(await snapshot(f.directory), before);
    });
  }
});

test("corrupt or missing generated assets fail integrity checks", async t => {
  for (const kind of ["corrupt", "missing"]) {
    await t.test(kind, async t => {
      const f = await fixture(t);
      if (kind === "corrupt") await writeFile(join(f.assets, "island.svg"), "damaged");
      else await rm(join(f.assets, "island.svg"));
      await assert.rejects(checkProfile(f.website, f.profile), kind === "corrupt" ? /asset is damaged: island.svg/ : /Unexpected files/);
    });
  }
});

test("an edited generated README section requires a refresh", async t => {
  const f = await fixture(t);
  const file = join(f.profile, "README.md");
  await writeFile(file, (await readFile(file, "utf8")).replace("<summary>Island", "<summary>Changed"));
  await assert.rejects(checkProfile(f.website, f.profile), /README needs a refresh/);
});

test("unexpected asset paths and invalid file metadata fail before reading assets", async t => {
  for (const kind of ["path", "metadata", "extra"]) {
    await t.test(kind, async t => {
      const f = await fixture(t);
      if (kind === "path") f.manifest.views[0].file = "../../private.txt";
      if (kind === "metadata") f.manifest.files["island.svg"].bytes = -1;
      if (kind === "extra") f.manifest.files["../../private.txt"] = f.manifest.files["island.svg"];
      await writeFile(join(f.assets, "manifest.json"), JSON.stringify(f.manifest));
      await assert.rejects(checkProfile(f.website, f.profile), /Unexpected asset path|Invalid profile asset metadata|Unexpected files in the profile manifest/);
    });
  }
});
