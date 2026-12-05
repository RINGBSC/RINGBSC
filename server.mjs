import http from "node:http";
import { payoutAssets } from "./payout-assets.mjs";
import { createPayouts, loadPayoutSeed } from "./xmoney.mjs";
import { createWorker, startPayoutWorker } from "./payout-worker.mjs";
import { payoutNetwork } from "./payout-network.mjs";
import { createCollector } from "./collector.mjs";
import https from "node:https";
import { createPangeaBridge } from "./pangea-bridge.mjs";
import { createFlapStore } from "./flap-store.mjs";
import { uploadMetadata } from "./metadata.mjs";
import { cidOK, PORTAL, erc } from "./public/js/flap.js";
import { ZeroAddress, formatUnits } from "./public/js/ethers.js";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parseBoard, parseCoin } from "./market.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const port = Number(process.env.PORT || 4388);
const origins = new Map([
  ["127.0.0.1:" + port, "http://127.0.0.1:" + port],
  ["localhost:" + port, "http://localhost:" + port],
]);
if (process.env.RING_PUBLIC_ORIGIN) {
  const u = new URL(process.env.RING_PUBLIC_ORIGIN);
  if (u.protocol !== "https:" || u.origin !== process.env.RING_PUBLIC_ORIGIN)
    throw Error("RING_PUBLIC_ORIGIN must be an HTTPS origin");
  origins.set(u.host, u.origin);
}
const cache = new Map(),
  pending = new Map();
const address = /^0x[0-9a-f]{40}$/i;
let board = {
  ...JSON.parse(
    await readFile(path.join(root, "data/flap-board.json"), "utf8"),
  ),
  snapshot: true,
};
const pairSeed = JSON.parse(
  await readFile(path.join(root, "data/flap-quotes.json"), "utf8"),
);
let refreshJob = null,
  lastRefresh = 0,
  discovered = [];
function requireValue(ok, msg) {
  if (!ok) throw Object.assign(new Error(msg), { status: 400 });
}
function remote(url, body, asText = false, timeoutSeconds = 24) {
  return new Promise((resolve, reject) => {
    const args = [
      "--disable",
      "--silent",
      "--show-error",
      "--proto",
      "=https",
      "--max-time",
      String(timeoutSeconds),
      "--write-out",
      "\n%{http_code}",
      url,
    ];
    if (body)
      args.push("-H", "Content-Type: application/json", "--data-binary", "@-");
    const child = execFile(
      "curl",
      args,
      { maxBuffer: 32 * 1024 * 1024 },
      (err, output) => {
        if (err)
          return reject(
            new Error("Network request timed out or could not connect."),
          );
        const split = output.lastIndexOf("\n"),
          status = Number(output.slice(split + 1));
        let data;
        try {
          data = asText
            ? output.slice(0, split)
            : JSON.parse(output.slice(0, split));
        } catch {
          return reject(
            new Error("The provider returned an unreadable response."),
          );
        }
        if (status < 200 || status >= 300)
          return reject(
            Object.assign(
              new Error(
                String(
                  data?.error || data?.message || "Provider unavailable",
                ).slice(0, 380),
              ),
              { status: status >= 400 && status < 500 ? status : 502 },
            ),
          );
        resolve(data);
      },
    );
    child.stdin.on("error", () => {});
    child.stdin.end(body ? JSON.stringify(body) : undefined);
  });
}
async function cached(key, ttl, fn, fallback) {
  const old = cache.get(key);
  if (old && Date.now() - old.at < ttl) return old.data;
  if (pending.has(key)) return pending.get(key);
  const task = fn()
    .then((data) => {
      if (cache.size >= 300) cache.delete(cache.keys().next().value);
      cache.set(key, { at: Date.now(), data });
      return data;
    })
    .catch((err) => {
      const v = old?.data || fallback;
      if (v) return { ...v, snapshot: true };
      throw err;
    })
    .finally(() => pending.delete(key));
  pending.set(key, task);
  return task;
}
const payoutLimits = new Map();
function limitPayoutRequests(req) {
  const client = String(
    req.headers["cf-connecting-ip"] || req.socket.remoteAddress,
  ).slice(0, 64);
  const now = Date.now(),
    last = payoutLimits.get(client);
  if (last && last.until > now) {
    if (++last.count > 24)
      throw Object.assign(
        Error("Too many payout requests. Please retry in a minute."),
        { status: 429 },
      );
  } else {
    if (payoutLimits.size >= 3000)
      payoutLimits.delete(payoutLimits.keys().next().value);
    payoutLimits.set(client, { count: 1, until: now + 60000 });
  }
}
const bridge = createPangeaBridge(remote, cached, requireValue);
const stateDir = process.env.RING_STATE_DIR || path.join(root, "runtime");
const localKey = path.join(stateDir, "payout-keys", "settlement.seed");
const seed = loadPayoutSeed(
  process.env.RING_PAYOUT_SEED_FILE || (existsSync(localKey) ? localKey : null),
);
const flap = createFlapStore(root, remote, requireValue, (db) =>
  createPayouts(db, seed),
);
const payoutMode = process.env.RING_PAYOUT_MODE || "preview";
if (!["preview", "live", "off"].includes(payoutMode))
  throw Error("Unknown RING_PAYOUT_MODE");
