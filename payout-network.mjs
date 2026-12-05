import {
  createPeer,
  getContracts,
  resolvePaymentMethodHash,
  resolveFiatCurrencyBytes32,
} from "@zkp2p/sdk";
import {
  createPublicClient,
  createWalletClient,
  decodeFunctionData,
  encodeFunctionData,
  erc20Abi,
  fallback,
  http,
  isAddress,
  keccak256,
  zeroAddress,
} from "viem";
import { base, bsc } from "viem/chains";
import { MIN_USDC, lookupX } from "./xmoney.mjs";
import { nativeAsset } from "./payout-assets.mjs";

export const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const NEAR = "https://1click.chaindefuser.com/v0";
const BNB_ASSET = nativeAsset.asset;
const peerContracts = getContracts(base.id, "production");
const xMoneyMethod = resolvePaymentMethodHash("xmoney");
const usdCode = resolveFiatCurrencyBytes32("USD");
const outAssets = {
  sourceGas: BNB_ASSET,
  gas: "nep141:base.omft.near",
  cash: "nep141:base-" + USDC.toLowerCase() + ".omft.near",
};
const same = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  a.toLowerCase() === b.toLowerCase();
async function oneClick(endpoint, body) {
  const response = await fetch(NEAR + endpoint, {
    method: body ? "POST" : "GET",
    signal: AbortSignal.timeout(14000),
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "Ring/1.0 (+https://ringbsc.fun)",
      ...(process.env.RING_ONECLICK_TOKEN
        ? { Authorization: "Bearer " + process.env.RING_ONECLICK_TOKEN }
        : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) throw Error("Bridge HTTP " + response.status);
  return response.json();
}
export async function bnbQuote(
  address,
  amount,
  kind,
  dry,
  origin = BNB_ASSET,
  refundTo = address,
) {
  const input = {
    dry,
    originAsset: origin,
    destinationAsset: outAssets[kind],
    depositType: "ORIGIN_CHAIN",
    recipientType: "DESTINATION_CHAIN",
    refundType: "ORIGIN_CHAIN",
    refundTo,
    recipient: address,
    swapType: "EXACT_INPUT",
    amount: String(amount),
    slippageTolerance: 75,
    deadline: new Date(Date.now() + 30 * 60000).toISOString(),
  };
  const { quote: q, quoteRequest: request } = await oneClick("/quote", input);
  if (
    !q ||
    !request ||
    !same(request.recipient, address) ||
    !same(request.refundTo, refundTo) ||
    request.originAsset !== input.originAsset ||
    request.destinationAsset !== input.destinationAsset ||
    request.amount !== input.amount ||
    q.amountIn !== input.amount ||
    BigInt(q.minAmountOut) <= 0n ||
    !(Number(q.amountInUsd) > 0) ||
    !(Number(q.amountOut) > 0) ||
    (!dry &&
      !(
        (Number(q.amountOutUsd) * Number(q.minAmountOut)) /
          Number(q.amountOut) /
          Number(q.amountInUsd) >=
        (kind === "cash" ? 0.97 : 0.85)
      ))
  )
    throw Error("No bridge quote within the conversion cost limit");
  if (
    !dry &&
    (!isAddress(q.depositAddress) ||
      same(q.depositAddress, zeroAddress) ||
      same(address, q.depositAddress))
  )
    throw Error("Invalid bridge deposit address");
  const deadline = Date.parse(q.deadline || request.deadline || input.deadline);
  if (!Number.isFinite(deadline)) throw Error("Invalid bridge quote deadline");
  return {
    deposit: q.depositAddress,
    deadline: Math.min(deadline, Date.parse(input.deadline)),
    usd: Number(q.amountInUsd),
    minOut: q.minAmountOut,
    amount: String(amount),
    kind,
  };
}
export function validatePeerPlan(plan, amount) {
  const [approve, deposit] = plan.txs || [];
  if (
    plan.txs.length !== 2 ||
    plan.steps[0]?.kind !== "approve" ||
    plan.steps[1]?.kind !== "createDeposit" ||
    !same(approve.to, USDC) ||
    !same(deposit.to, peerContracts.addresses.escrowV2) ||
    [approve, deposit].some(
      (tx) => Number(tx.chainId) !== base.id || BigInt(tx.value || 0) !== 0n,
    )
  )
    throw Error("Unexpected Peer settlement plan");
  const decoded = decodeFunctionData({ abi: erc20Abi, data: approve.data });
  if (
    decoded.functionName !== "approve" ||
    !same(decoded.args[0], deposit.to) ||
    decoded.args[1] !== amount
  )
    throw Error("Invalid Peer USDC allowance");
  const sale = decodeFunctionData({
    abi: peerContracts.abis.escrowV2,
    data: deposit.data,
  });
  const p = sale.args[0];
  const hash = plan.register?.hashedOnchainIds?.[0];
  if (
    sale.functionName !== "createDeposit" ||
    p.amount !== amount ||
    !same(p.token, USDC) ||
    p.paymentMethods.length !== 1 ||
    !same(p.paymentMethods[0], xMoneyMethod) ||
    p.paymentMethodData.length !== 1 ||
    !/^0x[0-9a-f]{64}$/i.test(hash || "") ||
    !same(p.paymentMethodData[0].payeeDetails, hash) ||
    p.currencies.length !== 1 ||
    p.currencies[0].length !== 1 ||
    !same(p.currencies[0][0].code, usdCode) ||
    p.currencies[0][0].oracleRateConfig.spreadBps !== 0 ||
    !same(p.delegate, zeroAddress)
  )
    throw Error("Invalid Peer X Money deposit");
  return plan.txs.map((tx) => ({
    to: tx.to,
    data: tx.data,
    value: "0",
    chainId: base.id,
  }));
}
export function payoutNetwork(transports = new Map()) {
  const chains = new Map([
    [56, bsc],
    [8453, base],
  ]);
  const urls = new Map([
    [
      56,
      process.env.RING_BSC_RPC
        ? [process.env.RING_BSC_RPC]
        : [
            "https://bsc-rpc.publicnode.com",
            "https://bsc.drpc.org",
            "https://bsc-dataseed.bnbchain.org",
          ],
    ],
    [
      8453,
      process.env.RING_BASE_RPC
        ? [process.env.RING_BASE_RPC]
        : ["https://mainnet.base.org", "https://base-rpc.publicnode.com"],
    ],
  ]);
  const transportFor = (id) =>
    transports.get(id) ??
    fallback(
      urls.get(id).map((url) => http(url, { timeout: 9000, retryCount: 0 })),
      { retryCount: 1 },
    );
  const clients = new Map(
    [...chains].map(([id, chain]) => [
      id,
      createPublicClient({ chain, transport: transportFor(id) }),
    ]),
  );
  const peer = createPeer({
    environment: "production",
    transport: transportFor(8453),
  });
  if (
    !peer.sell
      .capabilities()
      .platforms.some(
        (p) => p.platform === "xmoney" && p.currencies.includes("USD"),
      )
  )
    throw Error("Installed Peer SDK does not support X Money in USD");
  async function prepareBridge(owner, balances, row) {
    // Reserve a BSC transfer fee. Base gas comes from this same recipient's allocation.
    const src = clients.get(56),
      dst = clients.get(8453);
    const [srcPrice, basePrice] = await Promise.all([
      src.getGasPrice(),
      dst.getGasPrice(),
    ]);
    const reserve = srcPrice * 55000n;
    const native = row.quote === zeroAddress;
    if (!native && balances.bnb < srcPrice * 120000n) return null;
    const source = native ? balances.bnb - reserve : balances.source;
    if (source <= 0n || (native && source < 1000000000000000n)) return null;
    const full = await bnbQuote(owner, source, "cash", true, row.asset);
    const needSourceGas = !native && balances.bnb < srcPrice * 400000n;
    const needGas =
      needSourceGas || balances.gas < basePrice * 1000000n + 10000000000000n;
    if (BigInt(full.minOut) < MIN_USDC + (needGas ? 3000000n : 0n)) return null;
    const amount = needGas
      ? (source * 250n) / BigInt(Math.max(1, Math.round(full.usd * 100)))
      : source;
    const q = await bnbQuote(
      owner,
      amount,
      needSourceGas ? "sourceGas" : needGas ? "gas" : "cash",
      false,
      row.asset,
    );
    if (q.kind === "cash" && BigInt(q.minOut) < MIN_USDC) return null;
    return q;
  }
  return {
    identify: lookupX,
    prepareBridge,
    async baseGasFloor() {
      return (
        (await clients.get(8453).getGasPrice()) * 1000000n + 10000000000000n
      );
    },
    async balances(a, row) {
      const bsc = clients.get(56);
      const { number: blockNumber } = await bsc.getBlock({
        blockTag: "finalized",
      });
      if (blockNumber == null) throw Error("Finalized BSC block unavailable");
      const [bnb, usdc, gas, source] = await Promise.all([
        bsc.getBalance({ address: a, blockNumber }),
        clients.get(8453).readContract({
          address: USDC,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [a],
        }),
        clients.get(8453).getBalance({ address: a }),
        row.quote === zeroAddress
          ? row.externalVault
            ? clients.get(56).getBalance({
                address: row.externalVault,
                blockNumber,
              })
            : null
          : bsc.readContract({
              address: row.quote,
              abi: erc20Abi,
              functionName: "balanceOf",
              args: [row.externalVault || a],
              blockNumber,
            }),
      ]);
      return { bnb, usdc, gas, source: source ?? bnb };
    },
    bridgeTx(row, q) {
      if (row.quote === zeroAddress)
        return { chainId: 56, to: q.deposit, value: q.amount, data: "0x" };
      return {
        chainId: 56,
        to: row.quote,
        value: "0",
        data: encodeFunctionData({
          abi: erc20Abi,
          functionName: "transfer",
          args: [q.deposit, BigInt(q.amount)],
        }),
      };
    },
    async sourceGasFloor() {
      return (await clients.get(56).getGasPrice()) * 120000n;
    },
    async bridgeStatus(q) {
      const r = await oneClick(
        "/status?depositAddress=" + encodeURIComponent(q.deposit),
      );
      if (
        r.quoteResponse?.quote?.depositAddress &&
        !same(r.quoteResponse.quote.depositAddress, q.deposit)
      )
        throw Error("Mismatched bridge status");
      return r.status;
    },
    async prepareSale(amount, handle) {
      const plan = await peer.sell.prepare({
        amount,
        receive: { platform: "xmoney", currency: "USD", payee: handle },
      });
      return validatePeerPlan(plan, amount);
    },
    async sign(account, tx) {
      const chain = chains.get(tx.chainId);
      if (!chain) throw Error("Invalid payout network");
      const wallet = createWalletClient({
        account,
        chain,
        transport: transportFor(chain.id),
      });
      const request = await wallet.prepareTransactionRequest({
        account,
        chain,
        to: tx.to,
        data: tx.data || "0x",
        value: BigInt(tx.value),
      });
      const cap = (request.maxFeePerGas ?? request.gasPrice) * request.gas;
      if (cap > (chain.id === 56 ? 100000000000000n : 400000000000000n))
        throw Error("Settlement gas is unusually high");
      const raw = await account.signTransaction({
        ...request,
        chainId: chain.id,
      });
      return { raw, hash: keccak256(raw) };
    },
    async submit(tx) {
      const rpc = clients.get(tx.chainId);
      try {
        return await rpc.sendRawTransaction({ serializedTransaction: tx.raw });
      } catch (error) {
        if (
          !/already known|known transaction|nonce too low/i.test(
            error.shortMessage + " " + error.details,
          )
        )
          throw error;
      }
    },
    async receipt(tx) {
      const client = clients.get(tx.chainId);
      let r;
      try {
        r = await client.getTransactionReceipt({ hash: tx.hash });
      } catch (e) {
        if (e.name === "TransactionReceiptNotFoundError") return null;
        throw e;
      }
      const block = await client.getBlock({
        blockTag: tx.chainId === 56 ? "finalized" : "safe",
      });
      if (block.number < r.blockNumber) return { pending: true };
      return r;
    },
    async prepareWithdraw(id) {
      const plan = await peer.sell.prepareWithdraw(id);
      if (
        !plan.txs.length ||
        plan.txs.length !== plan.steps.length ||
        plan.steps.some(
          (s) => !["pruneExpiredIntents", "withdrawDeposit"].includes(s.kind),
        )
      )
        throw Error("Invalid cancellation plan");
      return plan.txs.map((tx, index) => {
        if (
          Number(tx.chainId) !== 8453 ||
          BigInt(tx.value || 0) !== 0n ||
          !same(tx.to, peerContracts.addresses.escrowV2)
        )
          throw Error("Invalid cancellation network");
        const action = decodeFunctionData({
          abi: peerContracts.abis.escrowV2,
          data: tx.data,
        });
        if (
          action.functionName !== plan.steps[index].kind ||
          (tx.to + "_" + action.args[0]).toLowerCase() !== id.toLowerCase()
        )
          throw Error("Invalid Peer deposit cancellation");
        return { chainId: 8453, to: tx.to, data: tx.data, value: "0" };
      });
    },
    depositId(receipt) {
      return peer.sell.finalizePrepared(receipt).depositId;
    },
    order(id) {
      return peer.sell.order(id);
    },
  };
}
