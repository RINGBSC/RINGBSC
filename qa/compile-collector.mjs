import { readFileSync } from "node:fs";
import solc from "solc";

export function compileCollector() {
  if (!solc.version().startsWith("0.8.39+"))
    throw Error("Use the pinned Solidity compiler");
  const file = "RingTaxCollector.sol";
  const source = readFileSync(
    new URL("../contracts/" + file, import.meta.url),
    "utf8",
  );
  const input = {
    language: "Solidity",
    sources: { [file]: { content: source } },
    settings: {
      evmVersion: "paris",
      optimizer: { enabled: true, runs: 200 },
      outputSelection: {
        "*": {
          "*": [
            "abi",
            "metadata",
            "evm.bytecode.object",
            "evm.deployedBytecode.object",
            "evm.deployedBytecode.immutableReferences",
          ],
        },
      },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  for (const error of output.errors || [])
    if (error.severity === "error") throw Error(error.formattedMessage);
  return {
    contract: output.contracts[file].RingTaxCollector,
    input,
    version: solc.version(),
  };
}
