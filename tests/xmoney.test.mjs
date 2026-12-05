import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  decodeFunctionData,
  encodeFunctionData,
  erc20Abi,
  zeroAddress,
  keccak256 as hashBytes,
} from "viem";
import { createPeer, getContracts } from "@zkp2p/sdk";
import { createPayouts, fmtHandle, lookupX } from "../xmoney.mjs";
import { createWorker, provenCents } from "../payout-worker.mjs";
import { payoutNetwork, validatePeerPlan, USDC } from "../payout-network.mjs";
import { createFlapStore } from "../flap-store.mjs";
import { portal, PORTAL, predicted } from "../public/js/flap.js";

const owner = "0x1111111111111111111111111111111111111111",
  token = "0x2222222222222222222222222222222222227777";
const seed = Buffer.alloc(32, 17),
  lookup = async (handle) => ({ handle: fmtHandle(handle), xid: "9966" });
const id = "0x" + "5".repeat(64),
  txid = "0x" + "7".repeat(64);
function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE intents(id TEXT PRIMARY KEY,sender TEXT);CREATE TABLE launches(token TEXT PRIMARY KEY,data TEXT)",
  );
  const payouts = createPayouts(db, seed, lookup);
  return { db, payouts };
}
async function route() {
  const { db, payouts } = fixture();
  const reserved = await payouts.reserve({
    owner,
    token,
    bps: 2500,
    handle: "@ALICE",
  });
  const p = {
    tokenVersion: 6,
    quoteToken: zeroAddress,
    mktBps: 2500n,
    beneficiary: reserved.collector,
  };
  const row = payouts.verify(reserved, owner, token, {
    name: "newTokenV6",
    args: [p],
  });
  payouts.remember(row, id, 100);
  db.prepare("INSERT INTO intents VALUES(?,?)").run(id, owner);
  return { db, payouts, row, reserved, p };
}
test("collector commits to immutable recipient, token, creator and exact tax share", async () => {
  const { db, payouts, row, reserved, p } = await route();
  assert.equal(row.handle, "alice");
  assert.equal(payouts.active().length, 0);
  for (const change of [{ xid: "777" }, { handle: "other" }, { bps: 2600 }])
    assert.throws(() =>
      payouts.verify({ ...reserved, ...change }, owner, token, {
        name: "newTokenV6",
        args: [p],
      }),
    );
  for (const change of [
    { beneficiary: owner },
    { mktBps: 2501 },
    { quoteToken: owner },
  ])
    assert.throws(() =>
      payouts.verify(reserved, owner, token, {
        name: "newTokenV6",
        args: [{ ...p, ...change }],
      }),
    );
  assert.throws(() =>
    payouts.verify(reserved, owner, token, { name: "newTokenV7", args: [p] }),
  );
  assert.throws(() => createPayouts(db, Buffer.alloc(32, 25), lookup));
  db.prepare("INSERT INTO launches VALUES(?,?)").run(
    token,
    JSON.stringify({ launchIntent: "other" }),
  );
  assert.equal(payouts.status(token), null);
  db.prepare("UPDATE launches SET data=?").run(
    JSON.stringify({ launchIntent: id }),
  );
  assert.equal(payouts.active().length, 1);
  assert.equal(payouts.status(token).paidCents, 0);
  assert.equal(payouts.verify(null, owner, token, {}), null);
  await assert.rejects(
    payouts.reserve({ owner, token, bps: 0, handle: "alice" }),
  );
  assert.throws(() => fmtHandle("bad/x"));
});
test("Peer plans authorize exactly the allocated USDC on Base", () => {
  const amount = 10000000n;
  const txs = [
    {
      to: USDC,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: "approve",
        args: [owner, amount],
      }),
      chainId: 8453,
      value: 0n,
    },
    { to: owner, data: "0x01020304", chainId: 8453, value: 0n },
  ];
  const steps = [{ kind: "approve" }, { kind: "createDeposit" }];
  assert.throws(() => validatePeerPlan({ txs, steps }, amount));
  assert.throws(() => validatePeerPlan({ txs, steps }, amount - 1n));
  assert.throws(() =>
    validatePeerPlan(
      { txs: [txs[0], { ...txs[1], chainId: 56 }], steps },
      amount,
    ),
  );
  assert(
    createPeer({ environment: "production" })
      .sell.capabilities()
      .platforms.some(
        (p) => p.platform === "xmoney" && p.currencies.includes("USD"),
      ),
  );
});
test("public X account resolution preserves the immutable ID and differentiates outages", async (t) => {
  const previous = process.env.RING_X_BEARER;
  delete process.env.RING_X_BEARER;
  try {
    let calls = 0;
    const f = t.mock.method(globalThis, "fetch", async (url, options) => {
      assert.match(url, /\/alice$/);
      assert(options.headers["User-Agent"]);
      if (++calls === 1) return new Response(null, { status: 404 });
      return Response.json({ user: { screen_name: "Alice", id: "9966" } });
    });
    assert.deepEqual(await lookupX("@ALICE"), { handle: "alice", xid: "9966" });
    f.mock.mockImplementation(async () => new Response(null, { status: 503 }));
    await assert.rejects(lookupX("alice"), { status: 503 });
    f.mock.mockImplementation(async () => new Response(null, { status: 404 }));
    await assert.rejects(lookupX("alice"), {
      status: 404,
      code: "X_NOT_FOUND",
    });
  } finally {
    if (previous !== undefined) process.env.RING_X_BEARER = previous;
  }
});
test("a BEP-20 payout binds the quote contract, sends exact tokens and waits for BNB gas", async () => {
  const { db, payouts } = fixture(),
    quote = "0x55d398326f99059ff775485246999027b3197955";
  const info = {
    owner,
    token,
    bps: 2500,
    handle: "alice",
    xid: "9966",
    quote,
    asset: "nep141:bnb-" + quote + ".omdep.near",
    symbol: "USDT",
    decimals: 18,
  };
  const beneficiary = payouts.derive(info).address;
  const args = [
    { tokenVersion: 6, quoteToken: quote, mktBps: 2500, beneficiary },
  ];
  const row = payouts.verify(info, owner, token, { name: "newTokenV6", args });
  payouts.remember(row, id, 100);
  db.prepare("INSERT INTO intents VALUES(?,?)").run(id, owner);
  db.prepare("INSERT INTO launches VALUES(?,?)").run(
    token,
    JSON.stringify({ launchIntent: id }),
  );
  assert.equal(payouts.derive(payouts.active()[0]).address, beneficiary);
  const tx = payoutNetwork().bridgeTx(row, {
    deposit: owner,
    amount: "100005",
  });
  assert.equal(tx.to, quote);
  assert.deepEqual(decodeFunctionData({ abi: erc20Abi, data: tx.data }), {
    functionName: "transfer",
    args: [owner, 100005n],
  });
  const network = {
    balances: async () => ({ bnb: 0n, gas: 0n, usdc: 0n, source: 10n ** 20n }),
    identify: lookup,
    sourceGasFloor: async () => 100n,
  };
  const worker = createWorker(db, payouts, network);
  await worker.tick(row);
  assert.equal(payouts.status(token).note, "source_gas");
  assert.equal(payouts.status(token).assetBalance, String(10n ** 20n));
});
test("restarts, uncertain broadcasts, bridge settlement, partial fills and duplicate proofs", async () => {
  const { db, payouts, row } = await route();
  db.prepare("INSERT INTO launches VALUES(?,?)").run(
    token,
    JSON.stringify({ launchIntent: id }),
  );
  let now = 1,
    bridged = false,
    n = 0;
  const sent = new Set(),
    confirmed = new Set();
  const network = {
    identify: lookup,
    async balances() {
      return {
        bnb: bridged ? 0n : 10n ** 17n,
        usdc: bridged ? 12000000n : 0n,
        gas: 10n ** 15n,
      };
    },
    async baseGasFloor() {
      return 1n;
    },
    async prepareBridge() {
      return { kind: "cash", deposit: owner, amount: "40000", deadline: 1e10 };
    },
    async sign(account, tx) {
      assert.equal(account.address, row.collector);
      const raw = "0x" + (++n).toString(16).padStart(2, "0");
      return { raw, hash: hashBytes(raw) };
    },
    async receipt(tx) {
      return confirmed.has(tx.hash)
        ? { transactionHash: tx.hash, status: "success" }
        : null;
    },
    async submit(tx) {
      sent.add(tx.hash);
      throw Error("response lost after broadcast");
    },
    bridgeTx(row, q) {
      return { chainId: 56, to: q.deposit, value: q.amount };
    },
    async bridgeStatus() {
      bridged = true;
      return "SUCCESS";
    },
    async prepareSale(amount, handle) {
      assert.equal(handle, "alice");
      assert.equal(amount, 12000000n);
      return [
        { chainId: 8453, to: USDC, value: "0" },
        { chainId: 8453, to: owner, value: "0" },
      ];
    },
    depositId() {
      return "escrow_1";
    },
  };
  const tick = async () => {
    now += 200000;
    return createWorker(db, payouts, network, () => now).tick(row);
  };
  for (const op of ["bridge", "approve", "deposit"]) {
    if (op !== "deposit") await tick();
    await tick(); // signed but never submitted
    await assert.rejects(tick(), /response lost/);
    await assert.rejects(tick(), /response lost/);
    const digest = [...sent].at(-1);
    confirmed.add(digest);
    await tick(); // observe same hash after a restart
    if (op === "bridge") await tick();
  }
  assert.equal(n, 3);
  assert.equal(sent.size, 3);
  const snapshot = payouts.status(token);
  assert.equal(snapshot.orders.length, 1);
  assert.equal(snapshot.paidCents, 0);
  assert.equal(snapshot.orders[0].state, "awaiting-buyer");
  const fill = {
    intentHash: id,
    fulfilledAt: 123,
    paymentId: "verified-1",
    fiatPaid: 2.51,
    paidCurrency: "USD",
  };
  const stored = db.prepare("SELECT * FROM xmoney_orders").get();
  network.order = async () => ({
    depositId: stored.id,
    totalAmount: 12000000n,
    state: "matched",
    fills: [fill, fill, { ...fill, fulfilledAt: null, fiatPaid: 64 }],
  });
  const worker = createWorker(db, payouts, network, () => now);
  await worker.observeOrder(stored, row);
  await worker.observeOrder(stored, row);
  assert.equal(payouts.status(token).paidCents, 251);
  network.order = async () => ({
    depositId: stored.id,
    totalAmount: 12000000n,
    state: "delivered",
    fills: [fill, { ...fill, paymentId: "verified-2", fiatPaid: 9.49 }],
  });
  await worker.observeOrder(stored, row);
  assert.equal(payouts.status(token).paidCents, 1200);
  assert.equal(provenCents({ fills: [{ fiatOwed: 55 }] }), 0);
});
test("renamed recipient holds funds, and ordinary drafts cannot activate the worker", async () => {
  const { db, payouts, row } = await route();
  const net = {
    balances: async () => ({ bnb: 10n ** 18n, usdc: 0n, gas: 0n }),
    identify: async () => ({ xid: "different" }),
    sign: () => assert.fail(),
  };
  const w = createWorker(db, payouts, net);
  await w.run();
  assert.equal(db.prepare("SELECT COUNT(*) n FROM xmoney_workers").get().n, 0);
  await w.tick(row);
  assert.equal(
    db.prepare("SELECT note FROM xmoney_workers").get().note,
    "identity",
  );
});
test("Flap intent persists only the collector encoded by the creator and activates after its confirmed receipt", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "ring-xmoney-test-"));
  const old = process.env.RING_STATE_DIR;
  process.env.RING_STATE_DIR = dir;
  let encoded,
    transactionLog,
    head = 100;
  const remote = async (url, payload) => {
    if (payload.method === "eth_blockNumber")
      return { result: "0x" + head.toString(16) };
    if (payload.method === "eth_getTransactionByHash")
      return {
        result: { to: PORTAL, from: owner, input: encoded, value: "0x0" },
      };
    if (payload.method === "eth_getTransactionReceipt")
      return {
        result: {
          status: "0x1",
          blockNumber: "0x65",
          blockHash: txid,
          logs: [transactionLog],
        },
      };
    if (payload.method === "eth_call") {
      const data = payload.params[0].data;
      if (data.startsWith(portal.getFunction("getTokenV8Safe").selector))
        return {
          result: portal.encodeFunctionResult("getTokenV8Safe", [
            [
              1,
              0,
              0,
              0,
              6,
              0,
              0,
              0,
              0,
              zeroAddress,
              false,
              "0x" + "0".repeat(64),
              300,
              300,
              zeroAddress,
              0,
              0,
              0,
            ],
          ]),
        };
      const { erc } = await import("../public/js/flap.js");
      const method = erc.getFunction(data.slice(0, 10)).name;
      return {
        result: erc.encodeFunctionResult(method, [
          method === "totalSupply" ? 0n : "Test",
        ]),
      };
    }
    throw Error(payload.method);
  };
  let store;
  try {
    store = createFlapStore(
      dir,
      remote,
      (ok, msg) => {
        if (!ok) throw Error(msg);
      },
      (db) => createPayouts(db, seed, lookup),
    );
    const salt = "0x" + "0".repeat(64),
      ca = predicted("tax", salt);
    const row = { owner, token: ca, handle: "alice", xid: "9966", bps: 2500 };
    const recipient = { ...row, collector: store.payouts.derive(row).address };
    const args = [
      "Test",
      "T",
      "Qm" + "a".repeat(44),
      1,
      salt,
      1,
      zeroAddress,
      0,
      recipient.collector,
      "0x",
      "0x" + "0".repeat(64),
      "0x",
      0,
      0,
      300,
      300,
      86400,
      0,
      2500,
      0,
      7500,
      0,
      10000,
      zeroAddress,
      zeroAddress,
      6,
    ];
    encoded = portal.encodeFunctionData("newTokenV6", [args]);
    const input = {
      from: owner,
      to: PORTAL,
      chainId: 56,
      value: "0",
      data: encoded,
      xMoney: recipient,
    };
    await assert.rejects(
      store.intent({ ...input, xMoney: { ...recipient, bps: 9999 } }),
    );
    const { id: intent } = await store.intent(input);
    assert.equal(store.payouts.active().length, 0);
    transactionLog = {
      address: PORTAL,
      ...portal.encodeEventLog("TokenCreated", [
        1234,
        owner,
        1,
        ca,
        "Test",
        "T",
        args[2],
      ]),
    };
    head = 102;
    await assert.rejects(
      store.register({ id: intent, hash: txid }, null),
      /three/,
    );
    head = 113;
    await store.register({ id: intent, hash: txid }, null);
    await store.register({ id: intent, hash: txid }, null);
    assert.equal(store.payouts.active().length, 1);
    assert.equal(store.payouts.status(ca).collector, recipient.collector);
  } finally {
    store?.db.close();
    if (old === undefined) delete process.env.RING_STATE_DIR;
    else process.env.RING_STATE_DIR = old;
    rmSync(dir, { recursive: true, force: true });
  }
});
test("pinned Peer SDK builds a real X Money USD sale from a fixture payee registration without a signer", async (t) => {
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    requests.push({ url: String(url), body: JSON.parse(options.body) });
    assert(String(url).startsWith("https://fixture.invalid/"));
    return Response.json({
      success: true,
      message: "ok",
      statusCode: 200,
      responseObject: { hashedOnchainId: id },
    });
  });
  const peer = createPeer({
    environment: "production",
    curatorUrl: "https://fixture.invalid",
  });
  const plan = await peer.sell.prepare({
    amount: 10_000_000n,
    receive: { platform: "xmoney", currency: "USD", payee: "@ring_test" },
  });
  assert.equal(plan.register.hashedOnchainIds[0], id);
  assert.equal(validatePeerPlan(plan, 10_000_000n).length, 2);
  assert.throws(() => validatePeerPlan(plan, 10_000_001n));
  const escrow = getContracts(8453).abis.escrowV2;
  const deposit = decodeFunctionData({ abi: escrow, data: plan.txs[1].data })
    .args[0];
  for (const wrong of [
    { token: owner },
    { delegate: owner },
    { amount: 1n },
    { paymentMethods: [id] },
  ]) {
    const data = encodeFunctionData({
      abi: escrow,
      functionName: "createDeposit",
      args: [{ ...deposit, ...wrong }],
    });
    assert.throws(() =>
      validatePeerPlan(
        { ...plan, txs: [plan.txs[0], { ...plan.txs[1], data }] },
        10_000_000n,
      ),
    );
  }
  assert.throws(() =>
    validatePeerPlan(
      { ...plan, register: { hashedOnchainIds: [txid] } },
      10_000_000n,
    ),
  );
  assert.match(JSON.stringify(requests), /xmoney/i);
  assert.match(JSON.stringify(requests), /ring_test/);
});
