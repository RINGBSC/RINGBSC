import { createHmac, createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { privateKeyToAccount } from "viem/accounts";
import { isAddress, zeroAddress } from "viem";
import { nativeAsset, payoutAssets, GAS_RESERVE } from "./payout-assets.mjs";

export const MIN_USDC = 10_000_000n;
export const fmtHandle = (value) => {
  const handle = String(value ?? "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase();
  if (!/^[a-z0-9_]{1,15}$/.test(handle))
    throw new Error("Invalid X username / X 用户名无效");
  return handle;
};
export function loadPayoutSeed(file) {
  if (!file) return null;
  if ((statSync(file).mode & 0o077) !== 0)
    throw new Error("Restrict the payout seed file to its owner");
  const hex = readFileSync(file, "utf8").trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("Invalid payout seed");
  return Buffer.from(hex, "hex");
}
export async function lookupX(handle) {
  const name = fmtHandle(handle);
  const bearer = process.env.RING_X_BEARER;
  const endpoints = bearer
    ? ["https://api.x.com/2/users/by/username/"]
    : ["https://api.fxtwitter.com/2/profile/", "https://api.fxtwitter.com/"];
  const headers = {
    "User-Agent": "Ring/1.0 (+https://ringbsc.fun)",
    Accept: "application/json",
  };
  if (bearer) headers.Authorization = "Bearer " + bearer;
  let missing = 0;
  for (const endpoint of endpoints) {
    const response = await fetch(endpoint + name, {
      signal: AbortSignal.timeout(6500),
      headers,
    }).catch(() => null);
    if (!response) continue;
    if (response.status === 404) {
      missing++;
      continue;
    }
    if (!response.ok) continue;
    const result = await response.json().catch(() => null);
    if (
      bearer &&
      result?.errors?.some((e) => e.type?.endsWith("/resource-not-found"))
    ) {
      missing++;
      continue;
    }
    const id = bearer ? result?.data?.id : result?.user?.id;
    const username = bearer
      ? result?.data?.username
      : result?.user?.screen_name;
    if (
      typeof id === "string" &&
      /^\d{1,20}$/.test(id) &&
      username?.toLowerCase() === name
    )
      return { handle: name, xid: id };
  }
  if (missing === endpoints.length)
    throw Object.assign(Error("X account not found / 未找到 X 账号"), {
      status: 404,
      code: "X_NOT_FOUND",
    });
  throw Object.assign(
    Error("X lookup unavailable / X 账号查询暂不可用，请重试"),
    { status: 503 },
  );
}
const keyFor = (seed, row) => {
  const message = JSON.stringify([
    "ring-xmoney-v1",
    56,
    row.owner.toLowerCase(),
    row.token.toLowerCase(),
    row.xid,
    row.handle,
    row.bps,
    row.quote,
    row.asset,
    row.decimals,
    row.symbol,
  ]);
  return "0x" + createHmac("sha256", seed).update(message).digest("hex");
};
const bad = (message) => {
  throw Object.assign(new Error(message), { status: 400 });
};
export function externalAccount(seed, issuer, vault) {
  if (!seed || !isAddress(issuer) || !isAddress(vault))
    throw Error("Invalid external collector identity");
  const domain = JSON.stringify([
    "ring-flap-collector-v1",
    56,
    issuer.toLowerCase(),
    vault.toLowerCase(),
  ]);
  return privateKeyToAccount(
    "0x" + createHmac("sha256", seed).update(domain).digest("hex"),
  );
}
export function createPayouts(db, seed, lookup = lookupX) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS xmoney_meta (id INTEGER PRIMARY KEY CHECK (id=1), fingerprint TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS xmoney_routes (
      intent TEXT PRIMARY KEY, owner TEXT NOT NULL, token TEXT NOT NULL, collector TEXT NOT NULL, handle TEXT NOT NULL,
      xid TEXT NOT NULL, bps INTEGER NOT NULL, scan_block INTEGER NOT NULL, broadcast TEXT, next_scan INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS xmoney_token ON xmoney_routes(token);
    CREATE TABLE IF NOT EXISTS xmoney_workers (
      collector TEXT PRIMARY KEY, stage TEXT NOT NULL DEFAULT 'idle', job TEXT NOT NULL DEFAULT '{}',
      next_run INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', bnb TEXT, usdc TEXT, observed INTEGER);
    CREATE TABLE IF NOT EXISTS xmoney_orders (
      id TEXT PRIMARY KEY, collector TEXT NOT NULL, amount TEXT NOT NULL, state TEXT NOT NULL,
      paid_cents INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL, tx TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS xmoney_orders_receiver ON xmoney_orders(collector);
    CREATE TABLE IF NOT EXISTS xmoney_flap_collector (
      token TEXT PRIMARY KEY, externalVault TEXT NOT NULL UNIQUE, owner TEXT NOT NULL, collector TEXT NOT NULL UNIQUE,
      handle TEXT NOT NULL, xid TEXT NOT NULL, bps INTEGER NOT NULL, quote TEXT NOT NULL, asset TEXT NOT NULL,
      symbol TEXT NOT NULL, decimals INTEGER NOT NULL, launchHash TEXT NOT NULL, blockHash TEXT NOT NULL);
  `);
  for (const [table, cols] of [
    [
      "xmoney_routes",
      {
        quote: "TEXT NOT NULL DEFAULT '" + zeroAddress + "'",
        asset: "TEXT NOT NULL DEFAULT 'nep141:bnb.omdep.near'",
        symbol: "TEXT NOT NULL DEFAULT 'BNB'",
        decimals: "INTEGER NOT NULL DEFAULT 18",
      },
    ],
    ["xmoney_workers", { asset_balance: "TEXT" }],
    ["xmoney_orders", { reconciled: "INTEGER NOT NULL DEFAULT 0" }],
  ]) {
    const existing = new Set(
      db
        .prepare("PRAGMA table_info(" + table + ")")
        .all()
        .map((c) => c.name),
    );
    for (const [col, spec] of Object.entries(cols))
      if (!existing.has(col))
        db.exec("ALTER TABLE " + table + " ADD COLUMN " + col + " " + spec);
  }
  if (seed) {
    const fingerprint = createHash("sha256").update(seed).digest("hex");
    db.prepare("INSERT OR IGNORE INTO xmoney_meta VALUES(1,?)").run(
      fingerprint,
    );
    if (
      db.prepare("SELECT fingerprint FROM xmoney_meta").get().fingerprint !==
      fingerprint
    )
      throw Error("Restore the original Ring payout seed before starting");
  }
  const config = {
    enabled: Boolean(seed),
    thresholdUSDC: Number(MIN_USDC / 1000000n),
    gasReserveWei: String(GAS_RESERVE),
  };
  function derive(row) {
    if (!seed)
      throw Object.assign(
        Error("X Money settlements are offline / X Money 结算暂不可用"),
        { status: 503 },
      );
    if (
      !isAddress(row.owner) ||
      !isAddress(row.token) ||
      !Number.isSafeInteger(row.bps) ||
      row.bps <= 0 ||
      row.bps > 10000 ||
      !/^\d{1,20}$/.test(row.xid) ||
      fmtHandle(row.handle) !== row.handle
    )
      bad("Invalid X Money recipient or share / 收款人或分成无效");
    if (row.externalVault)
      return externalAccount(seed, row.owner, row.externalVault);
    return privateKeyToAccount(keyFor(seed, { ...nativeAsset, ...row }));
  }
  async function reserve(input) {
    if (!config.enabled) bad("X Money settlements are offline");
    if (
      !isAddress(input.owner) ||
      !isAddress(input.token) ||
      !input.token.toLowerCase().endsWith("7777") ||
      !Number.isSafeInteger(input.bps) ||
      input.bps < 1 ||
      input.bps > 10000
    )
      bad("Invalid payout plan");
    const quote = String(input.quote || zeroAddress).toLowerCase();
    const supported =
      quote === zeroAddress
        ? nativeAsset
        : (await payoutAssets()).find((a) => a.quote === quote);
    if (!supported)
      bad("No settlement route for this quote asset / 该报价资产暂无结算路线");
    const identity = await lookup(input.handle);
    const row = {
      owner: input.owner,
      token: input.token,
      bps: input.bps,
      ...supported,
      ...identity,
    };
    return {
      ...identity,
      ...supported,
      collector: derive(row).address,
      bps: row.bps,
    };
  }
  function verify(input, owner, token, decoded) {
    if (!input) return null;
    const row = {
      quote: String(input.quote || zeroAddress).toLowerCase(),
      asset: input.asset || nativeAsset.asset,
      symbol: input.symbol || "BNB",
      decimals: input.decimals ?? 18,
      owner: owner.toLowerCase(),
      token: token.toLowerCase(),
      handle: fmtHandle(input.handle),
      xid: String(input.xid),
      bps: Number(input.bps),
    };
    const account = derive(row);
    if (
      decoded.name !== "newTokenV6" ||
      Number(decoded.args[0].tokenVersion) !== 6 ||
      decoded.args[0].quoteToken.toLowerCase() !== row.quote ||
      Number(decoded.args[0].mktBps) !== row.bps ||
      decoded.args[0].beneficiary.toLowerCase() !==
        account.address.toLowerCase()
    )
      bad(
        "Signed payout settings do not match the settlement address / 交易与分成设置不匹配",
      );
    return { ...row, collector: account.address };
  }
  function remember(row, id, block) {
    if (!row) return;
    db.prepare(
      "INSERT OR IGNORE INTO xmoney_routes(intent,owner,token,collector,handle,xid,bps,scan_block,quote,asset,symbol,decimals) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      id,
      row.owner,
      row.token,
      row.collector,
      row.handle,
      row.xid,
      row.bps,
      block,
      row.quote,
      row.asset,
      row.symbol,
      row.decimals,
    );
  }
  // Only the intent whose calldata and sender correspond to the confirmed launch may spend this route's funds.
  const live = `FROM xmoney_routes r JOIN launches l ON l.token=r.token
    JOIN intents i ON i.id=r.intent AND i.sender=r.owner
    WHERE lower(json_extract(l.data,'$.launchIntent'))=r.intent`;
  function active() {
    return [
      ...db.prepare("SELECT r.* " + live).all(),
      ...db.prepare("SELECT * FROM xmoney_flap_collector").all(),
    ];
  }
  function status(token) {
    const row =
      db
        .prepare("SELECT r.* " + live + " AND r.token=?")
        .get(token.toLowerCase()) ||
      db
        .prepare("SELECT * FROM xmoney_flap_collector WHERE token=?")
        .get(token.toLowerCase());
    if (!row) return null;
    const info = db
      .prepare(
        "SELECT stage,note,bnb,usdc,asset_balance,observed FROM xmoney_workers WHERE collector=?",
      )
      .get(row.collector);
    const orders = db
      .prepare(
        "SELECT id,amount,state,paid_cents,updated,tx FROM xmoney_orders WHERE collector=? ORDER BY updated DESC LIMIT 8",
      )
      .all(row.collector);
    const lifetime = db
      .prepare(
        "SELECT COALESCE(SUM(paid_cents),0) total FROM xmoney_orders WHERE collector=?",
      )
      .get(row.collector);
    return {
      handle: row.handle,
      xid: row.xid,
      bps: row.bps,
      collector: row.collector,
      ...(row.externalVault ? { externalVault: row.externalVault } : {}),
      thresholdUSDC: config.thresholdUSDC,
      symbol: row.symbol,
      quote: row.quote,
      decimals: row.decimals,
      assetBalance: info?.asset_balance ?? null,
      stage: info?.stage || "idle",
      note: info?.note || "",
      balanceWei: info?.bnb ?? null,
      baseUSDC: info?.usdc ?? null,
      observedAt: info?.observed ?? null,
      paidCents: lifetime.total,
      orders,
    };
  }
  const externalAddress = (issuer, vault) =>
    externalAccount(seed, issuer, vault).address;
  return {
    config,
    derive,
    externalAddress,
    reserve,
    verify,
    remember,
    active,
    status,
  };
}
