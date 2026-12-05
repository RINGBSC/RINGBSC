import { isAddress, zeroAddress } from "viem";
export const GAS_RESERVE = 100000000000000n;
export const nativeAsset = {
  quote: zeroAddress,
  asset: "nep141:bnb.omdep.near",
  symbol: "BNB",
  decimals: 18,
};
let expires = 0,
  pending = null,
  assets = [nativeAsset];
export function payoutAssets() {
  if (Date.now() < expires) return Promise.resolve(assets);
  if (pending) return pending;
  pending = (async () => {
    const response = await fetch("https://1click.chaindefuser.com/v0/tokens", {
      signal: AbortSignal.timeout(7000),
      headers: { "User-Agent": "Ring/1.0 (+https://ringbsc.fun)" },
    });
    if (!response.ok) throw Error("Asset catalog unavailable");
    const tokens = await response.json();
    const bsc = tokens.filter(
      (t) =>
        t.blockchain === "bsc" &&
        typeof t.contractAddress === "string" &&
        isAddress(t.contractAddress) &&
        typeof t.assetId === "string" &&
        typeof t.symbol === "string" &&
        !/deprecated/i.test(t.symbol) &&
        Number.isInteger(t.decimals) &&
        t.decimals >= 0 &&
        t.decimals <= 36,
    );
    const byAddress = new Map();
    for (const t of bsc) {
      const quote = t.contractAddress.toLowerCase();
      if (!byAddress.has(quote))
        byAddress.set(quote, {
          quote,
          asset: t.assetId,
          symbol: t.symbol.slice(0, 24),
          decimals: t.decimals,
        });
    }
    assets = [nativeAsset, ...byAddress.values()];
    expires = Date.now() + 3600000;
    return assets;
  })()
    .catch(() => {
      expires = Date.now() + 30000;
      return assets;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}
