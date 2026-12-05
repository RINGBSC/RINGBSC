// Network identifiers used by the Pangea bridge and its source wallets.
export const bridgeNetworks = {
  bsc: {
    name: "BNB Chain",
    id: 56,
    eid: 30102,
    native: "BNB",
    rpc: "https://bsc-dataseed.bnbchain.org",
    scan: "https://bscscan.com",
  },
  base: {
    name: "Base",
    id: 8453,
    eid: 30184,
    native: "ETH",
    rpc: "https://mainnet.base.org",
    scan: "https://basescan.org",
  },
  ethereum: {
    name: "Ethereum",
    id: 1,
    eid: 30101,
    native: "ETH",
    rpc: "https://ethereum-rpc.publicnode.com",
    scan: "https://etherscan.io",
  },
  robinhood: {
    name: "Robinhood Chain",
    id: 4663,
    eid: 30416,
    native: "ETH",
    rpc: "https://rpc.mainnet.chain.robinhood.com",
    scan: "https://robin.etherscan.io",
  },
  solana: {
    name: "Solana",
    eid: 30168,
    native: "SOL",
    scan: "https://solscan.io",
  },
  elysium: {
    name: "Elysium",
    native: "LAVA",
    scan: "https://testnet.elysium.kinetiq.xyz",
  },
};
