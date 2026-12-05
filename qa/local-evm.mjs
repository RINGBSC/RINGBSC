import assert from "node:assert/strict";
import ganache from "ganache";
import { custom, keccak256, parseEther, parseTransaction } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { payoutNetwork } from "../payout-network.mjs";

const simulator = ganache.provider({
  chain: { chainId: 56 },
  wallet: { totalAccounts: 2 },
  logging: { quiet: true },
  miner: { defaultGasPrice: 100_000_000n },
});
try {
  const [sender, recipient] = Object.keys(simulator.getInitialAccounts());
  const account = privateKeyToAccount(
    simulator.getInitialAccounts()[sender].secretKey,
  );
  const network = payoutNetwork(
    new Map([
      [56, custom(simulator)],
      [
        8453,
        custom({
          request: () => {
            throw Error("Base is outside this in-memory fixture");
          },
        }),
      ],
    ]),
  );
  const signed = await network.sign(account, {
    chainId: 56,
    to: recipient,
    value: parseEther("0.01").toString(),
    data: "0x",
  });
  assert.equal(keccak256(signed.raw), signed.hash);
  assert.equal(parseTransaction(signed.raw).chainId, 56);
  const tx = { ...signed, chainId: 56 };
  assert.equal(await network.receipt(tx), null);
  await network.submit(tx);
  const receipt = await network.receipt(tx);
  assert.equal(receipt.status, "success");
  assert.equal(receipt.transactionHash, tx.hash);
  assert.equal(receipt.to.toLowerCase(), recipient.toLowerCase());
  console.log("Local EVM passed the signed transaction and receipt checks.");
} finally {
  await simulator.disconnect();
}
