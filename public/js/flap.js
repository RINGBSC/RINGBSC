import {
  Interface,
  ZeroAddress,
  ZeroHash,
  parseUnits,
  formatUnits,
  keccak256,
  concat,
  getCreate2Address,
  getAddress,
  isAddress,
} from "./ethers.js";
export const PORTAL = "0xe2cE6ab80874Fa9Fa2aAE65D277Dd6B8e65C9De0";
export const NATIVE = ZeroAddress;
export const IMPL = {
  standard: "0x88881b6f03090462a969eC7f48385744Eeb63333",
  tax: "0x024f18294970B5c76c0691b87f138A0317156422",
};
export const FLAP = "https://flap.sh";
export const cidOK = (s) =>
  /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{40,110})$/.test(s || "");
export const erc = new Interface([
  "function name() view returns(string)",
  "function symbol() view returns(string)",
  "function decimals() view returns(uint8)",
  "function totalSupply() view returns(uint256)",
  "function metaURI() view returns(string)",
  "function balanceOf(address) view returns(uint256)",
  "function allowance(address,address) view returns(uint256)",
  "function approve(address,uint256) returns(bool)",
]);
const common =
  "string name,string symbol,string meta,uint8 dexThresh,bytes32 salt,uint8 migratorType,address quoteToken,uint256 quoteAmt";
const extension =
  "bytes permitData,bytes32 extensionID,bytes extensionData,uint8 dexId";
const taxes =
  "uint16 buyTaxRate,uint16 sellTaxRate,uint64 taxDuration,uint64 antiFarmerDuration";
export const portal = new Interface([
  "function newTokenV6((" +
    common +
    ",address beneficiary," +
    extension +
    ",uint8 lpFeeProfile," +
    taxes +
    ",uint16 mktBps,uint16 deflationBps,uint16 dividendBps,uint16 lpBps,uint256 minimumShareBalance,address dividendToken,address commissionReceiver,uint8 tokenVersion) params) payable returns(address)",
  "function newTokenV7((" +
    common +
    "," +
    extension +
    "," +
    taxes +
    ",address commissionReceiver,uint8 tokenVersion,(uint8 feeType,uint16 bps,address marketingAddress,address dividendToken,uint256 minimumShareBalance)[4] feeConfigs) params) payable returns(address)",
  "function quoteExactInput((address inputToken,address outputToken,uint256 inputAmount)) returns(uint256)",
  "function swapExactInput((address inputToken,address outputToken,uint256 inputAmount,uint256 minOutputAmount,bytes permitData)) payable returns(uint256)",
  "function getTokenV8Safe(address) view returns((uint8 status,uint256 reserve,uint256 circulatingSupply,uint256 price,uint8 tokenVersion,uint256 r,uint256 h,uint256 k,uint256 dexSupplyThresh,address quoteTokenAddress,bool nativeToQuoteSwapEnabled,bytes32 extensionID,uint256 buyTaxRate,uint256 sellTaxRate,address pool,uint256 progress,uint8 lpFeeProfile,uint8 dexId))",
  "event TokenCreated(uint256 ts,address creator,uint256 nonce,address token,string name,string symbol,string meta)",
]);
export function predicted(kind, salt) {
  const code =
    "0x3d602d80600a3d3981f3363d3d373d3d3d363d73" +
    IMPL[kind].slice(2).toLowerCase() +
    "5af43d82803e903d91602b57fd5bf3";
  return getCreate2Address(PORTAL, salt, keccak256(code));
}
export function basis(v) {
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(String(v)))
    throw Error("Use a percentage with at most two decimal places.");
  return Number(parseUnits(String(v), 2));
}
export function buildLaunch(f, account, salt) {
  if (
    !isAddress(account) ||
    !f.name.trim() ||
    !f.symbol.trim() ||
    !cidOK(f.cid) ||
    !["standard", "tax"].includes(f.kind)
  )
    throw Error("Check the name, ticker, wallet and Flap metadata CID.");
  const quote = getAddress(f.quote || ZeroAddress),
    native = quote === ZeroAddress;
  const first = parseUnits(String(f.first || "0"), Number(f.decimals));
  if (first < 0n) throw Error("Invalid opening buy.");
  let p = {
    name: f.name.trim(),
    symbol: f.symbol.trim(),
    meta: f.cid,
    dexThresh: 1,
    salt,
    migratorType: 3,
    quoteToken: quote,
    quoteAmt: first,
    permitData: "0x",
    extensionID: ZeroHash,
    extensionData: "0x",
    dexId: 0,
    buyTaxRate: 0,
    sellTaxRate: 0,
    taxDuration: 0,
    antiFarmerDuration: 0,
    commissionReceiver: ZeroAddress,
    tokenVersion: 7,
  };
  const threshold = parseUnits(String(f.minimum || 10000), 18);
  if (threshold < parseUnits("10000", 18))
    throw Error("Holder threshold must be at least 10,000 tokens.");
  if (f.kind === "tax") {
    const buy = basis(f.buy),
      sell = basis(f.sell),
      split = [f.marketing, f.burn, f.holders, f.lp].map(basis);
    if (
      buy < 100 ||
      sell < 100 ||
      buy > 1000 ||
      sell > 1000 ||
      split.reduce((a, b) => a + b, 0) !== 10000
    )
      throw Error("Each tax must be 1–10%. Fee shares must total 100%.");
    const days = Number(f.days);
    if (!Number.isInteger(days) || days <= 0 || days > 36500)
      throw Error("Enter a positive whole number of tax days (up to 36,500).");
    Object.assign(p, {
      migratorType: 1,
      beneficiary: getAddress(f.beneficiary || account),
      lpFeeProfile: 0,
      buyTaxRate: buy,
      sellTaxRate: sell,
      taxDuration: days * 86400,
      antiFarmerDuration: 0,
      mktBps: split[0],
      deflationBps: split[1],
      dividendBps: split[2],
      lpBps: split[3],
      minimumShareBalance: threshold,
      dividendToken: quote,
      tokenVersion: 6,
    });
  } else {
    const none = [0, 0, ZeroAddress, ZeroAddress, 0n];
    p.feeConfigs = [
      [2, 10000, ZeroAddress, quote, threshold],
      none,
      none,
      none,
    ];
  }
  const expected = predicted(f.kind, salt);
  if (!expected.toLowerCase().endsWith(f.kind === "tax" ? "7777" : "8888"))
    throw Error("Invalid Flap vanity salt");
  return {
    expected,
    tx: {
      chainId: 56,
      from: account,
      to: PORTAL,
      value: (native ? first : 0n).toString(),
      data: portal.encodeFunctionData(
        f.kind === "tax" ? "newTokenV6" : "newTokenV7",
        [p],
      ),
    },
    first,
    quote,
  };
}
export function flapSwapTx(c, side, amount, min) {
  const input = side === "buy" ? c.quoteAddress : c.ca,
    output = side === "buy" ? c.ca : c.quoteAddress;
  return {
    to: PORTAL,
    chainId: 56,
    value: input === ZeroAddress ? amount.toString() : "0",
    data: portal.encodeFunctionData("swapExactInput", [
      [input, output, amount, min, "0x"],
    ]),
  };
}
