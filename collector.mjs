import {
  AbiCoder,
  Interface,
  Signature,
  ZeroAddress,
  ZeroHash,
  keccak256,
  toQuantity,
} from "./public/js/ethers.js";
import { collectorAbi } from "./public/js/collector-abi.js";
export { collectorAbi };
import { PORTAL, portal, erc, predicted } from "./public/js/flap.js";
import { nativeAsset, payoutAssets } from "./payout-assets.mjs";
import { bnbQuote } from "./payout-network.mjs";
import { lookupX, MIN_USDC } from "./xmoney.mjs";

export const VAULT_PORTAL = "0x90497450f2a706f1951b5bdda52B4E5d16f34C06";
export const vaultPortal = new Interface([
  "function newTokenV6WithVault((string name,string symbol,string meta,uint8 dexThresh,bytes32 salt,uint8 migratorType,address quoteToken,uint256 quoteAmt,bytes permitData,bytes32 extensionID,bytes extensionData,uint8 dexId,uint8 lpFeeProfile,uint16 buyTaxRate,uint16 sellTaxRate,uint64 taxDuration,uint64 antiFarmerDuration,uint16 mktBps,uint16 deflationBps,uint16 dividendBps,uint16 lpBps,uint256 minimumShareBalance,address dividendToken,address commissionReceiver,uint8 tokenVersion,address vaultFactory,bytes vaultData) params) payable returns(address)",
  "event FlapTaxVaultTokenCreated(address indexed token,address indexed vault,address indexed vaultFactory)",
]);
const same = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  a.toLowerCase() === b.toLowerCase();
const fail = (message) => {
  throw Object.assign(Error(message), { status: 409 });
};
function parseLogs(receipt, address, abi, event) {
  return receipt.logs
    .filter((l) => same(l.address, address))
    .map((l) => {
      try {
        return abi.parseLog(l);
      } catch {
        return null;
      }
    })
    .filter((l) => l?.name === event);
}
export function inspectFlapLaunch(cfg, tx, receipt, mode) {
  const factory = mode === "factory";
  const entry = factory ? VAULT_PORTAL : PORTAL;
  if (
    !tx ||
    !receipt ||
    Number(receipt.status) !== 1 ||
    !same(tx.from, cfg.issuer) ||
    !same(tx.to, entry) ||
    !same(tx.hash, receipt.transactionHash) ||
    !same(tx.blockHash, receipt.blockHash)
  )
    fail("Flap issuer or receipt mismatch");
  const decoded = (factory ? vaultPortal : portal).parseTransaction({
    data: tx.input,
  });
  const p = decoded?.args[0];
  if (
    decoded?.name !== (factory ? "newTokenV6WithVault" : "newTokenV6") ||
    Number(p.tokenVersion) !== 6 ||
    !same(factory ? p.vaultFactory : p.beneficiary, cfg.address) ||
    p.mktBps < 1n ||
    p.mktBps > 10000n
  )
    fail(
      "The launch must allocate a positive Flap tax share to this collector",
    );
  const token = predicted("tax", p.salt).toLowerCase();
  const events = parseLogs(receipt, PORTAL, portal, "TokenCreated");
  if (
    !events.some(
      (l) =>
        same(l.args.token, token) &&
        (same(l.args.creator, cfg.issuer) ||
          (factory && same(l.args.creator, VAULT_PORTAL))),
    )
  )
    fail("Flap token creation not confirmed");
  if (
    factory &&
    !parseLogs(
      receipt,
      VAULT_PORTAL,
      vaultPortal,
      "FlapTaxVaultTokenCreated",
    ).some(
      (l) =>
        same(l.args.token, token) &&
        same(l.args.vault, cfg.address) &&
        same(l.args.vaultFactory, cfg.address),
    )
  )
    fail("Flap vault receipt mismatch");
  return {
    token,
    quote: p.quoteToken.toLowerCase(),
    bps: Number(p.mktBps),
    launchHash: tx.hash,
    blockHash: receipt.blockHash,
  };
}

