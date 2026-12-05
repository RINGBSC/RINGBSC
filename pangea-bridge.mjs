import { bridgeNetworks as networks } from "./public/js/bridge-networks.js";
import {
  Interface,
  ZeroAddress,
  decodeBase58,
  getAddress,
  isAddress,
  parseUnits,
  zeroPadValue,
  toBeHex,
} from "./public/js/ethers.js";

const base = "https://www.pangea.trade/api";
const probe = "0x0000000000000000000000000000000000000001";
const send = new Interface([
  "function send((uint32 dstEid,bytes32 to,uint256 amountLD,uint256 minAmountLD,bytes extraOptions,bytes composeMsg,bytes oftCmd) param,(uint256 nativeFee,uint256 lzTokenFee) fee,address refund) payable",
]);
const uint = (x) => /^\d{1,78}$/.test(String(x ?? ""));
const eq = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  a.toLowerCase() === b.toLowerCase();

function address32(chain, value) {
  if (chain !== "solana")
    return isAddress(value) && !eq(value, ZeroAddress)
      ? zeroPadValue(getAddress(value), 32)
      : null;
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return null;
  const n = decodeBase58(value);
  const leading = value.match(/^1*/)[0].length;
  const length =
    leading + (n === 0n ? 0 : Math.ceil(n.toString(16).length / 2));
  return n > 0n && length === 32 ? toBeHex(n, 32) : null;
}

