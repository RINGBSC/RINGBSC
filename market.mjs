const finite = (v) =>
  v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
const wallet = /^0x[0-9a-f]{40}$/i;
function scan(node, predicate) {
  if (!node || typeof node !== "object") return null;
  if (predicate(node)) return node;
  for (const child of Object.values(node)) {
    const found = scan(child, predicate);
    if (found) return found;
  }
  return null;
}
export function publicRecord(html, predicate) {
  for (const m of html.matchAll(
    /self\.__next_f\.push\((\[1,"(?:[^"\\]|\\.)*"\])\)/g,
  )) {
    let lines;
    try {
      lines = JSON.parse(m[1])[1].split("\n");
    } catch {
      continue;
    }
    for (const line of lines) {
      const pos = line.indexOf(":");
      if (pos < 0) continue;
      try {
        const match = scan(JSON.parse(line.slice(pos + 1)), predicate);
        if (match) return match;
      } catch {}
    }
  }
  throw Error("The Flap public market feed is unavailable.");
}
export function parseBoard(html) {
  const row = publicRecord(
    html,
    (x) => Array.isArray(x.initialBoard?.items) && x.initialChainId === "bnb",
  );
  const coins = row.initialBoard.items
    .filter((x) => wallet.test(x.coin?.address || ""))
    .map((x) => ({
      slug: "flap-" + x.coin.address.toLowerCase(),
      ca: x.coin.address,
      protocol: "flap",
      origin: "board",
      chains: ["bsc"],
      name: x.coin.name,
      symbol: x.coin.symbol,
      image: x.coin.image,
      status: x.listed ? 4 : 1,
      mode: x.launchMode,
      listed: null,
      price: finite(x.price),
      cap: finite(x.marketCap),
      volume: finite(x.volume24h),
      depth: finite(x.liquidity),
      change: finite(x.change24h),
      holders: finite(x.holders),
      supply: finite(x.totalSupply),
      progress: finite(x.progress),
      buyTax: finite(x.tax?.buyTaxBps),
      sellTax: finite(x.tax?.sellTaxBps),
    }));
  if (!coins.length) throw Error("Empty Flap board");
  return {
    at: new Date(row.initialDataUpdatedAt || Date.now()).toISOString(),
    coins,
  };
}
export function parseCoin(html, ca) {
  const row = publicRecord(
    html,
    (x) =>
      x.address?.toLowerCase?.() === ca.toLowerCase() && x.holdersCount != null,
  );
  return {
    price: finite(row.price),
    cap: finite(row.marketCap),
    volume: finite(row.volume24h),
    depth: finite(row.liquidity),
    change: finite(row.change24h),
    holders: finite(row.holdersCount),
    image: row.image || row.metadata?.image || null,
    description: row.description || row.metadata?.description || "",
    listed: finite(row.createdAt),
    creator: row.creator,
    topHolders: (row.holders || [])
      .filter((h) => wallet.test(h.holder))
      .map((h) => ({ address: h.holder, amount: finite(h.amount) })),
  };
}
