import { bridgeNetworks } from "./bridge-networks.js";
import {
  S,
  t,
  $,
  esc,
  short,
  valid,
  modal,
  notify,
  kv,
  ids,
  netNames,
  scans,
  external,
} from "./ui.js";
import { formatEther, toQuantity } from "./ethers.js";
const wallets = new Map();
let adopted = null;
window.addEventListener("eip6963:announceProvider", (e) => {
  if (e.detail?.provider?.request) wallets.set(e.detail.info.uuid, e.detail);
});
window.dispatchEvent(new Event("eip6963:requestProvider"));
function changed() {
  document
    .querySelectorAll("[data-wallet]")
    .forEach(
      (b) =>
        (b.textContent = S.account
          ? short(S.account)
          : t("Connect", "连接钱包")),
    );
  document.dispatchEvent(new Event("ring:wallet"));
}
function use(p) {
  if (adopted === p) return;
  adopted = p;
  S.provider = p;
  p.on?.("accountsChanged", (a) => {
    if (adopted !== p) return;
    S.account = valid(a[0]) ? a[0] : "";
    changed();
  });
  p.on?.("chainChanged", () => {
    if (adopted === p) changed();
  });
}
export async function restore() {
  const id = localStorage.getItem("ring.wallet");
  if (!id) return;
  const selected = [...wallets.values()].find((w) => w.info.rdns === id);
  const p = selected?.provider || window.ethereum;
  if (!p) return;
  use(p);
  try {
    const a = await p.request({ method: "eth_accounts" });
    if (valid(a[0])) S.account = a[0];
    changed();
  } catch {}
}
export function connect() {
  if (S.account) {
    modal(
      t("Connected wallet", "已连接钱包"),
      kv(t("Account", "账户"), esc(S.account)) +
        '<div class="footlinks"><a class="outline" href="/app/profile?wallet=' +
        S.account +
        '">' +
        t("View profile", "查看账户") +
        '</a><button class="outline" id="disconnect">' +
        t("Disconnect Ring", "断开 Ring") +
        "</button></div>",
    );
    $("#disconnect").onclick = () => {
      localStorage.removeItem("ring.wallet");
      adopted = null;
      S.provider = null;
      S.account = "";
      changed();
      $("#dialog").close();
    };
    return;
  }
  const found = [...wallets.values()];
  if (!found.length && window.ethereum?.request)
    found.push({
      info: { name: t("Browser wallet", "浏览器钱包"), rdns: "injected" },
      provider: window.ethereum,
    });
  const d = modal(
    t("Connect a wallet", "连接钱包"),
    '<p class="note">' +
      t(
        "Choose a desktop EVM wallet. Review each transaction in your wallet.",
        "选择桌面 EVM 钱包，每笔交易均由你在钱包内确认。",
      ) +
      '</p><div class="gap"></div>' +
      (found.length
        ? found
            .map(
              (w, i) =>
                '<button class="result" data-p="' +
                i +
                '">' +
                esc(w.info.name) +
                "</button>",
            )
            .join("")
        : '<div class="msg">' +
          t(
            "No browser wallet detected. Open Ring in the browser where your wallet extension is installed.",
            "当前浏览器未检测到钱包。请在已安装钱包扩展的桌面浏览器打开 Ring。",
          ) +
          "</div>") +
      '<p class="error" id="wallet-error"></p>',
  );
  d.querySelectorAll("[data-p]").forEach(
    (b) =>
      (b.onclick = async () => {
        try {
          b.disabled = true;
          const w = found[b.dataset.p],
            a = await w.provider.request({ method: "eth_requestAccounts" });
          if (!valid(a[0])) throw Error("No EVM account selected");
          use(w.provider);
          S.account = a[0];
          localStorage.setItem("ring.wallet", w.info.rdns);
          d.close();
          changed();
        } catch (e) {
          $("#wallet-error").textContent = e.message;
        } finally {
          b.disabled = false;
        }
      }),
  );
}
export async function ensure(chain, account, switchAllowed = true) {
  const network = bridgeNetworks[chain];
  if (!network?.id) throw Error("Unsupported wallet network.");
  if (!S.provider || !valid(account))
    throw Error(t("Connect your wallet first.", "请先连接钱包。"));
  const p = S.provider;
  let id = await p.request({ method: "eth_chainId" });
  if (Number(id) !== ids[chain] && switchAllowed) {
    try {
      await p.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: toQuantity(ids[chain]) }],
      });
    } catch (e) {
      if (Number(e.code) !== 4902) throw e;
      await p.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: toQuantity(network.id),
            chainName: network.name,
            nativeCurrency: {
              name: network.native,
              symbol: network.native,
              decimals: 18,
            },
            rpcUrls: [network.rpc],
            blockExplorerUrls: [network.scan],
          },
        ],
      });
    }
    id = await p.request({ method: "eth_chainId" });
  }
  const a = await p.request({ method: "eth_accounts" });
  if (
    Number(id) !== ids[chain] ||
    a[0]?.toLowerCase() !== account.toLowerCase()
  )
    throw Error(
      t(
        "The chain or account changed. Review the quote again.",
        "链或账户已改变，请重新核对报价。",
      ),
    );
  return p;
}
const key = "ring.transactions";
export const journal = () => {
  try {
    return JSON.parse(localStorage.getItem(key) || "[]");
  } catch {
    return [];
  }
};
function record(row) {
  const all = journal();
  const i = all.findIndex((x) => x.id === row.id);
  if (i >= 0) all[i] = { ...all[i], ...row };
  else all.unshift(row);
  localStorage.setItem(key, JSON.stringify(all.slice(0, 120)));
}
export function ask(title, html, label) {
  const d = modal(
    title,
    html +
      '<div class="gap"></div><button class="primary full" id="accept">' +
      esc(label) +
      "</button>",
  );
  return new Promise((resolve) => {
    let yes = false;
    $("#accept").onclick = () => {
      yes = true;
      d.close();
    };
    d.addEventListener("close", () => resolve(yes), { once: true });
  });
}
export async function receipt(chain, account, hash) {
  const p = await ensure(chain, account, false);
  for (let i = 0; i < 46; i++) {
    const r = await p.request({
      method: "eth_getTransactionReceipt",
      params: [hash],
    });
    if (r) {
      if (Number(r.status) !== 1)
        throw Error(t("Transaction reverted on chain.", "交易在链上回滚。"));
      return r;
    }
    await new Promise((r) => setTimeout(r, 1800));
  }
  throw Error(
    t(
      "Confirmation pending. The transaction hash is saved in Profile.",
      "等待确认。交易哈希已保存在账户页面。",
    ),
  );
}
async function executeSteps({
  chain,
  account,
  steps,
  title,
  summary,
  id,
  expires = Date.now() + 60000,
  onBroadcast,
}) {
  if (!steps.length) throw Error("No executable transaction in the quote");
  const found = journal().find((x) => x.id === id);
  if (found && ["awaiting-wallet", "sent", "unknown"].includes(found.state))
    throw Error(
      t(
        "An earlier request is pending. Check Profile and your wallet before retrying.",
        "已有请求等待确认，请先检查账户页和钱包。",
      ),
    );
  let p = await ensure(chain, account);
  for (let i = 0; i < steps.length; i++) {
    const { tx, label } = steps[i];
    if (
      (tx.chainId != null && Number(tx.chainId) !== ids[chain]) ||
      !valid(tx.to) ||
      !/^0x(?:[0-9a-fA-F]{2})*$/.test(tx.data || "0x") ||
      (tx.from && tx.from.toLowerCase() !== account.toLowerCase())
    )
      throw Error("Transaction does not match the selected network or wallet");
    const call = {
      from: account,
      to: tx.to,
      data: tx.data || "0x",
      value: toQuantity(BigInt(tx.value || 0)),
    };
    if (Date.now() > expires)
      throw Error(
        t("Quote expired. Request a fresh quote.", "报价已过期，请重新报价。"),
      );
    const simulated = await p.request({
      method: "eth_call",
      params: [call, "latest"],
    });
    if (steps[i].checkBool && simulated !== "0x" && BigInt(simulated) === 0n)
      throw Error("Token transfer was refused.");
    if (
      steps[i].expected &&
      !String(simulated)
        .toLowerCase()
        .endsWith(steps[i].expected.slice(2).toLowerCase())
    )
      throw Error("Flap returned a different token address in simulation.");
    const gas = await p.request({ method: "eth_estimateGas", params: [call] });
    const gasPrice = await p.request({ method: "eth_gasPrice" });
    const unit = bridgeNetworks[chain].native;
    const html =
      summary +
      kv(t("Network", "网络"), netNames[chain]) +
      kv(t("Wallet", "钱包"), esc(account)) +
      kv(t("Contract / recipient", "合约 / 收款地址"), esc(tx.to)) +
      kv(
        t("Native value", "原生币金额"),
        formatEther(BigInt(tx.value || 0)) + " " + unit,
      ) +
      kv(
        t("Estimated gas fee", "预估 Gas 费用"),
        formatEther(BigInt(gas) * BigInt(gasPrice)) + " " + unit,
      ) +
      '<details class="details"><summary>Calldata</summary><p class="mono">' +
      esc(call.data) +
      "</p></details>";
    if (
      !(await ask(
        title + " · " + (i + 1) + "/" + steps.length,
        html,
        label || t("Confirm in wallet", "在钱包确认"),
      ))
    )
      throw Error(t("Review closed.", "已关闭确认窗口。"));
    if (Date.now() > expires) throw Error("Quote expired");
    p = await ensure(chain, account, false);
    record({
      id,
      state: "awaiting-wallet",
      title,
      chain,
      account,
      step: i + 1,
      time: Date.now(),
      hash: null,
      to: tx.to,
      value: call.value,
      data: call.data,
    });
    let hash;
    try {
      hash = await p.request({ method: "eth_sendTransaction", params: [call] });
    } catch (e) {
      record({ id, state: Number(e.code) === 4001 ? "cancelled" : "unknown" });
      throw e;
    }
    record({ id, state: "sent", hash });
    onBroadcast?.(hash, i);
    notify(
      t(
        "Transaction sent. Waiting for confirmation…",
        "交易已提交，等待链上确认…",
      ),
    );
    try {
      await receipt(chain, account, hash);
    } catch (e) {
      if (/reverted|回滚/.test(e.message)) record({ id, state: "reverted" });
      throw e;
    }
    record({ id, state: "confirmed", hash });
    if (i === steps.length - 1) return hash;
  }
}
export function txLink(chain, hash) {
  return hash && scans[chain]
    ? external(scans[chain] + "/tx/" + encodeURIComponent(hash), short(hash))
    : "—";
}

