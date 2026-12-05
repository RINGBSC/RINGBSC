import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  openSync,
  closeSync,
  fsyncSync,
  writeFileSync,
  existsSync,
  linkSync,
  unlinkSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPayoutSeed } from "../xmoney.mjs";

const folder =
  process.env.RING_STATE_DIR ||
  fileURLToPath(new URL("../runtime/", import.meta.url));
const dest =
  process.env.RING_PAYOUT_SEED_FILE ||
  path.join(folder, "payout-keys", "settlement.seed");
const file = path.join(folder, "ring.sqlite");
mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
if (!existsSync(dest)) {
  if (existsSync(file)) {
    const db = new DatabaseSync(file);
    try {
      if (
        db
          .prepare("SELECT 1 FROM sqlite_master WHERE name='xmoney_meta'")
          .get() &&
        db.prepare("SELECT 1 FROM xmoney_meta").get()
      )
        throw Error("Restore your existing settlement seed from backup");
    } finally {
      db.close();
    }
  }
  const tmp = dest + "." + randomBytes(8).toString("hex");
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeFileSync(fd, randomBytes(32).toString("hex"));
    fsyncSync(fd);
    closeSync(fd);
    try {
      linkSync(tmp, dest);
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  } finally {
    unlinkSync(tmp);
  }
}
loadPayoutSeed(dest);
console.log("Ring settlement key ready");
