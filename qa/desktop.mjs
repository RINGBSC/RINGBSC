import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { portal, predicted } from "../public/js/flap.js";

const origin = new URL(process.env.RING_QA_ORIGIN || "http://127.0.0.1:4388");
assert(
  ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname),
  "Use a local Ring preview for this fixture",
);
const issuer = "0x1111111111111111111111111111111111111111";
const collector = "0x2222222222222222222222222222222222222222";
const zero = "0x" + "0".repeat(40);
const hash = "0x" + "3".repeat(64);
let expected, payout;
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  const errors = [],
    writes = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.exposeFunction("fixtureWallet", ({ method }) => {
    switch (method) {
      case "eth_accounts":
      case "eth_requestAccounts":
        return [issuer];
      case "eth_chainId":
        return "0x38";
      case "eth_call":
        return "0x" + expected.slice(2).padStart(64, "0");
      case "eth_estimateGas":
        return "0x5208";
      case "eth_gasPrice":
        return "0x3b9aca00";
      default:
        writes.push(method);
        throw Error("Fixture wallet only supports read calls");
    }
  });
  await page.addInitScript(() => {
    localStorage.setItem("ring.lang", "zh");
    localStorage.setItem("ring.wallet", "injected");
    window.ethereum = { request: (q) => window.fixtureWallet(q), on() {} };
  });
  await page.route("**/api/**", async (route) => {
    const name = new URL(route.request().url()).pathname.slice(5);
    const input =
      route.request().method() === "POST" ? route.request().postDataJSON() : {};
    let data;
    switch (name) {
      case "market":
        data = { coins: [], project: null, ringCount: 0, projectAddress: "" };
        break;
      case "stocks":
        data = { tokens: [] };
        break;
      case "quote-asset":
        data = { quote: "BNB", quoteDecimals: 18, quoteAddress: zero };
        break;
      case "flap-meta":
        data = { description: "Desktop fixture" };
        break;
      case "xmoney/config":
        data = {
          enabled: true,
          preview: false,
          assets: [zero],
          thresholdUSDC: 10,
          gasReserveWei: "100000000000000",
        };
        break;
      case "xmoney/recipient":
        assert.equal(input.handle, "alice");
        assert.equal(input.bps, 2500);
        expected = input.token;
        payout = { ...input, collector, xid: "9966" };
        data = payout;
        break;
      case "launch-intent": {
        const tx = portal.parseTransaction({ data: input.data });
        assert.equal(tx.name, "newTokenV6");
        assert.equal(tx.args[0].mktBps, 2500n);
        assert.equal(tx.args[0].beneficiary.toLowerCase(), collector);
        assert.equal(
          predicted("tax", tx.args[0].salt).toLowerCase(),
          expected.toLowerCase(),
        );
        assert.equal(input.xMoney.xid, "9966");
        data = { id: hash, expected };
        break;
      }
      case "asset":
        data = {
          ca: expected,
          slug: "flap-" + expected,
          origin: "ring",
          name: "Ring QA",
          symbol: "QA",
          quote: "BNB",
          quoteAddress: zero,
          quoteDecimals: 18,
          status: 1,
          price: 0.01,
          xMoney: payout,
        };
        break;
      case "xmoney/status":
        data = { payout };
        break;
      case "observations":
      case "flap-history":
        data = { rows: [] };
        break;
      case "flap-quote":
        data = { amount: "1000000" };
        break;
      default:
        throw Error("Unexpected API call in desktop fixture: " + name);
    }
    await route.fulfill({ json: data });
  });
  await page.goto(new URL("/app/launch?mode=custom", origin).href);
  await page.locator("#name").fill("Ring fixture");
  await page.locator("#symbol").fill("QA");
  await page.locator("summary").first().click();
  await page.locator("#cid").fill("Qm" + "a".repeat(44));
  await page.locator("#advance").click();
  await page.locator("[data-kind=tax]").click();
  await page.locator("#beneficiaryMode").selectOption("xmoney");
  await page.locator("#marketing").fill("25");
  await page.locator("#xHandle").fill("bad/name");
  await page.locator("#advance").click();
  assert.match(await page.locator("#launchMsg").innerText(), /用户名/);
  assert.equal(await page.locator("#holders").inputValue(), "75");
  await page.locator("#xHandle").fill("@Alice");
  await page.locator("#advance").click();
  await page.locator("#first").fill("0");
  await page.locator("#advance").click();
  await page.reload();
  await page.locator("#advance").click();
  await page.locator("dialog[open] #accept").waitFor({ timeout: 90000 });
  const review = await page.locator("dialog").innerText();
  assert(
    review.includes("@alice · ID 9966") &&
      review.includes("25%") &&
      review.includes(collector),
  );
  await page.locator("[data-close]").click();
  Object.assign(payout, {
    quote: zero,
    paidCents: 251,
    assetBalance: "120000000000000000",
    balanceWei: "120000000000000000",
    baseUSDC: "12000000",
    decimals: 18,
    symbol: "BNB",
    stage: "idle",
    note: "",
    thresholdUSDC: 10,
    orders: [
      { id: "fixture", state: "awaiting-buyer", paid_cents: 0, tx: hash },
    ],
  });
  await page.goto(new URL("/app/t/" + expected, origin).href);
  await page.locator("[data-dtab=xmoney]").click();
  const pane = await page.locator("#detailPane").innerText();
  assert(
    pane.includes("@alice") &&
      pane.includes("$2.51") &&
      pane.includes("等待买家") &&
      pane.includes("12 USDC"),
  );
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log(
    "Desktop draft, Flap calldata, wallet review and X Money receipt display passed.",
  );
} finally {
  await browser.close();
}
