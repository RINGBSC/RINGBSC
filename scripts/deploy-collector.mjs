// Deploys only RingTaxCollector. This script has no token-issuance or trading entry point.
import {
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  lstatSync,
  existsSync,
} from "node:fs";
import { parseEnv } from "node:util";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import {
  createPublicClient,
  http,
  getContractAddress,
  isAddress,
  zeroAddress,
  keccak256,
  encodeDeployData,
  parseEther,
  formatEther,
  parseTransaction,
  getAddress,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { bsc } from "viem/chains";
import { compileCollector } from "../qa/compile-collector.mjs";

const [command, planFile, configFile] = process.argv.slice(2);
const fail = (message) => {
  throw new Error(message);
};
const save = (file, value) => {
  mkdirSync(dirname(file), { recursive: true });
  const temp = file + ".tmp-" + process.pid;
  writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
  renameSync(temp, file);
};
async function main() {
  if (!["plan", "estimate", "deploy"].includes(command) || !planFile)
    fail(
      "Expected plan, estimate or deploy, followed by a local plan filename",
    );
  const envFile = join(homedir(), ".config/ringbsc/collector-deploy.env");
  const info = lstatSync(envFile);
  if (!info.isFile() || info.uid !== process.getuid() || info.mode & 0o077)
    fail("Secure the local deploy configuration");
  const env = parseEnv(readFileSync(envFile, "utf8")),
    raw = (env.RING_DEPLOYER_PRIVATE_KEY || "").replace(/^0x/i, "");
  if (
    !/^[0-9a-f]{64}$/i.test(raw) ||
    env.RING_BSC_CHAIN_ID !== "56" ||
    !isAddress(env.RING_LAUNCHER_ADDRESS, { strict: false })
  )
    fail("Invalid local deployment configuration");
  const account = privateKeyToAccount("0x" + raw),
    issuer = getAddress(env.RING_LAUNCHER_ADDRESS.toLowerCase());
  const client = createPublicClient({
    chain: bsc,
    transport: http(env.RING_BSC_RPC, { timeout: 18000, retryCount: 1 }),
  });
  if ((await client.getChainId()) !== 56) fail("Expected BSC mainnet");
  const { contract, version } = compileCollector();
  if (command === "plan") {
    if (existsSync(planFile)) fail("An existing deployment plan is present");
    const [nonce, market, config] = await Promise.all([
      client.getTransactionCount({
        address: account.address,
        blockTag: "pending",
      }),
      fetch("https://ringbsc.fun/api/stocks").then((r) => r.json()),
      fetch("https://ringbsc.fun/api/xmoney/config").then((r) => r.json()),
    ]);
    if (
      !config.enabled ||
      config.preview ||
      !config.assets.includes(zeroAddress)
    )
      fail("Settlement service is not live");
    const supported = new Set(config.assets.map((a) => a.toLowerCase()));
    const quotes = Array.from(
      new Map(
        market.tokens
          .filter(
            (t) =>
              isAddress(t.address, { strict: false }) &&
              supported.has(t.address.toLowerCase()),
          )
          .map((t) => [
            t.address.toLowerCase(),
            { symbol: t.symbol, address: t.address.toLowerCase() },
          ]),
      ).values(),
    );
    if (!quotes.some((t) => t.address === zeroAddress))
      fail("BNB missing from official asset catalog");
    const plan = {
      chainId: 56,
      deployer: account.address,
      issuer,
      nonce,
      address: getContractAddress({
        from: account.address,
        nonce: BigInt(nonce),
      }),
      quotes,
      compiler: version,
      creationHash: keccak256("0x" + contract.evm.bytecode.object),
    };
    save(planFile, plan);
    console.log(
      "Prepared BSC collector deployment. Supported Flap quote assets:",
      quotes.length,
    );
    return;
  }
  if (!configFile) fail("Expected a public receipt output filename");
  const plan = JSON.parse(readFileSync(planFile));
  if (
    plan.chainId !== 56 ||
    plan.deployer !== account.address ||
    plan.issuer !== issuer ||
    plan.address !==
      getContractAddress({
        from: account.address,
        nonce: BigInt(plan.nonce),
      }) ||
    !isAddress(plan.settlementWallet) ||
    plan.settlementWallet.toLowerCase() === issuer.toLowerCase() ||
    plan.creationHash !== keccak256("0x" + contract.evm.bytecode.object)
  )
    fail("Plan does not match the verified release");
  const args = [
    issuer,
    plan.settlementWallet,
    plan.quotes.map((t) => t.address).filter((a) => a !== zeroAddress),
  ];
  const data = encodeDeployData({
    abi: contract.abi,
    bytecode: "0x" + contract.evm.bytecode.object,
    args,
  });
  const journalFile = planFile + ".signed";
  let signed, hash;
  if (existsSync(journalFile)) {
    const j = JSON.parse(readFileSync(journalFile));
    signed = j.raw;
    hash = keccak256(signed);
    const decoded = parseTransaction(signed);
    if (
      hash !== j.hash ||
      decoded.to ||
      decoded.chainId !== 56 ||
      decoded.nonce !== plan.nonce ||
      decoded.data !== data ||
      (decoded.value || 0n) !== 0n
    )
      fail("Journal and release differ");
  } else {
    if (
      (await client.getTransactionCount({
        address: account.address,
        blockTag: "pending",
      })) !== plan.nonce ||
      (await client.getBytecode({ address: plan.address }))
    )
      fail("Deployer nonce or planned address has changed");
    const estimate = await client.estimateGas({
      account: account.address,
      data,
      value: 0n,
    });
    const gas = (estimate * 115n) / 100n + 10000n,
      gasPrice = await client.getGasPrice(),
      maxFee = gas * gasPrice;
    if (
      maxFee > parseEther("0.005") ||
      (await client.getBalance({ address: account.address })) < maxFee
    )
      fail(
        "Deployment gas exceeds the local 0.005 BNB limit or wallet balance",
      );
    console.log(
      "BSC deployment estimate",
      String(estimate),
      "gas; maximum fee",
      formatEther(maxFee),
      "BNB",
    );
    if (command === "estimate") return;
    signed = await account.signTransaction({
      type: "legacy",
      chainId: 56,
      nonce: plan.nonce,
      gas,
      gasPrice,
      data,
      value: 0n,
    });
    hash = keccak256(signed);
    save(journalFile, { raw: signed, hash });
  }
  if (command !== "deploy") return;
  let receipt = await client.getTransactionReceipt({ hash }).catch(() => null);
  if (!receipt) {
    const pending = await client.getTransaction({ hash }).catch(() => null);
    if (!pending) {
      try {
        await client.sendRawTransaction({ serializedTransaction: signed });
      } catch (e) {
        if (
          !/already known|known transaction/i.test(
            e.shortMessage + " " + e.details,
          )
        )
          throw Error(
            "Deployment broadcast unresolved; use the existing local journal to reconcile",
          );
      }
    }
    receipt = await client.waitForTransactionReceipt({
      hash,
      confirmations: 3,
      timeout: 150000,
    });
  }
  if (
    receipt.status !== "success" ||
    receipt.contractAddress?.toLowerCase() !== plan.address.toLowerCase()
  )
    fail("Deployment receipt is unsuccessful or address differs");
  const code = await client.getBytecode({
    address: plan.address,
    blockNumber: receipt.blockNumber,
  });
  const masked = Buffer.from(code.slice(2), "hex");
  for (const refs of Object.values(
    contract.evm.deployedBytecode.immutableReferences,
  ))
    for (const r of refs) masked.fill(0, r.start, r.start + r.length);
  if (masked.toString("hex") !== contract.evm.deployedBytecode.object)
    fail("Runtime differs from compiled source");
  const read = (functionName, args = []) =>
    client.readContract({
      address: plan.address,
      abi: contract.abi,
      functionName,
      args,
      blockNumber: receipt.blockNumber,
    });
  if (
    (await read("issuer")).toLowerCase() !== issuer.toLowerCase() ||
    (await read("settlementWallet")).toLowerCase() !==
      plan.settlementWallet.toLowerCase() ||
    (await read("taxToken")) !== zeroAddress
  )
    fail("Constructor values did not verify");
  for (const t of plan.quotes)
    if (!(await read("isQuoteTokenSupported", [t.address])))
      fail("Missing quote support");
  const result = {
    chainId: 56,
    address: plan.address,
    issuer,
    settlementWallet: plan.settlementWallet,
    codeHash: keccak256(code),
    transactionHash: hash,
    block: Number(receipt.blockNumber),
    blockHash: receipt.blockHash,
    gasPaidBNB: formatEther(receipt.gasUsed * receipt.effectiveGasPrice),
    quotes: plan.quotes,
    compiler: version,
  };
  save(configFile, result);
  console.log(
    "Verified BSC collector",
    result.address,
    "transaction",
    hash,
    "fee",
    result.gasPaidBNB,
    "BNB",
  );
}
main().catch((e) => {
  const text = String(
    e.shortMessage || e.message || "Deployment not completed",
  ).replace(/0x[0-9a-fA-F]{64,}/g, "[value omitted]");
  console.error(text.split("\n")[0].slice(0, 220));
  process.exitCode = 1;
});
