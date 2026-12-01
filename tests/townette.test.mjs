import test from "node:test";
import assert from "node:assert/strict";
import { entries } from "../dist/content.js";
import { islandLayout } from "../dist/island-layout.js";
import { coastlines } from "../dist/coastlines.js";
import { createCatalogue } from "../dist/catalogue.js";
import { profileContent } from "../profile/catalogue.js";

test("Townette opens Little Menlo from the shared catalogue", () => {
  const catalogue = createCatalogue(entries, islandLayout.sites);
  const entry = catalogue.byId.get("townette");
  assert.equal(entry.site, "suva");
  assert.equal(entry.kind, "project");
  assert.equal(entry.mapTitle, "Townette");
  assert.ok(catalogue.directory.includes(entry), "available without the 3D map");
  const primary = new URL(entry.links[0].url);
  assert.equal(primary.origin, "https://townette.com");
  assert.equal(primary.pathname, "/");
  assert.equal(primary.searchParams.get("town"), "menlo-park");
  assert.ok(entry.links.some(link => link.url === "https://github.com/jasvir/townette"));
});

test("Townette is a light sign on southeast Viti Levu and appears in generated map labels", () => {
  const { position: [x, , z], model } = islandLayout.sites.suva;
  assert.equal(model, "sign");
  assert.ok(x > 0 && z > 0, "southeast of the island centre");
  let inside = false;
  const outline = coastlines.viti;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, az] = outline[i], [bx, bz] = outline[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
  }
  assert.ok(inside, "the sign stays on Viti Levu");
  assert.ok(profileContent().labels.some(label => label.site === "suva" && label.text === "Townette"));
});