flap.payouts.config.preview = payoutMode === "preview";
if (payoutMode === "off") flap.payouts.config.enabled = false;
const projectConfig = JSON.parse(
  await readFile(path.join(root, "ring.config.json"), "utf8"),
);
const isLive = Boolean(seed && payoutMode === "live");
const settlementNetwork = isLive ? payoutNetwork() : null;
const collector = createCollector({
  db: flap.db,
  payouts: flap.payouts,
  rpc: flap.rpc,
  config: projectConfig.taxCollector,
  network: settlementNetwork,
  live: isLive,
});
if (isLive) {
  settlementNetwork.vaultSettlement = async (row) => {
    if (
      row.externalVault !== projectConfig.taxCollector?.address?.toLowerCase()
    )
      return null;
    try {
      return await collector.nextQuote();
    } catch (error) {
      if (error.status === 409) return null;
      throw error;
    }
  };
  const settlement = startPayoutWorker(
    stateDir,
    createWorker(flap.db, flap.payouts, settlementNetwork),
  );
  process.once("exit", () => settlement.stop());
  setInterval(() => flap.recoverPayouts().catch(() => {}), 15000).unref();
  const syncCollector = () => collector.sync().catch(() => {});
  syncCollector();
  setInterval(syncCollector, 30000).unref();
}
flap.observe(board.coins, board.at);
const configuredProjectAddress =
  process.env.RING_TOKEN_ADDRESS || projectConfig.projectToken || "";
if (configuredProjectAddress && !address.test(configuredProjectAddress))
  throw Error("Invalid RING_TOKEN_ADDRESS");
