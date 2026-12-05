import { Interface } from "./ethers.js";

const routeTuple =
  "(uint256 nonce,address deposit,uint256 amount,uint256 minimumOut,uint64 deadline,uint8 kind)";
export const collectorAbi = new Interface([
  "function issuer() view returns(address)",
  "function settlementWallet() view returns(address)",
  "function taxToken() view returns(address)",
  "function vaultQuoteToken() view returns(address)",
  "function xHandle() view returns(string)",
  "function xUserId() view returns(uint64)",
  "function directLaunchHash() view returns(bytes32)",
  "function bindingBlock() view returns(uint256)",
  "function nonce() view returns(uint256)",
  "function isQuoteTokenSupported(address) view returns(bool)",
  "function routeHash(" + routeTuple + " r) view returns(bytes32)",
  "function settle(" + routeTuple + " r,uint8 v,bytes32 sigR,bytes32 sigS)",
  "function bindAfterLaunch(address token,address quote,string handle,uint64 xid,bytes32 hash,uint8 v,bytes32 r,bytes32 s)",
  "event Settled(uint256 indexed nonce,address indexed deposit,address indexed caller,uint256 amount,uint256 minimumOut,uint8 kind)",
]);
