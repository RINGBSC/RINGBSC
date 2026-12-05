import { keccak256, getBytes, hexlify } from "./ethers.js";
import { PORTAL, IMPL, predicted } from "./flap.js";
self.onmessage = ({ data: kind }) => {
  const impl = IMPL[kind];
  if (!impl) return;
  const buffer = new Uint8Array(85);
  buffer[0] = 255;
  buffer.set(getBytes(PORTAL), 1);
  const salt = crypto.getRandomValues(new Uint8Array(32));
  buffer.set(
    getBytes(
      keccak256(
        "0x3d602d80600a3d3981f3363d3d373d3d3d363d73" +
          impl.slice(2).toLowerCase() +
          "5af43d82803e903d91602b57fd5bf3",
      ),
    ),
    53,
  );
  const end = kind === "tax" ? "7777" : "8888";
  for (let i = 0; ; i++) {
    buffer.set(salt, 21);
    if (keccak256(buffer).endsWith(end)) {
      const s = hexlify(salt);
      self.postMessage({ salt: s, expected: predicted(kind, s) });
      break;
    }
    for (let j = 31; j >= 0; j--) {
      salt[j] = (salt[j] + 1) & 255;
      if (salt[j]) break;
    }
  }
};
