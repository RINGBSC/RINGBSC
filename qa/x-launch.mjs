import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { PORTAL, portal, predicted } from "../public/js/flap.js";
import { ZeroAddress, keccak256, toUtf8Bytes } from "../public/js/ethers.js";

const origin = new URL(process.env.RING_QA_ORIGIN || "http://127.0.0.1:4388");
assert(["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname));
const browser = await chromium.launch({ channel: "chrome", headless: true });
const cases = [
  {
    owner: "0x" + "12".repeat(20),
    handle: "example",
    bps: 10000,
    buy: 300n,
    name: "example",
    ticker: "EXAMPLE",
    lang: "en",
  },
  {
    owner: "0x" + "34".repeat(20),
    handle: "second",
    bps: 2500,
    buy: 400n,
    name: "Community coin",
    ticker: "COMM",
    lang: "zh",
  },
];
const collectors = [];
try {
  for (const c of cases) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    const errors = [],
      signRequests = [];
    let expected,
      collector,
      launchIntent,
      pins = 0;
    const txHash = "0x" + "ab".repeat(32),
      cid = "b" + "a".repeat(55);
    page.on("pageerror", (e) => errors.push(e.message));
    await page.exposeFunction("fixtureRpc", ({ method, params }) => {
      if (method === "eth_accounts" || method === "eth_requestAccounts")
        return [c.owner];
      if (method === "eth_chainId") return "0x38";
      if (method === "eth_call")
        return "0x" + expected.slice(2).padStart(64, "0");
      if (method === "eth_estimateGas") return "0x200000";
      if (method === "eth_gasPrice") return "0x2";
      if (method === "eth_getTransactionReceipt")
        return { status: "0x1", transactionHash: txHash };
      if (method === "eth_sendTransaction") {
        assert.equal(params[0].from.toLowerCase(), c.owner);
        assert.equal(params[0].data, launchIntent.data);
        signRequests.push(method);
        return txHash;
      }
      throw Error("Unexpected fixture method " + method);
    });
    await page.addInitScript(
      ({ lang }) => {
        localStorage.setItem("ring.lang", lang);
        window.ethereum = { request: (q) => window.fixtureRpc(q), on() {} };
      },
      { lang: c.lang },
    );
    await page.route("**/app/t/*", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: "<h1>Confirmed local receipt</h1>",
      }),
    );
    await page.route("**/api/**", async (r) => {
      const req = r.request(),
        key = new URL(req.url()).pathname.slice(5);
      const b = req.method() === "POST" ? req.postDataJSON() : null;
      let data;
      switch (key) {
        case "market":
          return r.fulfill({
            status: 503,
            json: { error: "unavailable in this fixture" },
          });
        case "stocks":
          data = { tokens: [] };
          break;
        case "xmoney/config":
          data = {
            enabled: true,
            preview: false,
            assets: [ZeroAddress],
            thresholdUSDC: 10,
          };
          break;
        case "xmoney/recipient":
          if (b.handle === "missing")
            return r.fulfill({
              status: 404,
              json: { error: "X account not found" },
            });
          assert.equal(b.owner, c.owner);
          assert.equal(b.handle, c.handle);
          assert.equal(b.bps, c.bps);
          assert.equal(b.quote, ZeroAddress);
          expected = b.token;
          collector =
            "0x" +
            keccak256(toUtf8Bytes(b.owner + b.token + b.handle)).slice(-40);
          data = {
            handle: c.handle,
            xid: "1800000000123456789",
            bps: c.bps,
            quote: ZeroAddress,
            collector,
          };
          break;
        case "flap-upload": {
          assert.equal(b.creator, c.owner);
          assert(b.description.includes("@" + c.handle));
          const image = Buffer.from(b.image.split(",")[1], "base64");
          assert.equal(image.toString("ascii", 0, 4), "RIFF");
          assert.equal(image.toString("ascii", 8, 12), "WEBP");
          pins++;
          data = { cid };
          break;
        }
        case "flap-meta":
          data = { description: "fixture" };
          break;
        case "launch-intent": {
          assert.equal(b.from, c.owner);
          assert.equal(b.to.toLowerCase(), PORTAL.toLowerCase());
          const call = portal.parseTransaction({ data: b.data });
          assert.equal(call.name, "newTokenV6");
          const p = call.args[0];
          assert.equal(p.name, c.name);
          assert.equal(p.symbol, c.ticker);
          assert.equal(p.beneficiary.toLowerCase(), collector);
          assert.equal(p.mktBps, BigInt(c.bps));
          assert.equal(p.dividendBps, BigInt(10000 - c.bps));
          assert.equal(p.buyTaxRate, c.buy);
          assert.equal(p.sellTaxRate, 300n);
          assert.equal(p.taxDuration, 365n * 86400n);
          assert.equal(p.quoteAmt, 0n);
          assert.equal(p.quoteToken, ZeroAddress);
          assert.equal(p.meta, cid);
          assert.equal(predicted("tax", p.salt), expected);
          launchIntent = b;
          data = { id: "0x" + "cd".repeat(32), expected };
          break;
        }
        case "xmoney/broadcast":
          data = { ok: true };
          break;
        case "launch-receipt":
          data = { ca: expected, slug: "flap-" + expected };
          break;
        default:
          throw Error("Unexpected API " + key);
      }
      await r.fulfill({ json: data });
    });
    await page.goto(new URL("/app/launch", origin).href);
    const form = page.locator("#xLaunchForm");
    assert.equal(await form.locator("input[required]").count(), 1);
    await form.locator("#advance").click();
    await page.locator("#dialog [data-p]").click();
    await form.locator("#xHandle").fill("bad/name");
    await form.locator("#advance").click();
    await form
      .locator("#launchMsg")
      .filter({ hasText: /username|用户名/ })
      .waitFor();
    assert.equal(pins, 0);
    if (c.lang === "en") {
      await form.locator("#xHandle").fill("@missing");
      await form.locator("#advance").click();
      await form
        .locator("#launchMsg")
        .filter({ hasText: "X account not found" })
        .waitFor({ timeout: 90000 });
      assert.equal(pins, 0);
    }
    await form.locator("#xHandle").fill("@" + c.handle);
    if (c.lang === "zh") {
      await form.locator("summary").click();
      await form.locator("#customName").fill(c.name);
      await form.locator("#customTicker").fill(c.ticker);
      await form.locator("#marketing").fill("25");
      await form.locator("#buy").fill("4");
    }
    await form.locator("#advance").click();
    await page.locator("#dialog[open] #accept").waitFor({ timeout: 90000 });
    const summary = await page.locator("#dialog").innerText();
    assert(summary.includes("@" + c.handle + " · ID 1800000000123456789"));
    assert(summary.includes(c.bps / 100 + "%") && summary.includes(collector));
    assert.equal(pins, 1);
    assert.deepEqual(signRequests, []);
    await page.locator("#dialog [data-close]").click();
    await page.reload();
    await page.locator("#advance").click();
    await page.locator("#dialog[open] #accept").waitFor({ timeout: 90000 });
    assert.equal(pins, 1);
    await page.locator("#dialog #accept").click();
    await page.waitForURL("**/app/t/*");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("ring.flap.x-draft.v1")),
      null,
    );
    assert.deepEqual(signRequests, ["eth_sendTransaction"]);
    assert.deepEqual(errors, []);
    collectors.push(collector);
    await page.close();
  }
  assert.notEqual(collectors[0], collectors[1]);
  console.log(
    "Two independent wallets completed isolated username-only launches in English and Chinese. Defaults, edited terms, account lookup errors, metadata reuse and signed receipt recovery passed.",
  );
} finally {
  await browser.close();
}