function publishedProjectAddress() {
  if (projectConfig.projectToken === null) return "";
  return configuredProjectAddress || collector.info().route?.token || "";
}
async function detail(a) {
  const raw = await cached("state" + a.toLowerCase(), 45000, () =>
    flap.token(a, null),
  );
  let extra = {};
  try {
    extra = await cached("official-coin" + a.toLowerCase(), 90000, async () => {
      const coin = parseCoin(
        await remote("https://flap.sh/bnb/" + a, null, true),
        a,
      );
      flap.observe([{ ...coin, ca: a }], coin.priceAt || Date.now());
      return coin;
    });
  } catch {}
  const row =
      board.coins.find((c) => c.ca.toLowerCase() === a.toLowerCase()) || {},
    own =
      flap.items().find((c) => c.ca.toLowerCase() === a.toLowerCase()) || {};
  return {
    ...raw,
    ...row,
    ...extra,
    quoteAddress: raw.quoteAddress,
    quoteDecimals: raw.quoteDecimals,
    quote: raw.quote,
    status: raw.status,
    buyTax: raw.buyTax,
    sellTax: raw.sellTax,
    cap:
      extra.cap ??
      row.cap ??
      (extra.price != null ? extra.price * raw.supply : null),
    ca: a,
    origin: own.hash ? "ring" : row.origin || "chain",
    creator: own.creator || extra.creator,
    hash: own.hash,
    xMoney: flap.payouts.status(a),
    listed: own.listed ?? extra.listed ?? null,
  };
}
function refresh() {
  if (refreshJob || Date.now() - lastRefresh < 60000) return;
  lastRefresh = Date.now();
  refreshJob = Promise.allSettled([
    remote("https://flap.sh/board", null, true)
      .then((html) => {
        board = { ...parseBoard(html), snapshot: false };
        flap.observe(board.coins, board.at);
      })
      .catch(() => {
        board = { ...board, snapshot: true };
      }),
    flap.recent(null).then(async (d) => {
      const addresses = [...new Set(d.rows.map((x) => x.token))].slice(0, 5);
      const rows = [];
      for (const a of addresses) {
        try {
          rows.push(await detail(a));
        } catch {}
      }
      discovered = rows;
    }),
    flap.refresh(null),
  ]).finally(() => {
    refreshJob = null;
  });
}
async function fullMarket() {
  refresh();
  const projectAddress = publishedProjectAddress();
  let project = null,
    projectError = "";
  if (projectAddress)
    try {
      project = await detail(projectAddress);
    } catch (e) {
      projectError = e.message;
    }
  const map = new Map();
  for (const c of [
    ...board.coins,
    ...discovered,
    ...flap.items(),
    ...(project ? [project] : []),
  ]) {
    const k = c.ca.toLowerCase(),
      old = map.get(k) || {};
    map.set(k, {
      ...old,
      ...Object.fromEntries(Object.entries(c).filter(([, v]) => v != null)),
      origin: old.origin === "ring" || c.origin === "ring" ? "ring" : c.origin,
    });
  }
  return {
    at: board.at,
    snapshot: board.snapshot,
    coins: [...map.values()],
    project,
    projectError,
    projectAddress,
    boardCount: board.coins.length,
    ringCount: flap.items().length,
  };
}
async function api(u, req) {
  const route = u.pathname.slice(5),
    q = u.searchParams;
  if (req.method === "GET") {
    if (route === "collector/status") return collector.info();
    if (route === "xmoney/config")
      return {
        ...flap.payouts.config,
        assets: (await payoutAssets()).map((a) => a.quote),
      };
    if (route === "xmoney/status") {
      const token = q.get("token") || "";
      requireValue(address.test(token), "Invalid token");
      return { payout: flap.payouts.status(token) };
    }
    if (route === "cross-chain/markets") return bridge.catalog();
    if (route === "cross-chain/activity") return bridge.activity();
    if (route === "market") return fullMarket();
    if (route === "asset") {
      const a = q.get("token") || "";
      requireValue(address.test(a), "Invalid BSC address");
      return detail(a);
    }
    if (route === "flap-meta") {
      const cid = q.get("cid");
      requireValue(cidOK(cid), "Invalid CID");
      return cached("meta" + cid, 86400000, () =>
        remote("https://flap.mypinata.cloud/ipfs/" + cid),
      );
    }
    if (route === "flap-history") {
      const a = q.get("token") || "",
        hours = Number(q.get("hours") || 24);
      requireValue(
        address.test(a) && [1, 6, 24, 168].includes(hours),
        "Invalid token or interval",
      );
      return cached("fh" + a + hours, 35000, () => flap.recent(a, hours));
    }
    if (route === "observations") {
      const a = q.get("token") || "",
        hours = Number(q.get("hours") || 24);
      requireValue(
        address.test(a) && [1, 6, 24, 168].includes(hours),
        "Invalid token or interval",
      );
      return flap.observations(a, hours);
    }
    if (route === "activity")
      return cached("activity", 30000, () => flap.recent(null));
    if (route === "quote-asset") {
      const a = q.get("address") || ZeroAddress;
      requireValue(address.test(a), "Invalid BEP-20 address");
      return cached("asset" + a, 3600000, () => flap.quoteAsset(a));
    }
    if (route === "stocks") {
      const data = await cached(
        "flap-pairs",
        600000,
        () => remote("https://flap.sh/api/launch/quote-tokens"),
        pairSeed,
      );
      return {
        tokens: data.chains.find((c) => c.chainId === 56)?.quoteTokens || [],
      };
    }
    if (route === "block")
      return { result: await flap.rpc("eth_blockNumber", []) };
    if (route === "portfolio") {
      const a = q.get("wallet") || "";
      requireValue(address.test(a), "Invalid wallet");
      return cached("pf" + a, 30000, async () => {
        const m = await fullMarket(),
          rows = [];
        let unread = 0,
          idx = 0;
        const coins = m.coins;
        async function get() {
          while (idx < coins.length) {
            const c = coins[idx++];
            try {
              const balance = await flap.call(c.ca, erc, "balanceOf", [a]),
                created =
                  c.origin === "ring" &&
                  c.creator?.toLowerCase() === a.toLowerCase();
              if (balance || created)
                rows.push({
                  slug: c.slug,
                  name: c.name,
                  symbol: c.symbol,
                  balance: formatUnits(balance, 18),
                  created,
                  value:
                    c.price == null
                      ? null
                      : Number(formatUnits(balance, 18)) * c.price,
                });
            } catch {
              unread++;
            }
          }
        }
        await Promise.all([get(), get(), get()]);
        const native = await flap.rpc("eth_getBalance", [a, "latest"]);
        return {
          rows,
          unread,
          native: formatUnits(native, 18),
          readAt: new Date().toISOString(),
        };
      });
    }
    throw Object.assign(new Error("Unknown API route"), { status: 404 });
  }
  requireValue(req.method === "POST", "Unsupported method");
  requireValue(
    req.headers.origin === origins.get(req.headers.host) &&
      req.headers["content-type"]?.startsWith("application/json"),
    "Same-origin application request required",
  );
  let chunks = [],
    size = 0;
  for await (const c of req) {
    size += c.length;
    requireValue(
      size < (route === "flap-upload" ? 1800000 : 120000),
      "Request too large",
    );
    chunks.push(c);
  }
  const b = JSON.parse(Buffer.concat(chunks).toString() || "{}");
  if (route.startsWith("collector/")) {
    limitPayoutRequests(req);
    if (route === "collector/identity") return collector.identify(b.handle);
    if (route === "collector/binding") return collector.bind(b.hash, b.handle);
    if (route === "collector/quote") return collector.nextQuote();
  }
  if (route === "cross-chain/quote") return bridge.quote(b);
  if (route === "flap-upload") return uploadMetadata(b, requireValue);
  if (route === "xmoney/recipient" || (route === "launch-intent" && b.xMoney))
    limitPayoutRequests(req);
  if (route === "xmoney/recipient") return flap.payouts.reserve(b);
  if (route === "xmoney/broadcast") return flap.payoutBroadcast(b);
  if (route === "launch-intent") {
    if (b.xMoney)
      requireValue(
        payoutMode === "live" && seed,
        "X Money preview cannot issue a mainnet token / 本地预览不会创建主网收款代币",
      );
    return flap.intent(b);
  }
  if (route === "launch-receipt") return flap.register(b, null);
  if (route === "flap-quote") return flap.quote(b);
  throw Object.assign(new Error("Unknown action"), { status: 404 });
}
const mime = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".json": "application/json",
};
const handle = async (req, res) => {
  const json = (data, status = 200) => {
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(data));
  };
  try {
    const publicHost =
      process.env.RING_PUBLIC_ORIGIN &&
      new URL(process.env.RING_PUBLIC_ORIGIN).host;
    if (
      publicHost &&
      (req.headers.host === "www." + publicHost ||
        (req.headers.host === publicHost &&
          req.headers["x-forwarded-proto"] === "http"))
    ) {
      const incoming = new URL(req.url, "http://localhost");
      res.writeHead(308, {
        Location:
          process.env.RING_PUBLIC_ORIGIN + incoming.pathname + incoming.search,
      });
      return res.end();
    }
    if (!origins.has(req.headers.host))
      return json({ error: "Invalid host" }, 403);
    const u = new URL(req.url, "http://localhost");
    if (u.pathname.startsWith("/api/")) return json(await api(u, req));
    const isPage = u.pathname === "/" || /^\/app(?:\/|$)/.test(u.pathname);
    const rel = isPage ? "index.html" : decodeURIComponent(u.pathname).slice(1);
    const file = path.resolve(root, "public", rel);
    if (!file.startsWith(path.join(root, "public") + path.sep))
      return json({ error: "Not found" }, 404);
    const content = await readFile(file);
    res.writeHead(200, {
      "Content-Type": mime[path.extname(file)] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-cache",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://flap.mypinata.cloud data: blob:; font-src 'self'; connect-src 'self' https:; worker-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    });
    const pageToken = isPage && publishedProjectAddress();
    if (pageToken) {
      const tokenMeta = '<meta name="ring-project-token" content="' + pageToken + '">';
      res.end(content.toString("utf8").replace("</head>", tokenMeta + "</head>"));
    } else {
      res.end(content);
    }
  } catch (e) {
    json(
      { error: e.code === "ENOENT" ? "Not found" : e.message },
      e.code === "ENOENT" ? 404 : e.status || 502,
    );
  }
};
const tlsEnabled = Boolean(
  process.env.RING_TLS_CERT || process.env.RING_TLS_KEY,
);
const server = tlsEnabled
  ? https.createServer(
      {
        cert: await readFile(process.env.RING_TLS_CERT),
        key: await readFile(process.env.RING_TLS_KEY),
        minVersion: "TLSv1.2",
      },
      handle,
    )
  : http.createServer(handle);
setInterval(refresh, 60000).unref();
setInterval(() => flap.sync().catch(() => {}), 16000).unref();
server.listen(port, "127.0.0.1", () => {
  console.log(
    "Ring running at " +
      (tlsEnabled ? "https" : "http") +
      "://127.0.0.1:" +
      port,
  );
  refresh();
});
