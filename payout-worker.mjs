import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { zeroAddress } from "viem";
import { MIN_USDC } from "./xmoney.mjs";

const formatJob = (job) =>
  JSON.stringify(job, (_, v) => (typeof v === "bigint" ? v.toString() : v));
const allowedStates = new Set([
  "awaiting-buyer",
  "matched",
  "delivering",
  "delivered",
  "returned",
]);
export function provenCents(order) {
  const seen = new Set();
  let cents = 0;
  for (const f of order.fills || []) {
    if (
      !f.fulfilledAt ||
      !f.paymentId ||
      seen.has(f.paymentId) ||
      (f.paidCurrency || f.currency) !== "USD" ||
      !Number.isFinite(f.fiatPaid) ||
      f.fiatPaid < 0
    )
      continue;
    seen.add(f.paymentId);
    cents += Math.round(f.fiatPaid * 100);
  }
  return cents;
}
export function createWorker(db, payouts, network, clock = Date.now) {
  function write(collector, stage, job = {}, delay = 0, note = "") {
    db.prepare(
      "UPDATE xmoney_workers SET stage=?,job=?,next_run=?,note=? WHERE collector=?",
    ).run(stage, formatJob(job), clock() + delay, note, collector);
  }
  async function identityOK(row) {
    try {
      return (await network.identify(row.handle)).xid === row.xid;
    } catch (error) {
      if (error.code === "X_NOT_FOUND") return false;
      throw error;
    }
  }
  async function tick(row) {
    const address = row.collector,
      account = payouts.derive(row);
    if (account.address !== address) throw Error("Settlement key mismatch");
    db.prepare("INSERT OR IGNORE INTO xmoney_workers(collector) VALUES(?)").run(
      address,
    );
    const record = db
      .prepare("SELECT * FROM xmoney_workers WHERE collector=?")
      .get(address);
    const job = JSON.parse(record.job);
    if (record.next_run > clock()) return;
    if (record.stage === "idle") {
      const b = await network.balances(address, row);
      db.prepare(
        "UPDATE xmoney_workers SET bnb=?,usdc=?,asset_balance=?,observed=? WHERE collector=?",
      ).run(
        String(b.bnb),
        String(b.usdc),
        String(b.source ?? b.bnb),
        clock(),
        address,
      );
      if (
        !row.externalVault &&
        b.usdc < MIN_USDC &&
        (row.quote === zeroAddress
          ? b.bnb < 1000000000000000n
          : b.source === 0n)
      )
        return write(address, "idle", {}, 60000);
      if (!(await identityOK(row)))
        return write(address, "idle", {}, 300000, "identity");
      if (b.usdc >= MIN_USDC && b.gas >= (await network.baseGasFloor())) {
        const txs = await network.prepareSale(b.usdc, row.handle);
        return write(address, "transactions", {
          kind: "sale",
          txs,
          index: 0,
          amount: String(b.usdc),
        });
      }
      if (
        row.externalVault &&
        network.vaultSettlement &&
        b.bnb >= (await network.sourceGasFloor())
      ) {
        const plan = await network.vaultSettlement(row);
        if (plan)
          return write(address, "transactions", {
            kind: "bridge",
            route: { ...plan.bridge, deadline: plan.deadline * 1000 },
            txs: [
              {
                chainId: 56,
                to: row.externalVault,
                data: plan.data,
                value: "0",
              },
            ],
            index: 0,
          });
      }
      // Keep the external wallet's BSC balance available for gas; its tax asset lives in the vault.
      if (row.externalVault) return write(address, "idle", {}, 60000);
      if (row.quote !== zeroAddress && b.bnb < (await network.sourceGasFloor()))
        return write(address, "idle", {}, 60000, "source_gas");
      const route = await network.prepareBridge(address, b, row);
      if (!route)
        return write(
          address,
          "idle",
          {},
          90000,
          b.usdc >= MIN_USDC ? "gas" : "",
        );
      return write(address, "transactions", {
        kind: "bridge",
        route,
        index: 0,
        txs: [network.bridgeTx(row, route)],
      });
    }
    if (record.stage === "bridging") {
      const state = await network.bridgeStatus(job.route);
      if (state === "SUCCESS") return write(address, "idle", {}, 15000);
      if (state === "REFUNDED")
        return write(address, "idle", {}, 3600000, "bridge_refunded");
      if (["FAILED", "INCOMPLETE_DEPOSIT"].includes(state))
        return write(address, "bridging", job, 600000, "bridge_review");
      return write(address, "bridging", job, 30000);
    }
    if (record.stage !== "transactions") return;
    const tx = job.txs[job.index];
    if (!job.signed) {
      if (job.kind === "bridge" && job.route.deadline < clock() + 90000)
        return write(address, "idle", {}, 30000);
      if (job.kind === "sale" && !(await identityOK(row)))
        return write(address, "idle", {}, 300000, "identity");
      const signed = await network.sign(account, tx);
      // Commit the exact raw transaction and hash before the first network submission.
      return write(address, "transactions", {
        ...job,
        signed: { ...signed, chainId: tx.chainId },
      });
    }
    const receipt = await network.receipt(job.signed);
    if (!receipt) {
      if (job.kind === "bridge" && job.route.deadline < clock())
        return write(
          address,
          "transactions",
          job,
          90000,
          "expired_signed_route",
        );
      if (job.kind === "sale" && !(await identityOK(row)))
        return write(address, "transactions", job, 120000, "identity");
      await network.submit(job.signed);
      return write(address, "transactions", job, 12000);
    }
    if (receipt.pending) return write(address, "transactions", job, 12000);
    if (receipt.status !== "success")
      return write(address, "idle", {}, 180000, "reverted");
    if (job.index + 1 < job.txs.length) {
      return write(address, "transactions", {
        ...job,
        index: job.index + 1,
        signed: null,
      });
    }
    if (job.kind === "bridge")
      return write(
        address,
        "bridging",
        { route: job.route, hash: receipt.transactionHash },
        10000,
      );
    if (job.kind === "withdraw")
      return write(address, "idle", {}, 60000, "identity");
    const id = network.depositId(receipt);
    db.exec("BEGIN IMMEDIATE");
    try {
      db.prepare(
        "INSERT INTO xmoney_orders(id,collector,amount,state,updated,tx) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
      ).run(
        id,
        address,
        job.amount,
        "awaiting-buyer",
        clock(),
        receipt.transactionHash,
      );
      write(address, "idle", {}, 15000);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  async function observeOrder(stored, row) {
    const order = await network.order(stored.id);
    if (
      !allowedStates.has(order.state) ||
      order.depositId !== stored.id ||
      BigInt(order.totalAmount) !== BigInt(stored.amount)
    )
      throw Error("Unexpected Peer order state");
    const complete =
      order.fills
        .filter((f) => f.fulfilledAt)
        .every((f) => f.fiatPaid != null && f.paymentId) &&
      (BigInt(order.filledAmount ?? 0) === 0n ||
        order.fills.some((f) => f.fulfilledAt));
    db.prepare(
      "UPDATE xmoney_orders SET state=?,paid_cents=MAX(paid_cents,?),updated=?,reconciled=? WHERE id=?",
    ).run(
      order.state,
      provenCents(order),
      clock(),
      Number(complete),
      stored.id,
    );
    if (
      ["delivered", "returned"].includes(order.state) ||
      !order.nextActions?.includes("withdraw")
    )
      return;
    const state = db
      .prepare("SELECT stage FROM xmoney_workers WHERE collector=?")
      .get(row.collector);
    if (state?.stage === "idle" && !(await identityOK(row))) {
      const txs = await network.prepareWithdraw(stored.id);
      if (txs.length)
        write(row.collector, "transactions", {
          kind: "withdraw",
          txs,
          index: 0,
        });
    }
  }
  let running = false;
  async function run() {
    if (running) return;
    running = true;
    try {
      const rows = payouts.active();
      const routes = new Map(rows.map((r) => [r.collector, r]));
      const orders = db
        .prepare(
          "SELECT * FROM xmoney_orders WHERE (state NOT IN ('delivered','returned') OR reconciled=0) AND updated<? ORDER BY updated LIMIT 30",
        )
        .all(clock() - 60000);
      for (const stored of orders) {
        if (!routes.has(stored.collector)) continue;
        try {
          await observeOrder(stored, routes.get(stored.collector));
        } catch {
          db.prepare("UPDATE xmoney_orders SET updated=? WHERE id=?").run(
            clock(),
            stored.id,
          );
        }
      }
      for (const row of rows) {
        try {
          await tick(row);
        } catch (error) {
          console.warn(
            "Ring payout retry",
            row.token,
            String(error.code || error.name || "NetworkError").slice(0, 58),
          );
          db.prepare(
            "UPDATE xmoney_workers SET next_run=?,note='retry' WHERE collector=?",
          ).run(clock() + 90000, row.collector);
        }
      }
    } finally {
      running = false;
    }
  }
  return { run, tick, observeOrder };
}
export function startPayoutWorker(folder, worker) {
  // A dedicated SQLite handle holds the OS lock until process exit, even across rolling restarts.
  const lock = new DatabaseSync(path.join(folder, "xmoney-worker-lock.sqlite"));
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch (error) {
    lock.close();
    throw Error("Another Ring settlement worker owns this state directory", {
      cause: error,
    });
  }
  const poll = () =>
    worker.run().catch(() => console.warn("Ring payout scheduler will retry"));
  const timer = setInterval(poll, 6000);
  timer.unref();
  poll();
  return {
    stop() {
      clearInterval(timer);
      lock.close();
    },
  };
}
