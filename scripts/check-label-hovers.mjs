// Browser regression check for the real island page, using only local assets.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = resolve(root, "dist");
const output = resolve(root, "build/label-check");
await mkdir(output, { recursive: true });
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, "http://localhost").pathname;
    const file = resolve(dist, `.${path === "/" ? "/index.html" : path}`);
    if (!file.startsWith(dist + "/")) { response.writeHead(404).end(); return; }
    response.setHeader("Content-Type", ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css" })[extname(file)] || "application/octet-stream");
    response.end(await readFile(file));
  } catch { response.writeHead(404).end(); }
});
await new Promise(ok => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    const prefix = "/npm/three@0.167.1/";
    if (url.origin === origin) return route.continue();
    if (url.hostname === "cdn.jsdelivr.net" && url.pathname.startsWith(prefix)) {
      const file = resolve(root, "node_modules/three", url.pathname.slice(prefix.length));
      return route.fulfill({ body: await readFile(file), contentType: "text/javascript" });
    }
    return route.abort();
  });
  await page.goto(origin);
  await page.locator("#scene-loader").waitFor({ state: "hidden" });
  await page.locator("#motion-toggle").click();
  const signs = page.locator(".building-sign");
  assert.equal(await signs.count(), 14);
  await page.screenshot({ path: `${output}/map.png` });
  for (let i = 0; i < await signs.count(); i++) {
    await page.mouse.move(10, 10);
    await page.evaluate(() => document.activeElement?.blur());
    const sign = signs.nth(i);
    const id = await sign.getAttribute("id");
    const description = sign.locator(".sign-description");
    assert.equal(await description.count(), 1, id);
    assert.equal(await description.isVisible(), false, `${id}: description leaks into compact label`);
    const compact = await sign.boundingBox();
    await sign.hover();
    assert.equal(await description.isVisible(), true, `${id}: hover description missing`);
    assert.ok((await description.textContent()).trim(), id);
    const expanded = await sign.boundingBox();
    assert.ok(expanded.height > compact.height, `${id}: label did not expand`);
    if (id === "sign-certainted" || id === "sign-pegasaurus") {
      const stage = await page.locator(".island-stage").boundingBox();
      await page.waitForFunction(({ id, left, right }) => {
        const box = document.getElementById(id).getBoundingClientRect();
        return box.left >= left && box.right <= right;
      }, { id, left: stage.x, right: stage.x + stage.width });
    }
    for (const selector of [".sign-copy", ".sign-description"]) {
      assert.equal(await sign.locator(selector).evaluate(el => getComputedStyle(el).textAlign), "left", id);
    }
    const preview = sign.locator(".post-preview");
    if (await preview.count()) {
      assert.equal(await preview.isVisible(), true, id);
      assert.equal(await preview.locator("li").count(), 3, id);
      assert.equal(await preview.evaluate(el => getComputedStyle(el).textAlign), "left", id);
      const card = await sign.locator(".sign-copy").boundingBox();
      const dropdown = await preview.boundingBox();
      assert.ok(Math.abs(card.x - dropdown.x) < 1, `${id}: dropdown left edge differs from card`);
      await preview.locator("a").first().hover();
      assert.equal(await preview.isVisible(), true, `${id}: dropdown disappears when entering links`);
    }
    if (["sign-two-dozen", "sign-homepage", "sign-dwim", "sign-bookshelf", "sign-certainted", "sign-townette"].includes(id)) await page.screenshot({ path: `${output}/${id}.png` });
    await page.mouse.move(10, 10);
    const trigger = await sign.getAttribute("type") === "button" ? sign : sign.locator(".sign-trigger");
    await trigger.focus();
    assert.equal(await description.isVisible(), true, `${id}: keyboard description missing`);
    if (await preview.count()) assert.equal(await preview.isVisible(), true, `${id}: keyboard post list missing`);
  }
  await page.locator("#sign-code-cross").click();
  await page.locator("#project-dialog[open]").waitFor();
  assert.equal(new URL(page.url()).hash, "#project-code-cross");
  assert.equal(await page.locator("#dialog-title").textContent(), "Off-by-one Code-Cross Puzzle");
  assert.deepEqual(await page.locator(".dialog-actions a").evaluateAll(links => links.map(link => link.href)), [
    "https://jasvir.github.io/code-cross/",
    "https://jasvir.github.io/code-cross/print.pdf",
  ]);
  await page.screenshot({ path: `${output}/code-cross-dialog.png` });
  await page.keyboard.press("Escape");
  await page.locator("#project-dialog").waitFor({ state: "hidden" });
  await page.locator("#sign-pegasaurus").click();
  await page.locator("#project-dialog[open]").waitFor();
  assert.equal(await page.locator("#dialog-title").textContent(), "Pegasaurus");
  assert.equal(new URL(page.url()).hash, "#project-pegasaurus");
  assert.equal(await page.locator(".dialog-actions a").count(), 4);
  await page.screenshot({ path: `${output}/pegasaurus-dialog.png` });
  await page.goto(`${origin}/#project-dwim`);
  await page.locator("#project-dialog[open]").waitFor();
  assert.equal(await page.locator("#dialog-title").textContent(), "DWIM — Do What I Mean");
  assert.deepEqual(await page.locator(".dialog-actions a").evaluateAll(links => links.map(link => link.href)), ["https://github.com/jasvir/dwim", "https://jasvir.github.io/dwim/"]);
  assert.match(await page.locator("#dialog-work").textContent(), /unsandboxed JavaScript/);
  await page.screenshot({ path: `${output}/dwim-dialog.png` });
  await page.goto(`${origin}/#project-bookshelf`);
  await page.locator("#project-dialog[open]").waitFor();
  assert.equal(await page.locator("#dialog-title").textContent(), "The Unfinished Library");
  assert.deepEqual(await page.locator(".dialog-actions a").evaluateAll(links => links.map(link => link.href)), ["https://github.com/jasvir/bookshelf", "https://jasvir.github.io/bookshelf/"]);
  assert.match(await page.locator("#project-dialog").textContent(), /Colin Thompson/);
  await page.screenshot({ path: `${output}/bookshelf-dialog.png` });
  await page.goto(origin);
  await page.locator("#scene-loader").waitFor({ state: "hidden" });
  await page.locator("#sign-certainted").click();
  await page.locator("#project-dialog[open]").waitFor();
  assert.equal(await page.locator("#dialog-title").textContent(), "Certainted");
  assert.deepEqual(await page.locator(".dialog-actions a").evaluateAll(links => links.map(link => link.href)), ["https://github.com/jasvir/certainted/", "https://certainted.com/"]);
  assert.match(await page.locator("#dialog-work").textContent(), /does not block connections/);
  await page.screenshot({ path: `${output}/certainted-dialog.png` });
  await page.goto(`${origin}/#project-certainted`);
  await page.locator("#project-dialog[open]").waitFor();
  assert.equal(await page.locator("#dialog-title").textContent(), "Certainted");
  const socialProfiles = () => page.locator(".social-badges a").evaluateAll(links =>
    links.map(link => [link.getAttribute("aria-label"), link.href, link.target, link.rel]));
  const profiles = await socialProfiles();
  assert.equal(profiles.length, 4);
  await page.goto(`${origin}/code-cross/index.html`);
  await page.locator(".tile.active input").waitFor();
  assert.deepEqual(await socialProfiles(), profiles);
  for (const [width, height] of [[1280, 900], [390, 844], [320, 568]]) {
    await page.setViewportSize({ width, height });
    const mast = await page.locator(".mast").boundingBox();
    const badges = await page.locator(".social-badges").boundingBox();
    const help = await page.locator("#how").boundingBox();
    assert.ok(help.x + help.width <= badges.x, "profiles must leave room for help");
    assert.ok(Math.abs(mast.x + mast.width - badges.x - badges.width) < 6, "profiles align right");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  assert.deepEqual(errors, []);
  console.log("Passed: all 14 label previews, post dropdowns, project links and Code-Cross profiles.");
} finally {
  await browser?.close();
  await new Promise(ok => server.close(ok));
}
