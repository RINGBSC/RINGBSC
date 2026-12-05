import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import {
  Interface,
  keccak256,
  formatUnits,
  ZeroAddress,
  toQuantity,
  getAddress,
} from "./public/js/ethers.js";
import { PORTAL, portal, erc, cidOK, predicted } from "./public/js/flap.js";
export function createFlapStore(root, remote, requireValue, payoutFactory) {
  const folder = process.env.RING_STATE_DIR || path.join(root, "runtime");
  mkdirSync(folder, { recursive: true });
  const db = new DatabaseSync(path.join(folder, "ring.sqlite"));
  db.exec(
    "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS intents(id TEXT PRIMARY KEY, sender TEXT, inputHash TEXT, value TEXT, predicted TEXT, created INTEGER); CREATE TABLE IF NOT EXISTS launches(token TEXT PRIMARY KEY, tx TEXT UNIQUE, blockHash TEXT, data TEXT);",
  );
  if (
    !db
      .prepare("PRAGMA table_info(intents)")
      .all()
      .some((c) => c.name === "seen_block")
  )
    db.exec("ALTER TABLE intents ADD COLUMN seen_block INTEGER");
  const payouts = payoutFactory(db);
  const rpcUrl =
    process.env.RING_BSC_RPC || "https://bsc-dataseed.bnbchain.org";
  const logsUrl =
    process.env.RING_LOGS_RPC || "https://rpc-bnb.blockmachine.io";
  async function rpc(method, params) {
    const d = await remote(rpcUrl, { jsonrpc: "2.0", id: 1, method, params });
    if (d.error) throw Error(d.error.message || "BSC RPC error");
    return d.result;
  }
  async function call(to, abi, name, args = [], from) {
    const data = abi.encodeFunctionData(name, args);
    const result = await rpc("eth_call", [
      { to, data, ...(from ? { from } : {}) },
      "latest",
    ]);
    return abi.decodeFunctionResult(name, result)[0];
  }
  const same = (a, b) => a?.toLowerCase() === b?.toLowerCase();
  const isAddr = (a) => /^0x[\da-f]{40}$/i.test(a || "");
  async function quoteAsset(q) {
    if (same(q, ZeroAddress))
      return { quoteAddress: ZeroAddress, quote: "BNB", quoteDecimals: 18 };
    const [symbol, dec] = await Promise.all([
      call(q, erc, "symbol"),
      call(q, erc, "decimals"),
    ]);
    return { quoteAddress: q, quote: symbol, quoteDecimals: Number(dec) };
  }
  async function token(address, bnb) {
    const [state, name, symbol, supply, meta] = await Promise.all([
      call(PORTAL, portal, "getTokenV8Safe", [address]),
      call(address, erc, "name"),
      call(address, erc, "symbol"),
      call(address, erc, "totalSupply"),
      call(address, erc, "metaURI").catch(() => null),
    ]);
    requireValue(
      [1, 4].includes(Number(state.status)),
      "No active Flap bonding-curve token at this BSC address",
    );
    const q = await quoteAsset(state.quoteTokenAddress),
      basePrice = Number(formatUnits(state.price, 18)),
      dollar = q.quoteAddress === ZeroAddress ? bnb : null;
    const curve = Number(state.status) === 1;
    const p = curve && dollar != null ? basePrice * dollar : null;
    return {
      slug: "flap-" + address.toLowerCase(),
      protocol: "flap",
      origin: "lookup",
      ca: address,
      name,
      symbol,
      metadata: meta,
      chains: ["bsc"],
      supply: Number(formatUnits(supply)),
      price: p,
      cap: p == null ? null : p * Number(formatUnits(supply)),
      depth:
        curve && dollar != null
          ? Number(formatUnits(state.reserve, q.quoteDecimals)) * dollar
          : null,
      quotePrice: curve ? basePrice : null,
      volume: null,
      change: null,
      trades: null,
      pool: state.pool,
      progress: Number(formatUnits(state.progress, 16)),
      status: Number(state.status),
      buyTax: Number(state.buyTaxRate),
      sellTax: Number(state.sellTaxRate),
      venue: curve ? "Flap curve" : "DEX",
      reserveQuote: curve
        ? Number(formatUnits(state.reserve, q.quoteDecimals))
        : null,
      ...q,
    };
  }
  function items() {
    return db
      .prepare("SELECT data FROM launches ORDER BY rowid DESC")
      .all()
      .map((r) => JSON.parse(r.data));
  }
  async function intent(b) {
    requireValue(
      isAddr(b.from) &&
        same(b.to, PORTAL) &&
        Number(b.chainId) === 56 &&
        /^0x[0-9a-f]+$/i.test(b.data) &&
        /^\d+$/.test(b.value),
      "Invalid Flap launch intent",
    );
    const decoded = portal.parseTransaction({ data: b.data });
    requireValue(
      ["newTokenV6", "newTokenV7"].includes(decoded?.name),
      "Launch method required",
    );
    const p = decoded.args[0],
      expected = predicted(
        decoded.name === "newTokenV6" ? "tax" : "standard",
        p.salt,
      );
    requireValue(
      cidOK(p.meta) && p.name.length > 0 && p.symbol.length > 0,
      "Invalid token metadata",
    );
    requireValue(
      BigInt(b.value) === (same(p.quoteToken, ZeroAddress) ? p.quoteAmt : 0n),
      "Invalid native payment",
    );
    const payout = payouts.verify(b.xMoney, b.from, expected, decoded);
    const hash = keccak256(b.data);
    const id = keccak256("0x" + b.from.slice(2).toLowerCase() + hash.slice(2));
    const block = Number(BigInt(await rpc("eth_blockNumber", [])));
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare("INSERT OR IGNORE INTO intents VALUES(?,?,?,?,?,?,?)").run(
        id,
        b.from.toLowerCase(),
        hash,
        b.value,
        expected,
        Date.now(),
        block,
      );
      payouts.remember(payout, id, block);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return { id, expected };
  }
  async function register(b, bnb) {
    const i = db.prepare("SELECT * FROM intents WHERE id=?").get(String(b.id));
    requireValue(
      i && /^0x[\da-f]{64}$/i.test(b.hash || ""),
      "Saved launch intent and hash required",
    );
    const [tx, r, head] = await Promise.all([
      rpc("eth_getTransactionByHash", [b.hash]),
      rpc("eth_getTransactionReceipt", [b.hash]),
      rpc("eth_blockNumber", []),
    ]);
    requireValue(
      tx &&
        r &&
        Number(r.status) === 1 &&
        BigInt(head) >= BigInt(r.blockNumber) + 2n,
      "Waiting for three successful confirmations",
    );
    requireValue(
      same(tx.to, PORTAL) &&
        same(tx.from, i.sender) &&
        same(keccak256(tx.input), i.inputHash) &&
        BigInt(tx.value) === BigInt(i.value),
      "Receipt does not match the Ring launch intent",
    );
    const found = r.logs
      .filter((l) => same(l.address, PORTAL))
      .map((l) => {
        try {
          return portal.parseLog(l);
        } catch {
          return null;
        }
      })
      .find(
        (l) =>
          l?.name === "TokenCreated" &&
          same(l.args.token, i.predicted) &&
          same(l.args.creator, i.sender),
      );
    requireValue(found, "Matching Flap TokenCreated event missing");
    requireValue(
      i.seen_block != null
        ? BigInt(r.blockNumber) > BigInt(i.seen_block)
        : Number(found.args.ts) >= Math.floor(i.created / 1000) - 3,
      "This launch predates the saved Ring intent",
    );
    const data = {
      ...(await token(i.predicted, bnb)),
      launchIntent: i.id,
      listed: Number(found.args.ts),
      origin: "ring",
      creator: i.sender,
      hash: b.hash,
      block: Number(r.blockNumber),
      readAt: new Date().toISOString(),
    };
    db.prepare("INSERT OR REPLACE INTO launches VALUES(?,?,?,?)").run(
      data.ca.toLowerCase(),
      b.hash,
      r.blockHash,
      JSON.stringify(data),
    );
    return data;
  }
  async function payoutBroadcast({ id, hash }) {
    requireValue(
      /^0x[0-9a-f]{64}$/i.test(hash || ""),
      "Invalid transaction hash",
    );
    const row = db
      .prepare(
        "SELECT i.sender,i.inputHash FROM intents i JOIN xmoney_routes r ON r.intent=i.id WHERE i.id=?",
      )
      .get(String(id));
    requireValue(row, "Unknown payout intent");
    const tx = await rpc("eth_getTransactionByHash", [hash]);
    requireValue(
      tx &&
        same(tx.to, PORTAL) &&
        same(tx.from, row.sender) &&
        same(keccak256(tx.input), row.inputHash),
      "Unconfirmed launch transaction",
    );
    db.prepare(
      "UPDATE xmoney_routes SET broadcast=?,next_scan=0 WHERE intent=?",
    ).run(hash, id);
    return { saved: true };
  }
  let scanningPayouts = false;
  async function recoverPayouts() {
    if (scanningPayouts) return;
    scanningPayouts = true;
    try {
      const rows = db
        .prepare(
          `SELECT r.* FROM xmoney_routes r LEFT JOIN launches l ON r.token=l.token
        WHERE l.token IS NULL AND r.next_scan<=? ORDER BY r.next_scan ASC LIMIT 8`,
        )
        .all(Date.now());
      if (!rows.length) return;
      const tip = Number(BigInt(await rpc("eth_blockNumber", []))) - 12;
      for (const row of rows) {
        db.prepare("UPDATE xmoney_routes SET next_scan=? WHERE intent=?").run(
          Date.now() + 120000,
          row.intent,
        );
        try {
          if (row.broadcast) {
            const receipt = await rpc("eth_getTransactionReceipt", [
              row.broadcast,
            ]);
            if (receipt && Number(receipt.status) === 1) {
              await register({ id: row.intent, hash: row.broadcast }, null);
              continue;
            }
          }
          if (row.scan_block > tip) continue;
          // An empty address at this confirmed block cannot already contain the Flap clone.
          if (
            (await rpc("eth_getCode", [row.token, toQuantity(tip)]).catch(
              () => null,
            )) === "0x"
          ) {
            db.prepare(
              "UPDATE xmoney_routes SET scan_block=? WHERE intent=?",
            ).run(tip + 1, row.intent);
            continue;
          }
          const end = Math.min(tip, row.scan_block + 99);
          const logResult = await remote(logsUrl, {
            jsonrpc: "2.0",
            id: 1,
            method: "eth_getLogs",
            params: [
              {
                address: PORTAL,
                fromBlock: toQuantity(row.scan_block),
                toBlock: toQuantity(end),
                topics: [portal.getEvent("TokenCreated").topicHash],
              },
            ],
          });
          if (!Array.isArray(logResult.result)) continue;
          for (const log of logResult.result) {
            const event = portal.parseLog(log);
            if (
              same(event.args.token, row.token) &&
              same(event.args.creator, row.owner)
            ) {
              await register(
                { id: row.intent, hash: log.transactionHash },
                null,
              );
              break;
            }
          }
          db.prepare(
            "UPDATE xmoney_routes SET scan_block=?,next_scan=? WHERE intent=?",
          ).run(end + 1, Date.now() + 10000, row.intent);
        } catch {
          /* Resume the same cursor on transport or confirmation failures. */
        }
      }
    } finally {
      scanningPayouts = false;
    }
  }
  async function refresh(bnb) {
    for (const row of db.prepare("SELECT * FROM launches").all()) {
      try {
        const r = await rpc("eth_getTransactionReceipt", [row.tx]);
        if (!r || r.blockHash !== row.blockHash || Number(r.status) !== 1) {
          db.prepare("DELETE FROM launches WHERE token=?").run(row.token);
          continue;
        }
        const data = {
          ...JSON.parse(row.data),
          ...(await token(row.token, bnb)),
          origin: "ring",
          readAt: new Date().toISOString(),
        };
        db.prepare("UPDATE launches SET data=? WHERE token=?").run(
          JSON.stringify(data),
          row.token,
        );
      } catch {
        /* Preserve the timestamp from the last completed read. */
      }
    }
  }
  async function quote(b) {
    const address = String(b.slug || "").replace(/^flap-/, "");
    requireValue(isAddr(address), "Invalid Flap token");
    const state = await call(PORTAL, portal, "getTokenV8Safe", [address]);
    requireValue(
      [1, 4].includes(Number(state.status)),
      "No Flap Portal route for this asset",
    );
    const c = { ca: address, quoteAddress: state.quoteTokenAddress };
    requireValue(
      ["buy", "sell"].includes(b.side) &&
        /^\d{1,60}$/.test(b.amount) &&
        BigInt(b.amount) > 0n,
      "Invalid trade",
    );
    const args =
      b.side === "buy"
        ? [c.quoteAddress, c.ca, b.amount]
        : [c.ca, c.quoteAddress, b.amount];
    const out = await call(
      PORTAL,
      portal,
      "quoteExactInput",
      [args],
      isAddr(b.user) ? b.user : undefined,
    );
    return { amount: out.toString() };
  }
  const events = new Interface([
    "event TokenBought(uint256 ts,address token,address buyer,uint256 amount,uint256 eth,uint256 fee,uint256 postPrice)",
    "event TokenSold(uint256 ts,address token,address seller,uint256 amount,uint256 eth,uint256 fee,uint256 postPrice)",
  ]);
  db.exec(
    "CREATE TABLE IF NOT EXISTS tape (id TEXT PRIMARY KEY, block INTEGER, token TEXT, trader TEXT, time INTEGER, side TEXT, amount TEXT, quote TEXT, price TEXT, tx TEXT); CREATE INDEX IF NOT EXISTS token_time ON tape(token,time);",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS scan (id INTEGER PRIMARY KEY, start INTEGER, tip INTEGER, at TEXT)",
  );
  const previous = db.prepare("SELECT * FROM scan WHERE id=1").get();
  if (
    !db
      .prepare("PRAGMA table_info(tape)")
      .all()
      .some((x) => x.name === "log_index")
  )
    db.exec("ALTER TABLE tape ADD COLUMN log_index INTEGER DEFAULT 0");
  let bounds = previous
      ? { from: previous.start, to: previous.tip, at: previous.at }
      : null,
    job = null,
    lastSync = 0;
  async function sync() {
    if (job) return job;
    if (bounds && Date.now() - lastSync < 14000) return bounds;
    job = (async () => {
      const tip = Number(BigInt(await rpc("eth_blockNumber", []))) - 4;
      const window = process.env.RING_LOGS_RPC ? 500 : 75;
      const start = Math.max(
        0,
        tip - window + 1,
        Math.min(bounds?.to ?? tip - window + 1, tip) - 8,
      );
      const decoded = [];
      for (let begin = start; begin <= tip; begin += 100) {
        const end = Math.min(tip, begin + 99);
        const r = await remote(logsUrl, {
          jsonrpc: "2.0",
          id: 1,
          method: "eth_getLogs",
          params: [
            {
              address: PORTAL,
              fromBlock: toQuantity(begin),
              toBlock: toQuantity(end),
              topics: [
                [
                  events.getEvent("TokenBought").topicHash,
                  events.getEvent("TokenSold").topicHash,
                ],
              ],
            },
          ],
        });
        if (!Array.isArray(r.result))
          throw Error("BSC event index unavailable");
        for (const l of r.result) {
          if (l.removed) continue;
          const e = events.parseLog(l),
            a = e.args;
          decoded.push([
            l.transactionHash + ":" + l.logIndex,
            Number(BigInt(l.blockNumber)),
            a.token.toLowerCase(),
            (a.buyer || a.seller).toLowerCase(),
            Number(a.ts),
            e.name === "TokenBought" ? "Buy" : "Sell",
            String(a.amount),
            String(a.eth),
            String(a.postPrice),
            l.transactionHash,
            Number(BigInt(l.logIndex)),
          ]);
        }
      }
      const next = { from: start, to: tip, at: new Date().toISOString() };
      db.exec("BEGIN");
      try {
        db.prepare("DELETE FROM tape WHERE block>=?").run(start);
        const save = db.prepare(
          "INSERT OR IGNORE INTO tape VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        );
        for (const d of decoded) save.run(...d);
        db.prepare("INSERT OR REPLACE INTO scan VALUES(1,?,?,?)").run(
          start,
          tip,
          next.at,
        );
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      bounds = next;
      lastSync = Date.now();
      return bounds;
    })()
      .catch((e) => {
        if (!bounds) throw e;
        lastSync = Date.now();
        bounds = { ...bounds, snapshot: true };
        return bounds;
      })
      .finally(() => {
        job = null;
      });
    return job;
  }

  db.exec(
    "CREATE TABLE IF NOT EXISTS prices (token TEXT, time INTEGER, price REAL, PRIMARY KEY(token,time))",
  );
  function observe(coins, at) {
    const t = Math.floor(new Date(at).getTime() / 1000);
    if (!Number.isFinite(t)) return;
    const add = db.prepare("INSERT OR REPLACE INTO prices VALUES(?,?,?)");
    db.exec("BEGIN");
    try {
      for (const c of coins) {
        if (Number.isFinite(c.price) && c.price > 0)
          add.run(c.ca.toLowerCase(), t, c.price);
      }
      db.prepare("DELETE FROM prices WHERE time<?").run(
        Math.floor(Date.now() / 1000) - 8 * 86400,
      );
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function observations(a, hours) {
    return {
      rows: db
        .prepare(
          "SELECT time AS ts,price FROM prices WHERE token=? AND time>=? ORDER BY time",
        )
        .all(a.toLowerCase(), Math.floor(Date.now() / 1000) - hours * 3600),
    };
  }
  async function recent(tokenAddress, hours = 24) {
    const coverage = await sync();
    const raw = tokenAddress
      ? db
          .prepare(
            "SELECT * FROM tape WHERE token=? AND time>=? ORDER BY time DESC,block DESC,log_index DESC",
          )
          .all(
            tokenAddress.toLowerCase(),
            Math.floor(Date.now() / 1000) - hours * 3600,
          )
      : db
          .prepare(
            "SELECT * FROM tape ORDER BY time DESC,block DESC,log_index DESC LIMIT 100",
          )
          .all();
    const dec = tokenAddress
      ? (
          await quoteAsset(
            (await call(PORTAL, portal, "getTokenV8Safe", [tokenAddress]))
              .quoteTokenAddress,
          )
        ).quoteDecimals
      : 18;
    return {
      ...coverage,
      rows: raw.map((x) => ({
        ...x,
        ts: x.time,
        amount: Number(formatUnits(x.amount, 18)),
        quote: tokenAddress ? Number(formatUnits(x.quote, dec)) : null,
        price: tokenAddress ? Number(formatUnits(x.price, 18)) : null,
      })),
    };
  }
  return {
    db,
    payouts,
    payoutBroadcast,
    recoverPayouts,
    sync,
    observe,
    observations,
    recent,
    items,
    intent,
    register,
    token,
    quote,
    refresh,
    rpc,
    call,
    quoteAsset,
  };
}
