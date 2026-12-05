import assert from "node:assert/strict";
import ganache from "ganache";
import solc from "solc";
import {
  BrowserProvider,
  Contract,
  ContractFactory,
  Wallet,
  ZeroAddress,
  AbiCoder,
  getBytes,
  keccak256,
  Signature,
  parseEther,
  toQuantity,
} from "../public/js/ethers.js";
import { compileCollector } from "./compile-collector.mjs";
import { collectorAbi, VAULT_PORTAL } from "../collector.mjs";

// Mock the official portal callback in an isolated BSC EVM. No live chain or user credentials.
const sim = ganache.provider({
  chain: { chainId: 56 },
  wallet: { totalAccounts: 5, unlockedAccounts: [VAULT_PORTAL] },
  logging: { quiet: true },
});
try {
  const provider = new BrowserProvider(sim);
  const [issuer, settlement, caller, bridge] = await Promise.all(
    [0, 1, 2, 3].map((i) => provider.getSigner(i)),
  );
  const launch = await issuer.getAddress(),
    destination = await settlement.getAddress(),
    deposit = await bridge.getAddress();
  const settlerKey = new Wallet(
    sim.getInitialAccounts()[destination.toLowerCase()].secretKey,
  );
  const { contract } = compileCollector(),
    coder = AbiCoder.defaultAbiCoder();
  const factory = new ContractFactory(
    contract.abi,
    "0x" + contract.evm.bytecode.object,
    issuer,
  );
  const token = "0x1000000000000000000000000000000000007777";
  await sim.request({ method: "evm_setAccountCode", params: [token, "0x00"] });
  const source =
    "pragma solidity 0.8.39; contract Quote {mapping(address=>uint256) public balanceOf; constructor(){balanceOf[msg.sender]=50000000;} function transfer(address to,uint256 amount) external returns(bool){balanceOf[msg.sender]-=amount;balanceOf[to]+=amount;return true;}}";
  const compiled = JSON.parse(
    solc.compile(
      JSON.stringify({
        language: "Solidity",
        sources: { "Quote.sol": { content: source } },
        settings: {
          evmVersion: "paris",
          outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
        },
      }),
    ),
  ).contracts["Quote.sol"].Quote;
  const asset = await new ContractFactory(
    compiled.abi,
    "0x" + compiled.evm.bytecode.object,
    issuer,
  ).deploy();
  await asset.waitForDeployment();
  const quote = await asset.getAddress();
  await sim.request({
    method: "evm_setAccountBalance",
    params: [VAULT_PORTAL, toQuantity(parseEther("1"))],
  });
  const peerPortal = await provider.getSigner(VAULT_PORTAL);
  const vault = await factory.deploy(launch, destination, [quote]);
  await vault.waitForDeployment();
  const address = await vault.getAddress(),
    data = coder.encode(["tuple(string,uint256)"], [["@Ring_Test", 42n]]);
  assert.equal(await vault.isQuoteTokenSupported(ZeroAddress), true);
  assert.equal((await vault.vaultDataSchema()).fields.length, 2);
  await assert.rejects(
    vault.connect(caller).newVault.staticCall(token, ZeroAddress, launch, data),
  );
  await assert.rejects(
    vault
      .connect(peerPortal)
      .newVault.staticCall(token, ZeroAddress, deposit, data),
  );
  await (
    await vault.connect(peerPortal).newVault(token, ZeroAddress, launch, data)
  ).wait();
  assert.equal(await vault.xHandle(), "ring_test");
  assert.equal(await vault.xUserId(), 42n);
  await assert.rejects(
    vault
      .connect(peerPortal)
      .newVault.staticCall(token, ZeroAddress, launch, data),
  );
  await (
    await issuer.sendTransaction({ to: address, value: parseEther("1") })
  ).wait();
  const deadline = Math.floor(Date.now() / 1000) + 300,
    amount = parseEther("0.1");
  const route = [0n, deposit, amount, 10000000n, deadline, 0];
  const sig = Signature.from(
    await settlerKey.signMessage(getBytes(await vault.routeHash(route))),
  );
  await assert.rejects(
    vault
      .connect(caller)
      .settle.staticCall(
        [0n, launch, amount, 10000000n, deadline, 0],
        sig.v,
        sig.r,
        sig.s,
      ),
  );
  const before = BigInt(
    await sim.request({
      method: "eth_getBalance",
      params: [deposit, "latest"],
    }),
  );
  const successful = await (
    await vault.connect(caller).settle(route, sig.v, sig.r, sig.s)
  ).wait();
  assert.equal(
    BigInt(
      await sim.request({
        method: "eth_getBalance",
        params: [deposit, "latest"],
      }),
    ) - before,
    amount,
  );
  assert.equal(await vault.nonce(), 1n);
  assert.equal(successful.status, 1);
  await assert.rejects(
    vault.connect(caller).settle.staticCall(route, sig.v, sig.r, sig.s),
  );
  await assert.rejects(
    vault.connect(caller).recoverToSettlement.staticCall(ZeroAddress),
  );
  const preRecovery = BigInt(
    await sim.request({
      method: "eth_getBalance",
      params: [destination, "latest"],
    }),
  );
  await (await vault.recoverToSettlement(ZeroAddress)).wait();
  assert.equal(
    BigInt(
      await sim.request({
        method: "eth_getBalance",
        params: [destination, "latest"],
      }),
    ) - preRecovery,
    parseEther("0.9"),
  );
  const direct = await factory.deploy(launch, destination, [quote]);
  await direct.waitForDeployment();
  const directAddress = await direct.getAddress(),
    hash = keccak256("0x1234"),
    args = [token, quote, "ring_test", 42n, hash];
  const digest = keccak256(
    coder.encode(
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
      ["ring-flap-binding-v1", 56, directAddress, ...args],
    ),
  );
  const binding = Signature.from(
    await settlerKey.signMessage(getBytes(digest)),
  );
  await assert.rejects(
    direct
      .connect(caller)
      .bindAfterLaunch.staticCall(...args, binding.v, binding.r, binding.s),
  );
  await (
    await direct.bindAfterLaunch(...args, binding.v, binding.r, binding.s)
  ).wait();
  assert.equal(await direct.directLaunchHash(), hash);
  assert.equal(await direct.vaultQuoteToken(), quote);
  await (await asset.transfer(directAddress, 25000000n)).wait();
  const external = new Contract(directAddress, collectorAbi, caller);
  const ercRoute = [0, deposit, 10000000, 10000000, deadline, 0];
  const es = Signature.from(
    await settlerKey.signMessage(getBytes(await external.routeHash(ercRoute))),
  );
  await (await external.settle(ercRoute, es.v, es.r, es.s)).wait();
  assert.equal(await direct.nonce(), 1n);
  assert.equal(await asset.balanceOf(deposit), 10000000n);
  assert.equal(await asset.balanceOf(directAddress), 15000000n);
  console.log(
    "BSC simulation passed: factory callback, direct binding, issuer checks, immutable payee, public BNB settlement, ERC20 path, quote replay protection and fixed recovery.",
  );
} finally {
  await sim.disconnect();
}
