// Focused browser check for the Townette stop, using only local island assets.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = resolve(root, "dist");
const output = resolve(root, "build/townette-check");
await mkdir(output, { recursive: true });
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const file = resolve(dist, `.${pathname === "/" ? "/index.html" : pathname}`);
    if (!file.startsWith(`${dist}/`)) { response.writeHead(404).end(); return; }
    response.setHeader("Content-Type", ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css" })[extname(file)] || "application/octet-stream");
    response.end(await readFile(file));
  } catch { response.writeHead(404).end(); }
});
await new Promise(ok => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;
const errors = [];
const report = { screenshots: [], checks: [] };
let browser;

function assertMenloLink(href) {
  const url = new URL(href);
  assert.equal(url.protocol, "https:");
  assert.equal(url.host, "townette.com");
  assert.equal(url.pathname, "/");
  assert.equal(url.searchParams.get("town"), "menlo-park");
}

async function configure(page) {
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    const prefix = "/npm/three@0.167.1/";
    if (url.hostname === "cdn.jsdelivr.net" && url.pathname.startsWith(prefix)) {
      const file = resolve(root, "node_modules/three", url.pathname.slice(prefix.length));
      return route.fulfill({ body: await readFile(file), contentType: "text/javascript" });
    }
    return route.abort();
  });
}

async function screenshot(page, name) {
  const path = resolve(output, `${name}.png`);
  await page.screenshot({ path });
  report.screenshots.push(path);
}

async function inspectDialog(page) {
  const dialog = page.locator("#project-dialog[open]");
  await dialog.waitFor();
  assert.equal(await dialog.evaluate(node => node instanceof HTMLDialogElement && node.matches(":modal")), true);
  assert.match(await page.locator("#dialog-title").textContent(), /Townette/i);
  assert.match(await dialog.textContent(), /Menlo/i);
  const link = dialog.getByRole("link", { name: "Walk around Menlo", exact: true });
  await link.waitFor({ state: "visible" });
  assertMenloLink(await link.getAttribute("href"));
  assert.equal(await link.getAttribute("target"), "_blank");
  assert.match(await link.getAttribute("rel"), /noreferrer/);
  assert.equal(await dialog.getByRole("link", { name: "GitHub", exact: true }).getAttribute("href"), "https://github.com/jasvir/townette");
  return link.getAttribute("href");
}

try {
  browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 }, reducedMotion: "reduce" });
  await configure(page);
  await page.goto(origin);
  await page.locator("#scene-loader").waitFor({ state: "hidden" });
  const sign = page.locator("#sign-townette");
  await sign.waitFor({ state: "visible" });
  assert.match(await sign.textContent(), /Townette/i);
  assert.equal(await sign.getAttribute("aria-label"), "Visit Townette");
  const signBox = await sign.boundingBox();
  const stageBox = await page.locator(".island-stage").boundingBox();
  assert.ok(signBox.x >= stageBox.x && signBox.x + signBox.width <= stageBox.x + stageBox.width, "Townette label stays within map width");
  assert.ok(signBox.y >= stageBox.y && signBox.y + signBox.height <= stageBox.y + stageBox.height, "Townette label stays within map height");
  report.mapLabel = { box: signBox, world: await sign.getAttribute("data-world") };
  await screenshot(page, "desktop-map");
  await sign.focus();
  assert.equal(await sign.locator(".sign-description").isVisible(), true, "Keyboard focus reveals Townette description");
  await page.keyboard.press("Enter");
  report.destination = await inspectDialog(page);
  assert.equal(new URL(page.url()).hash, "#project-townette");
  await screenshot(page, "desktop-dialog");
  await page.keyboard.press("Escape");
  await page.locator("#project-dialog").waitFor({ state: "hidden" });
  assert.equal(await sign.evaluate(node => document.activeElement === node), true, "Closing dialog restores map trigger focus");
  await sign.click();
  await inspectDialog(page);
  report.checks.push("Desktop map label, focus description, keyboard/click activation, native dialog and focus restoration");

  await page.goto(`${origin}/#project-townette`);
  await inspectDialog(page);
  report.checks.push("Direct #project-townette bookmark opens correct card");

  await page.goto(`${origin}/#project-toymere`);
  await inspectDialog(page);
  assert.equal(new URL(page.url()).hash, "#project-townette");
  report.checks.push("Previous project bookmark opens the renamed card and canonical hash");

  const mobile = await browser.newPage({ viewport: { width: 320, height: 740 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  await configure(mobile);
  await mobile.goto(origin);
  const row = mobile.locator(".board-row").filter({ has: mobile.locator('[data-project="townette"]') });
  await row.waitFor();
  assert.equal(await row.count(), 1);
  const direct = row.getByRole("link", { name: "Walk around Menlo", exact: true });
  assertMenloLink(await direct.getAttribute("href"));
  await row.scrollIntoViewIfNeeded();
  assert.equal(await row.isVisible(), true);
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "320px directory has no horizontal document overflow");
  await screenshot(mobile, "mobile-directory");
  await row.locator('[data-project="townette"]').click();
  await inspectDialog(mobile);
  assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "320px dialog has no horizontal document overflow");
  await screenshot(mobile, "mobile-dialog");
  report.checks.push("320px touch directory, direct Walk around Menlo URL, card and no page overflow");

  // The semantic directory and card must still work if the 3D library cannot load.
  const fallback = await browser.newPage({ viewport: { width: 320, height: 740 } });
  fallback.on("pageerror", error => {
    if (!/Failed to fetch dynamically imported module/.test(error.message)) errors.push(error.message);
  });
  await fallback.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await fallback.goto(`${origin}/#project-townette`);
  await inspectDialog(fallback);
  assert.equal(await fallback.locator('.project-select[data-project="townette"]').count(), 1);
  report.checks.push("Directory and direct card remain available with 3D dependency unavailable");
  assert.deepEqual(errors, []);
  report.errors = errors;
  await writeFile(resolve(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser?.close();
  await new Promise(ok => server.close(ok));
}
