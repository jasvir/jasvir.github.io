// Run with node scripts/check-code-cross.mjs. Nothing is posted or copied to the system clipboard.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const puzzle = "https://jasvir.github.io/code-cross/";
const html = await readFile(new URL("../dist/code-cross/index.html", import.meta.url), "utf8");
const browser = await chromium.launch();
try {
  for (const [width, height, touch] of [[1280, 900, false], [320, 568, true]]) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    await context.route("**/*", route => route.request().url().split("#")[0] === puzzle
      ? route.fulfill({ contentType: "text/html; charset=utf-8", body: html }) : route.abort());
    await context.addInitScript(touch => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => {
        if (window.blockCopy) throw new Error("Clipboard unavailable");
        window.copied = text;
      } } });
      Object.defineProperty(navigator, "share", { value: touch ? async data => { window.sent = data; } : undefined });
    }, touch);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", err => errors.push(err.message));
    page.setDefaultTimeout(5000);
    const find = selector => page.locator(selector);
    const press = selector => touch ? find(selector).tap() : find(selector).click();
    const pressCopy = async selector => {
      await page.evaluate(() => { window.copied = null; });
      await press(selector);
      await page.waitForFunction(() => window.copied);
      return page.evaluate(() => window.copied);
    };
    const saved = () => page.evaluate(() => localStorage.getItem("rrr.code-cross.1913.v1"));
    await page.goto(puzzle);
    await find(".tile.active input").waitFor();
    assert.equal(await find("#one").count(), 0);
    // A wrong number is still a supported expression. Keep actual solutions out of the test.
    for (const [input, message] of [
      ["eval(9)", /doesn.t evaluate/],
      ["eval(x)", /Unsupported/],
      ["eval();", /Unsupported/],
      ["fake(9)", /Unsupported/],
    ]) {
      await find(".tile.active input").focus();
      await page.keyboard.type(input);
      assert.match(await find("#status").textContent(), message);
      await press("#clear");
    }
    // Cross the preprinted row using deliberately invalid input. No answer key.
    const green = "rgb(195, 243, 208)";
    const red = "rgb(255, 193, 186)";
    const printed = find("#grid .given");
    assert.deepEqual(await printed.evaluateAll(els => els.map(el => getComputedStyle(el).backgroundColor)),
      Array(3).fill(green));
    if (touch) await press("#showList");
    await press("#D button:first-child");
    await page.keyboard.type("??");
    assert.equal(await find("#grid [data-down]").count(), 0);
    await page.keyboard.type("?");
    const bad = find("#grid [data-down=bad]");
    assert.equal(await bad.count(), 4);
    const badge = button => button.evaluate(el => getComputedStyle(el, "::after").content);
    assert.equal(await badge(find("#A button").nth(1)), '"✓"');
    assert.equal(await badge(find("#D button").first()), '"!"');
    assert.equal(await bad.first().evaluate(el => getComputedStyle(el).backgroundColor), red);
    const crossing = find("#grid [data-across=ok][data-down=bad]");
    const split = await crossing.evaluate(el => getComputedStyle(el).backgroundImage);
    assert.ok(split.includes(green) && split.includes(red));
    await press("#undo");
    assert.equal(await bad.count(), 0);
    assert.equal(await badge(find("#D button").first()), "none");
    assert.equal(await printed.nth(1).evaluate(el => getComputedStyle(el).backgroundImage), "none");
    await press("#redo");
    assert.equal(await bad.count(), 4);
    await page.reload();
    await crossing.waitFor();
    await press("#reset");
    await press("#confirm");
    assert.equal(await bad.count(), 0);
    assert.equal(await find("#grid [data-across=ok]").count(), 3);
    assert.equal(await find("#shareProgress").isVisible(), false);
    if (touch) {
      await press("#showKeys");
      await page.getByRole("button", { name: "?", exact: true }).tap();
      await press("#showKeys");
    } else {
      await find(".tile.active input").focus();
      await page.keyboard.type("?");
    }
    await press("#shareProgress");
    assert.equal(await find("#copySolution").textContent(), "Copy progress link");
    assert.match(await find("#shareLead").textContent(), /4 of 72 squares filled/);
    const link = await pressCopy("#copySolution");
    assert.ok(link.startsWith(puzzle + "#progress=1."));
    const count = await pressCopy("#copyResult");
    assert.ok(count.includes("4 of 72 squares filled") && count.endsWith(puzzle) && !count.includes("#"));
    if (touch) {
      await press("#sendSolution");
      assert.equal(await page.evaluate(() => window.sent.url), link);
    }
    await page.evaluate(() => { window.blockCopy = true; });
    await press("#copySolution");
    assert.equal(await find("#copyByHand").inputValue(), link);
    await press("#win .close");
    await press("#undo");
    assert.equal(await find("#shareProgress").isVisible(), false);
    await press("#redo");
    await page.reload();
    await find("#shareProgress").waitFor();
    await find(".tile.active input").focus();
    await page.keyboard.type("!");
    const prior = await saved();
    assert.ok(prior);
    await page.goto(link);
    await find("#received").waitFor();
    assert.match(await find("#sharedNote").textContent(), /4 of 72/);
    assert.equal(await find("#sharedGrid .tile").count(), 0);
    await press("#reveal");
    const tiles = find("#sharedGrid .tile:not(.given)");
    assert.equal(await tiles.count(), 69);
    assert.equal(await tiles.evaluateAll(els => els.map(el => el.firstChild?.nodeValue || "").join("")), "?");
    assert.equal(await find("#sharedGrid input").count(), 0);
    await press("#sharedExpressions summary");
    assert.equal(await find("#sharedList li").count(), 33);
    assert.ok(await find("#received").evaluate(el => el.scrollWidth <= el.clientWidth));
    await press("#received .close");
    await page.waitForFunction(() => !location.hash);
    for (const hash of ["#progress=1.bad", "#progress=2.unknown", "#progress=1." + "A".repeat(500),
      "#progress=1." + Buffer.from(" ".repeat(69)).toString("base64url"),
      new URL(link).hash.replace("progress=", "solution=")]) {
      await page.goto(puzzle + hash);
      await find("#received").waitFor();
      assert.match(await find("#sharedTitle").textContent(), /^Invalid/);
      assert.equal(await find("#reveal").isVisible(), false);
      await press("#received .close");
      await page.waitForFunction(() => !location.hash);
    }
    assert.equal(await saved(), prior);
    assert.deepEqual(errors, []);
    console.log(width, "progress link, count, reveal, fallback, invalid links and saved grid passed");
    await context.close();
  }
} finally {
  await browser.close();
}