export function sendSteps(spec) {
  const run = () => executeSteps(spec);
  if (!navigator.locks) return run();
  return navigator.locks.request(
    "ring:" + spec.id,
    { ifAvailable: true },
    (lock) => {
      if (!lock)
        throw Error(
          t(
            "This request is already open in another Ring tab.",
            "另一个 Ring 标签页正在处理此操作。",
          ),
        );
      return run();
    },
  );
}
export async function reconcile(row, enteredHash) {
  const hash = row.hash || enteredHash;
  if (!/^0x[0-9a-f]{64}$/i.test(hash || ""))
    throw Error(
      t(
        "Enter the transaction hash from your wallet.",
        "请填写钱包记录中的交易哈希。",
      ),
    );
  const p = await ensure(row.chain, row.account),
    tx = await p.request({
      method: "eth_getTransactionByHash",
      params: [hash],
    });
  if (
    !tx ||
    tx.from.toLowerCase() !== row.account.toLowerCase() ||
    !row.to ||
    tx.to?.toLowerCase() !== row.to.toLowerCase() ||
    tx.input !== row.data ||
    BigInt(tx.value) !== BigInt(row.value)
  )
    throw Error(
      t(
        "This transaction does not match the saved request.",
        "此交易与已保存的请求不匹配。",
      ),
    );
  const r = await p.request({
    method: "eth_getTransactionReceipt",
    params: [hash],
  });
  record({
    id: row.id,
    hash,
    state: r ? (Number(r.status) === 1 ? "confirmed" : "reverted") : "sent",
  });
  return r;
}
