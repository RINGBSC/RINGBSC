import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import {
  Wallet,
  ZeroAddress,
  ZeroHash,
  AbiCoder,
  keccak256,
  parseEther,
  verifyMessage,
  getBytes,
} from "../public/js/ethers.js";
import { PORTAL, portal, predicted } from "../public/js/flap.js";
import { createPayouts, externalAccount } from "../xmoney.mjs";
import { createWorker } from "../payout-worker.mjs";
import { nativeAsset } from "../payout-assets.mjs";
import {
  collectorAbi,
  createCollector,
  inspectFlapLaunch,
  vaultPortal,
  VAULT_PORTAL,
} from "../collector.mjs";

function fixture(factory = false) {
  const seed = randomBytes(32),
    issuer = Wallet.createRandom().address,
    address = Wallet.createRandom().address;
  const settlementWallet = externalAccount(seed, issuer, address).address;
  const cfg = {
    issuer,
    address,
    settlementWallet,
    codeHash: keccak256("0x6012"),
  };
  const salt = "0x" + "23".repeat(32),
    token = predicted("tax", salt),
    hash = "0x" + "ab".repeat(32),
    blockHash = "0x" + "bc".repeat(32);
  const p = {
    name: "Collector QA",
    symbol: "QA",
    meta: "fixture",
    dexThresh: 1,
    salt,
    migratorType: 1,
    quoteToken: ZeroAddress,
    quoteAmt: 0,
    beneficiary: address,
    permitData: "0x",
    extensionID: ZeroHash,
    extensionData: "0x",
    dexId: 0,
    lpFeeProfile: 0,
    buyTaxRate: 300,
    sellTaxRate: 400,
    taxDuration: 1000,
    antiFarmerDuration: 0,
    mktBps: 2500,
    deflationBps: 0,
    dividendBps: 7500,
    lpBps: 0,
    minimumShareBalance: 1,
    dividendToken: ZeroAddress,
    commissionReceiver: ZeroAddress,
    tokenVersion: 6,
    vaultFactory: address,
    vaultData: "0x",
  };
  const tx = {
    hash,
    blockHash,
    from: issuer,
    to: factory ? VAULT_PORTAL : PORTAL,
    input: factory
      ? vaultPortal.encodeFunctionData("newTokenV6WithVault", [p])
      : portal.encodeFunctionData("newTokenV6", [p]),
  };
  const log = (to, abi, event, args) => ({
    address: to,
    ...abi.encodeEventLog(abi.getEvent(event), args),
  });
  const logs = [
    log(PORTAL, portal, "TokenCreated", [
      1n,
      factory ? VAULT_PORTAL : issuer,
      1n,
      token,
      "Collector QA",
      "QA",
      "fixture",
    ]),
  ];
  if (factory)
    logs.push(
      log(VAULT_PORTAL, vaultPortal, "FlapTaxVaultTokenCreated", [
        token,
        address,
        address,
      ]),
    );
  const receipt = {
    transactionHash: hash,
    blockHash,
    blockNumber: "0x5",
    status: "0x1",
    logs,
  };
  return {
    seed,
    issuer,
    address,
    settlementWallet,
    cfg,
    token,
    tx,
    receipt,
    p,
  };
}
test("Off-site launches require final Flap provenance, correct issuer, beneficiary and positive share", () => {
  for (const factory of [false, true]) {
    const f = fixture(factory),
      mode = factory ? "factory" : "direct",
      inspect = () => inspectFlapLaunch(f.cfg, f.tx, f.receipt, mode);
    const r = inspect();
    assert.equal(r.token, f.token.toLowerCase());
    assert.equal(r.bps, 2500);
    assert.throws(() =>
      inspectFlapLaunch(
        { ...f.cfg, issuer: Wallet.createRandom().address },
        f.tx,
        f.receipt,
        mode,
      ),
    );
    assert.throws(() =>
      inspectFlapLaunch(
        { ...f.cfg, address: Wallet.createRandom().address },
        f.tx,
        f.receipt,
        mode,
      ),
    );
    assert.throws(() =>
      inspectFlapLaunch(f.cfg, f.tx, { ...f.receipt, logs: [] }, mode),
    );
    assert.throws(() =>
      inspectFlapLaunch(f.cfg, f.tx, { ...f.receipt, status: "0x0" }, mode),
    );
  }
});
test("The ordinary Flap recipient field requires a finalized launch before the issuer can bind its payee", async () => {
  const f = fixture(),
    db = new DatabaseSync(":memory:");
  const who = { handle: "example", xid: "1900000000123456789" };
  const payouts = createPayouts(db, f.seed, async () => who);
  let finalized = 4;
  const rpc = async (method, params) => {
    if (["eth_call", "eth_getCode", "eth_getBalance"].includes(method))
      assert.notEqual(
        params[1],
        "finalized",
        "BSC state reads must pin a block height",
      );
    if (method === "eth_chainId") return "0x38";
    if (method === "eth_getCode") return "0x6012";
    if (method === "eth_getTransactionByHash") return f.tx;
    if (method === "eth_getTransactionReceipt") return f.receipt;
    if (method === "eth_getBlockByNumber")
      return { number: finalized, hash: f.receipt.blockHash };
    assert.equal(method, "eth_call");
    const { name } = collectorAbi.parseTransaction({ data: params[0].data });
    const values = {
      issuer: f.issuer,
      settlementWallet: f.settlementWallet,
      taxToken: ZeroAddress,
      isQuoteTokenSupported: true,
    };
    return collectorAbi.encodeFunctionResult(name, [values[name]]);
  };
  try {
    const service = createCollector({
      db,
      payouts,
      rpc,
      config: f.cfg,
      live: true,
      identify: async () => who,
    });
    await assert.rejects(service.bind(f.tx.hash, who.handle), /finality/);
    finalized = 9;
    await assert.rejects(
      service.bind(ZeroHash, who.handle),
      /requested launch hash/,
    );
    const binding = await service.bind(f.tx.hash, who.handle);
    const args = collectorAbi.decodeFunctionData(
      "bindAfterLaunch",
      binding.data,
    );
    const digest = keccak256(
      AbiCoder.defaultAbiCoder().encode(
        [
          "string",
          "uint256",
          "address",
          "address",
          "address",
          "string",
          "uint64",
          "bytes32",
        ],
        [
          "ring-flap-binding-v1",
          56,
          f.address,
          f.token,
          ZeroAddress,
          who.handle,
          who.xid,
          f.tx.hash,
        ],
      ),
    );
    assert.equal(String(args.xid), who.xid);
    assert.equal(binding.bps, 2500);
    assert.equal(
      verifyMessage(getBytes(digest), { v: args.v, r: args.r, s: args.s }),
      f.settlementWallet,
    );
    assert.equal(service.info().route, null);
  } finally {
    db.close();
  }
});
test("A public BSC settlement can fund a Base sale while the keeper holds zero BNB", async () => {
  const f = fixture(),
    db = new DatabaseSync(":memory:");
  const who = { handle: "example", xid: "42" };
  const payouts = createPayouts(db, f.seed, async () => who);
  const row = {
    ...who,
    token: f.token,
    bps: 2500,
    owner: f.issuer,
    externalVault: f.address,
    collector: f.settlementWallet,
    quote: ZeroAddress,
  };
  let now = 1,
    usdc = 0n;
  const signed = [];
  const network = {
    balances: async () => ({ bnb: 0n, gas: 10n, usdc, source: 0n }),
    identify: async () => who,
    sourceGasFloor: async () => 5n,
    baseGasFloor: async () => 5n,
    vaultSettlement: async () =>
      assert.fail("The keeper cannot relay BSC with zero BNB"),
    prepareSale: async (amount, handle) => {
      assert.equal(amount, 14000000n);
      assert.equal(handle, who.handle);
      return [
        { chainId: 8453, data: "0x01" },
        { chainId: 8453, data: "0x02" },
      ];
    },
    sign: async (account, tx) => {
      assert.equal(account.address, f.settlementWallet);
      signed.push(tx);
      return { raw: "0x01", hash: ZeroHash };
    },
  };
  try {
    const worker = createWorker(db, payouts, network, () => now);
    await worker.tick(row);
    assert.deepEqual(signed, []);
    usdc = 14000000n;
    now += 61000;
    await worker.tick(row);
    await worker.tick(row);
    assert.deepEqual(signed, [{ chainId: 8453, data: "0x01" }]);
  } finally {
    db.close();
  }
});
test("An external Flap route survives restart; any caller gets the same bounded quote for the verified X payee", async () => {
  const f = fixture(true),
    db = new DatabaseSync(":memory:"),
    coder = AbiCoder.defaultAbiCoder();
  db.exec(
    "CREATE TABLE launches(token TEXT PRIMARY KEY,data TEXT); CREATE TABLE intents(id TEXT PRIMARY KEY,sender TEXT)",
  );
  const deposit = Wallet.createRandom().address,
    who = { handle: "ring_test", xid: "42" };
  let nonce = 0n,
    gas = 5n,
    bridgeState = "PENDING",
    available = parseEther("0.05"),
    quoteCalls = 0,
    currentId = "42";
  const identify = async () => ({ ...who, xid: currentId });
  const payouts = createPayouts(db, f.seed, identify);
  const rpc = async (method, params) => {
    if (["eth_call", "eth_getCode", "eth_getBalance"].includes(method))
      assert.notEqual(
        params[1],
        "finalized",
        "BSC state reads must pin a block height",
      );
    if (method === "eth_chainId") return "0x38";
    if (method === "eth_getCode") return "0x6012";
    if (method === "eth_getTransactionByHash") return f.tx;
    if (method === "eth_getTransactionReceipt") return f.receipt;
    if (method === "eth_getBlockByNumber")
      return { number: "0x9", hash: f.receipt.blockHash, transactions: [f.tx] };
    if (method === "eth_getBalance") return "0x" + available.toString(16);
    assert.equal(method, "eth_call");
    const parsed = collectorAbi.parseTransaction({ data: params[0].data });
    const values = {
      issuer: f.issuer,
      settlementWallet: f.settlementWallet,
      taxToken: f.token,
      vaultQuoteToken: ZeroAddress,
      xHandle: who.handle,
      xUserId: 42n,
      bindingBlock: 5n,
      directLaunchHash: ZeroHash,
      nonce,
      isQuoteTokenSupported: true,
    };
    if (parsed.name === "routeHash")
      return collectorAbi.encodeFunctionResult("routeHash", [
        keccak256(
          coder.encode(
            [
              "string",
              "uint256",
              "address",
              "address",
              "address",
              "uint64",
              "address",
              "tuple(uint256,address,uint256,uint256,uint64,uint8)",
            ],
            [
              "ring-flap-route-v1",
              56,
              f.address,
              f.token,
              ZeroAddress,
              42n,
              f.settlementWallet,
              parsed.args[0],
            ],
          ),
        ),
      ]);
    return collectorAbi.encodeFunctionResult(parsed.name, [
      values[parsed.name],
    ]);
  };
  const network = {
    balances: async () => ({ gas }),
    baseGasFloor: async () => 5n,
    bridgeStatus: async () => bridgeState,
  };
  const quote = async (address, n, kind, dry, origin, refund) => {
    assert.equal(address, f.settlementWallet);
    assert.equal(refund, f.address);
    if (!dry) quoteCalls++;
    return {
      kind,
      deposit,
      amount: String(n),
      minOut: kind === "gas" ? "5000000000000" : "16000000",
      usd: 16,
      deadline: Date.now() + 1000000,
    };
  };
  const start = () =>
    createCollector({
      db,
      payouts,
      rpc,
      config: f.cfg,
      live: true,
      network,
      identify,
      listAssets: async () => [nativeAsset],
      quote,
    });
  const service = start();
  assert.equal(payouts.active().length, 0);
  const row = await service.sync();
  assert.equal(row.bps, 2500);
  assert.equal(payouts.derive(row).address, f.settlementWallet);
  assert.equal(payouts.status(f.token).externalVault, f.address.toLowerCase());
  const first = await service.nextQuote();
  assert.equal(first.kind, "Base USDC");
  assert.equal(first.amount, String(available));
  const decoded = collectorAbi.decodeFunctionData("settle", first.data);
  const routeHash = collectorAbi.decodeFunctionResult(
    "routeHash",
    await rpc("eth_call", [
      { data: collectorAbi.encodeFunctionData("routeHash", [decoded[0]]) },
    ]),
  )[0];
  assert.equal(
    verifyMessage(getBytes(routeHash), {
      v: decoded[1],
      r: decoded[2],
      s: decoded[3],
    }),
    f.settlementWallet,
  );
  assert.equal((await start().nextQuote()).data, first.data);
  assert.equal(quoteCalls, 1);
  nonce++;
  gas = 0n;
  await assert.rejects(service.nextQuote(), /previous bridge/);
  bridgeState = "SUCCESS";
  const gasQuote = await service.nextQuote();
  assert.equal(gasQuote.kind, "Base ETH");
  assert(BigInt(gasQuote.amount) < available);
  assert.equal(quoteCalls, 2);
  currentId = "43";
  await assert.rejects(service.nextQuote(), /username changed/);
  assert.equal(payouts.active().length, 1);
  db.close();
});