// Only return a wallet call for a direct standard OFT send with independently checked terms.
export function directSend(r, { src, from, to, recipient, units, sender }) {
  try {
    const call = r.call,
      amountOut = BigInt(r.amountOut),
      nativeFee = BigInt(r.nativeFee);
    if (
      !sender ||
      r.id !== "canonical" ||
      r.approval ||
      r.unavailable ||
      !call ||
      !eq(src, call.to) ||
      Number(call.chainId) !== networks[from].id ||
      BigInt(call.value) !== nativeFee ||
      amountOut <= 0n ||
      amountOut > units ||
      !networks[to].eid
    )
      return null;
    const [p, f, refund] = send.decodeFunctionData("send", call.data);
    if (
      p.dstEid !== BigInt(networks[to].eid) ||
      !eq(p.to, recipient) ||
      p.amountLD !== units ||
      p.minAmountLD !== amountOut ||
      p.extraOptions !== "0x" ||
      p.composeMsg !== "0x" ||
      p.oftCmd !== "0x" ||
      f.nativeFee !== nativeFee ||
      f.lzTokenFee !== 0n
    )
      return null;
    if (
      !eq(refund, sender) &&
      !(
        uint(r.deliveryFee) &&
        BigInt(r.deliveryFee) > 0n &&
        BigInt(r.deliveryFee) <= nativeFee &&
        eq(refund, r.deliveryPayee)
      )
    )
      return null;
    return {
      tx: {
        chainId: networks[from].id,
        to: getAddress(src),
        data: send.encodeFunctionData("send", [
          p.toArray(),
          f.toArray(),
          refund,
        ]),
        value: nativeFee.toString(),
      },
      refund,
    };
  } catch {
    return null;
  }
}
export function createPangeaBridge(remote, cached, check) {
  async function catalog() {
    return cached("pangea-bridge-markets", 60000, async () => {
      const d = await remote(base + "/pools");
      const coins = d.launches
        .filter((c) => !c.test)
        .map((c) => {
          const pools = {};
          for (const p of c.pools || [])
            if (
              Object.hasOwn(networks, p.chain) &&
              address32(p.chain, p.token || "")
            )
              pools[p.chain] = {
                token: p.token,
                price: p.priceUsd ?? null,
                liquidity: p.depth ?? null,
              };
          return {
            slug: c.slug,
            symbol: c.symbol,
            name: c.name,
            pools,
            platform: !!c.platform,
          };
        })
        .filter((c) => Object.keys(c.pools).length > 1);
      if (!coins.length) throw Error("Pangea market directory is unavailable");
      coins.sort(
        (a, b) =>
          Number(b.platform) - Number(a.platform) ||
          a.name.localeCompare(b.name),
      );
      return { coins, at: d.readAt };
    });
  }
  async function activity() {
    return cached("pangea-bridge-activity", 20000, async () => {
      const d = await remote(base + "/bridge/activity?limit=100&hours=168");
      if (!Array.isArray(d.transfers))
        throw Error("Pangea activity unavailable");
      return {
        rows: d.transfers.filter(
          (x) =>
            Object.hasOwn(networks, x.from) && Object.hasOwn(networks, x.to),
        ),
        totals: d.totals,
        at: new Date().toISOString(),
      };
    });
  }
  async function quote(b) {
    const { from, to } = b;
    const current = await catalog(),
      c = current.coins.find((c) => c.slug === b.slug);
    check(
      c &&
        Object.hasOwn(c.pools, from) &&
        Object.hasOwn(c.pools, to) &&
        from !== to,
      "Unsupported Pangea token or route",
    );
    const chain = networks[from];
    check(chain.rpc, "This source network uses the Pangea wallet flow");
    check(
      !b.user || (isAddress(b.user) && !eq(b.user, ZeroAddress)),
      "Invalid sender",
    );
    const user = b.user || probe,
      recipient = b.recipient || user,
      encoded = address32(to, recipient);
    check(encoded, "Invalid destination address");
    const src = c.pools[from].token;
    const { decimals } = await cached(
      "pangea-decimals/" + from + "/" + src,
      86400000,
      async () => {
        const d = await remote(chain.rpc, {
          jsonrpc: "2.0",
          id: 1,
          method: "eth_call",
          params: [{ to: src, data: "0x313ce567" }, "latest"],
        });
        check(
          /^0x[0-9a-f]{64}$/i.test(d.result || "") && BigInt(d.result) <= 36n,
          "Source token precision unavailable",
        );
        return { decimals: Number(BigInt(d.result)) };
      },
    );
    check(
      typeof b.amount === "string" &&
        b.amount.length < 80 &&
        /^\d+(\.\d+)?$/.test(b.amount) &&
        (b.amount.split(".")[1] || "").length <= decimals,
      "Invalid token amount or precision",
    );
    const units = parseUnits(b.amount, decimals);
    check(units > 0n && units < 2n ** 256n, "Invalid transfer amount");
    const at = Date.now();
    const d = await remote(
      base + "/bridge/quote",
      {
        slug: c.slug,
        from,
        to,
        user,
        recipient,
        amount: units.toString(),
        ...(to === "solana" ? { solanaUser: recipient } : {}),
      },
      false,
      50,
    );
    check(
      d.from === from &&
        d.to === to &&
        String(d.amount) === String(units) &&
        Array.isArray(d.routes),
      "Pangea returned a mismatched quote",
    );
    const routes = d.routes.map((r) => {
      const available =
        !r.unavailable &&
        uint(r.amountOut) &&
        uint(r.nativeFee) &&
        uint(r.tokenFee) &&
        BigInt(r.amountOut) > 0n;
      const burned = r.gap?.burned || "0";
      const received =
        available && uint(burned) ? BigInt(r.amountOut) - BigInt(burned) : 0n;
      const local =
        available && received > 0n && BigInt(burned) === 0n
          ? directSend(r, {
              src,
              from,
              to,
              recipient: encoded,
              units,
              sender: b.user,
            })
          : null;
      return {
        id: r.id,
        label: r.label,
        available: available && received > 0n,
        reason: r.unavailable || "",
        received: received.toString(),
        nativeFee: r.nativeFee,
        tokenFee: r.tokenFee,
        deliveryFee: r.deliveryFee || null,
        burned: String(burned),
        seconds: r.seconds,
        call: local?.tx || null,
        refund: local?.refund || null,
      };
    });
    return {
      at,
      expires: at + 75000,
      decimals,
      routes,
      recipient: b.user || b.recipient ? recipient : null,
    };
  }
  return { catalog, activity, quote };
}