export function createCollector({
  db,
  payouts,
  rpc,
  config,
  network,
  live,
  identify = lookupX,
  listAssets = payoutAssets,
  quote = bnbQuote,
}) {
  const cfg = config;
  const routeRow = () =>
    cfg &&
    db
      .prepare("SELECT * FROM xmoney_flap_collector WHERE externalVault=?")
      .get(cfg.address.toLowerCase());
  db.exec(
    "CREATE TABLE IF NOT EXISTS xmoney_flap_quotes (vault TEXT NOT NULL, nonce TEXT NOT NULL, deadline INTEGER NOT NULL, data TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'issued', PRIMARY KEY(vault,nonce))",
  );
  let verified = false,
    discovering = null,
    preparing = null;
  async function finalizedHeight() {
    const head = await rpc("eth_getBlockByNumber", ["finalized", false]);
    if (head?.number == null) fail("Finalized BSC block unavailable");
    return toQuantity(head.number);
  }
  async function read(method, args = [], tag) {
    // Some BSC RPC nodes serve finalized state reads only at explicit block heights.
    const block = tag ?? (await finalizedHeight());
    const raw = await rpc("eth_call", [
      { to: cfg.address, data: collectorAbi.encodeFunctionData(method, args) },
      block,
    ]);
    return collectorAbi.decodeFunctionResult(method, raw)[0];
  }
  async function verify() {
    if (!cfg || !live) fail("Live collector is unavailable");
    if (verified) return;
    const block = await finalizedHeight();
    const [chain, code, issuer, destination] = await Promise.all([
      rpc("eth_chainId", []),
      rpc("eth_getCode", [cfg.address, block]),
      read("issuer", [], block),
      read("settlementWallet", [], block),
    ]);
    if (
      Number(chain) !== 56 ||
      keccak256(code) !== cfg.codeHash ||
      !same(issuer, cfg.issuer) ||
      !same(destination, cfg.settlementWallet)
    )
      fail("Deployed collector verification failed");
    if (!same(payouts.externalAddress(cfg.issuer, cfg.address), destination))
      fail("Collector signer does not match its on-chain wallet");
    verified = true;
  }
  async function launch(hash, mode) {
    if (!/^0x[0-9a-f]{64}$/i.test(hash))
      fail("A BSC launch transaction hash is required");
    const [tx, receipt, head] = await Promise.all([
      rpc("eth_getTransactionByHash", [hash]),
      rpc("eth_getTransactionReceipt", [hash]),
      rpc("eth_getBlockByNumber", ["finalized", false]),
    ]);
    if (!receipt || !head || BigInt(head.number) < BigInt(receipt.blockNumber))
      fail("Waiting for BSC finality");
    if (!same(hash, receipt.transactionHash))
      fail("The receipt does not match the requested launch hash");
    const canonical = await rpc("eth_getBlockByNumber", [
      receipt.blockNumber,
      false,
    ]);
    if (!same(canonical?.hash, receipt.blockHash))
      fail("Launch is not in the canonical chain");
    return inspectFlapLaunch(cfg, tx, receipt, mode);
  }
  function walletFor(row) {
    const account = payouts.derive({
      ...row,
      owner: cfg.issuer,
      externalVault: cfg.address,
    });
    if (!same(account.address, cfg.settlementWallet))
      fail("Collector signer does not match its on-chain wallet");
    return account;
  }
  async function assetFor(address) {
    const asset = same(address, ZeroAddress)
      ? nativeAsset
      : (await listAssets()).find((a) => same(a.quote, address));
    if (!asset || !(await read("isQuoteTokenSupported", [address])))
      fail("Unsupported quote asset");
    return asset;
  }
  async function discover() {
    await verify();
    const prior = routeRow();
    if (prior) return prior;
    const height = await finalizedHeight();
    const token = await read("taxToken", [], height);
    if (same(token, ZeroAddress)) return null;
    const [block, knownHash, quoteToken, handle, xid] = await Promise.all(
      [
        "bindingBlock",
        "directLaunchHash",
        "vaultQuoteToken",
        "xHandle",
        "xUserId",
      ].map((k) => read(k, [], height)),
    );
    let hash = knownHash,
      mode = "direct";
    if (same(hash, ZeroHash)) {
      mode = "factory";
      const details = await rpc("eth_getBlockByNumber", [
        toQuantity(block),
        true,
      ]);
      const candidates = details.transactions.filter(
        (t) => same(t.to, VAULT_PORTAL) && same(t.from, cfg.issuer),
      );
      const topic = vaultPortal.getEvent("FlapTaxVaultTokenCreated").topicHash;
      for (const candidate of candidates) {
        const r = await rpc("eth_getTransactionReceipt", [candidate.hash]);
        if (
          r?.logs.some(
            (l) =>
              same(l.address, VAULT_PORTAL) &&
              same(l.topics[0], topic) &&
              same("0x" + l.topics[1]?.slice(-40), token),
          )
        ) {
          hash = candidate.hash;
          break;
        }
      }
    }
    const row = await launch(hash, mode);
    if (!same(row.token, token) || !same(row.quote, quoteToken))
      fail("Bound token or quote does not match the official launch");
    const [identity, asset] = await Promise.all([
      identify(handle),
      assetFor(row.quote),
    ]);
    if (identity.xid !== String(xid))
      fail("Bound X account ID no longer matches the username");
    const account = walletFor({ ...row, ...asset, ...identity });
    db.prepare(
      "INSERT OR IGNORE INTO xmoney_flap_collector(token,externalVault,owner,collector,handle,xid,bps,quote,asset,symbol,decimals,launchHash,blockHash) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      row.token,
      cfg.address.toLowerCase(),
      cfg.issuer.toLowerCase(),
      account.address,
      identity.handle,
      identity.xid,
      row.bps,
      row.quote,
      asset.asset,
      asset.symbol,
      asset.decimals,
      row.launchHash,
      row.blockHash,
    );
    return routeRow();
  }
  function sync() {
    if (!cfg || !live) return Promise.resolve(null);
    if (!discovering)
      discovering = discover().finally(() => {
        discovering = null;
      });
    return discovering;
  }
  async function bind(hash, handle) {
    await verify();
    if (!same(await read("taxToken", [], "latest"), ZeroAddress))
      fail("Collector already bound");
    const row = await launch(hash, "direct");
    const [asset, identity] = await Promise.all([
      assetFor(row.quote),
      identify(handle),
    ]);
    const account = walletFor({ ...row, ...asset, ...identity });
    const args = [
      row.token,
      row.quote,
      identity.handle,
      identity.xid,
      row.launchHash,
    ];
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
        ["ring-flap-binding-v1", 56, cfg.address, ...args],
      ),
    );
    const sig = Signature.from(
      await account.signMessage({ message: { raw: digest } }),
    );
    return {
      ...row,
      ...identity,
      to: cfg.address,
      data: collectorAbi.encodeFunctionData("bindAfterLaunch", [
        ...args,
        sig.v,
        sig.r,
        sig.s,
      ]),
    };
  }
  async function makeQuote() {
    const row = await sync();
    if (!row) fail("Waiting for a verified Flap launch");
    if ((await identify(row.handle)).xid !== row.xid)
      fail("Recipient username changed");
    const nonce = String(await read("nonce", [], "latest"));
    const previous = db
      .prepare("SELECT * FROM xmoney_flap_quotes WHERE vault=? AND nonce=?")
      .get(row.externalVault, String(BigInt(nonce) - 1n));
    if (previous && previous.state !== "done") {
      const old = JSON.parse(previous.data);
      const state = await network.bridgeStatus(old.bridge);
      if (!["SUCCESS", "REFUNDED"].includes(state))
        fail("Waiting for the previous bridge transfer");
      db.prepare(
        "UPDATE xmoney_flap_quotes SET state='done' WHERE vault=? AND nonce=?",
      ).run(row.externalVault, previous.nonce);
    }
    const now = Math.floor(Date.now() / 1000);
    const current = db
      .prepare("SELECT * FROM xmoney_flap_quotes WHERE vault=? AND nonce=?")
      .get(row.externalVault, nonce);
    if (current && current.deadline > now + 15) return JSON.parse(current.data);
    if (current && current.deadline >= now)
      fail("Quote is expiring; retry shortly");
    const native = same(row.quote, ZeroAddress);
    const height = await finalizedHeight();
    const amount = native
      ? BigInt(await rpc("eth_getBalance", [cfg.address, height]))
      : erc.decodeFunctionResult(
          "balanceOf",
          await rpc("eth_call", [
            {
              to: row.quote,
              data: erc.encodeFunctionData("balanceOf", [cfg.address]),
            },
            height,
          ]),
        )[0];
    if (amount <= 0n) fail("No finalized tax balance available");
    const wallet = walletFor(row);
    const [b, gasFloor, trial] = await Promise.all([
      network.balances(wallet.address, row),
      network.baseGasFloor(),
      quote(wallet.address, amount, "cash", true, row.asset, cfg.address),
    ]);
    const gas = b.gas < gasFloor;
    if (BigInt(trial.minOut) < MIN_USDC + (gas ? 3000000n : 0n))
      fail(
        gas
          ? "Accumulating 13 USDC equivalent to cover Base gas"
          : "Accumulating 10 USDC equivalent",
      );
    const spend = gas
      ? (amount * 250n) / BigInt(Math.max(1, Math.round(trial.usd * 100)))
      : amount;
    if (spend <= 0n || spend > amount) fail("Invalid bridge amount");
    const bridge = await quote(
      wallet.address,
      spend,
      gas ? "gas" : "cash",
      false,
      row.asset,
      cfg.address,
    );
    if (!gas && BigInt(bridge.minOut) < MIN_USDC) fail("Quote below 10 USDC");
    const deadline = Math.min(
      Math.floor(bridge.deadline / 1000) - 90,
      now + 300,
    );
    if (deadline <= now + 15) fail("Bridge quote is too close to expiry");
    const route = [
      nonce,
      bridge.deposit,
      String(spend),
      bridge.minOut,
      deadline,
      gas ? 1 : 0,
    ];
    const digest = await read("routeHash", [route], "latest");
    const sig = Signature.from(
      await wallet.signMessage({ message: { raw: digest } }),
    );
    const data = collectorAbi.encodeFunctionData("settle", [
      route,
      sig.v,
      sig.r,
      sig.s,
    ]);
    const result = {
      to: cfg.address,
      data,
      nonce,
      deadline,
      kind: gas ? "Base ETH" : "Base USDC",
      amount: String(spend),
      minimumOut: bridge.minOut,
      deposit: bridge.deposit,
      recipient: wallet.address,
      refundTo: cfg.address,
      bridge,
    };
    db.prepare(
      "INSERT INTO xmoney_flap_quotes(vault,nonce,deadline,data) VALUES(?,?,?,?) ON CONFLICT(vault,nonce) DO UPDATE SET deadline=excluded.deadline,data=excluded.data,state='issued'",
    ).run(row.externalVault, nonce, deadline, JSON.stringify(result));
    return result;
  }
  function nextQuote() {
    if (!preparing)
      preparing = makeQuote().finally(() => {
        preparing = null;
      });
    return preparing;
  }
  return {
    sync,
    bind,
    nextQuote,
    info: () => ({
      config: cfg || null,
      route: routeRow() || null,
      live: Boolean(cfg && live),
      verified,
    }),
    identify,
  };
}
