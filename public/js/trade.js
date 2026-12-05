import {
  S,
  t,
  $,
  esc,
  ic,
  net,
  netNames,
  ids,
  scans,
  avatar,
  short,
  valid,
  n,
  compact,
  usd,
  age,
  kv,
  empty,
  api,
  external,
  ref,
  searchDialog,
  href,
  notify,
  stamp,
} from "./ui.js";
import { connect, ensure, sendSteps, txLink, journal } from "./wallet.js";
import { PORTAL, NATIVE, erc, flapSwapTx } from "./flap.js";
import { parseUnits, formatUnits, Interface, isAddress } from "./ethers.js";
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const preferred = () =>
  S.market.project ||
  S.market.coins.find((c) => c.status === 1) ||
  S.market.coins[0];
const unit = (v, d) => {
  if (!/^\d+(?:\.\d+)?$/.test(v) || v.split(".")[1]?.length > d)
    throw Error(
      t(
        "Enter a valid amount within the token precision.",
        "请输入符合代币精度的金额。",
      ),
    );
  const x = parseUnits(v, d);
  if (x <= 0n)
    throw Error(t("Amount must be greater than zero.", "金额必须大于零。"));
  return x;
};
export function tradeWidget(host, initial, compactView = false) {
  let c = initial || preferred(),
    side = "buy",
    amount = "0.01",
    slip = "1",
    timer = 0,
    generation = 0,
    current = null,
    busy = false;
  function render() {
    const quote = c.quote || t("Pair", "报价币"),
      pay = side === "buy" ? quote : c.symbol,
      get = side === "buy" ? c.symbol : quote;
    host.innerHTML =
      '<div class="centerbox" ' +
      (compactView ? 'style="margin:0;width:100%"' : "") +
      ">" +
      (!compactView
        ? "<h1>" +
          t("Swap", "兑换") +
          '</h1><p class="muted">' +
          t(
            "Trade tokens through their BNB Chain pools.",
            "通过代币各自的币安链资金池兑换。",
          ) +
          "</p>"
        : "") +
      '<div class="panel swapbox"><div class="between"><div class="seg"><button data-side="buy" class="' +
      (side === "buy" ? "sel" : "") +
      '">' +
      t("Buy", "买入") +
      '</button><button data-side="sell" class="' +
      (side === "sell" ? "sel" : "") +
      '">' +
      t("Sell", "卖出") +
      '</button></div><label class="note">' +
      t("Slippage", "滑点") +
      ' <input id="slip" aria-label="Slippage percent" style="width:43px;text-align:center;border:1px solid var(--rule);border-radius:6px;background:var(--soft)" value="' +
      esc(slip) +
      '"> %</label></div><div class="amountbox"><label for="amount">' +
      t("You pay", "你支付") +
      '</label><div class="between"><input id="amount" inputmode="decimal" value="' +
      esc(amount) +
      '"><button class="outline" data-asset>' +
      (side === "buy" ? net("bsc") : avatar(c, "mini")) +
      " " +
      esc(pay) +
      '</button></div></div><button class="flip" aria-label="' +
      t("Reverse direction", "反转方向") +
      '" id="flip">⇅</button><div class="amountbox"><label>' +
      t("You get", "你获得") +
      '</label><div class="between"><span class="output" id="out">…</span><button class="outline" data-asset>' +
      (side === "buy" ? avatar(c, "mini") : net("bsc")) +
      " " +
      esc(get) +
      '</button></div></div><div class="gap"></div><div class="between small"><span>' +
      net("bsc") +
      " BNB Chain</span><b>" +
      "Flap Portal" +
      '</b></div><div id="quoteInfo" class="note"></div><button class="primary largebtn" id="swapAction">' +
      (S.account
        ? t("Review swap", "核对兑换")
        : t("Connect a wallet", "连接钱包")) +
      '</button><p class="note" id="swapFeedback" role="status"></p></div></div>';
    const getEl = (s) => $(s, host);
    host.querySelectorAll("[data-side]").forEach(
      (b) =>
        (b.onclick = () => {
          if (busy) return;
          side = b.dataset.side;
          render();
        }),
    );
    getEl("#flip").onclick = () => {
      if (!busy) {
        side = side === "buy" ? "sell" : "buy";
        render();
      }
    };
    host.querySelectorAll("[data-asset]").forEach(
      (b) =>
        (b.onclick = () => {
          if (busy) return;
          if (compactView) {
            location.assign("/app/swap?coin=" + encodeURIComponent(c.slug));
            return;
          }
          searchDialog(
            (x) => {
              c = x;
              history.replaceState(
                null,
                "",
                "/app/swap?coin=" + encodeURIComponent(c.slug),
              );
              render();
            },
            (c) => !!c.ca,
          );
        }),
    );
    getEl("#amount").oninput = (e) => {
      amount = e.target.value;
      queue();
    };
    getEl("#slip").oninput = (e) => {
      slip = e.target.value;
      queue();
    };
    getEl("#swapAction").onclick = execute;
    queue();
  }
  function queue() {
    clearTimeout(timer);
    current = null;
    const id = ++generation;
    $("#out", host).textContent = "…";
    $("#quoteInfo", host).textContent = t(
      "Reading pool quote…",
      "读取资金池报价…",
    );
    timer = setTimeout(() => preview(id), 360);
  }
  async function preview(id) {
    try {
      if (!c.quoteAddress || c.quoteDecimals == null) {
        const updated = await api("asset?token=" + c.ca);
        if (id !== generation) return;
        Object.assign(c, updated);
        render();
        return;
      }
      const bps = unit(slip, 2);
      if (bps > 1500n) throw Error("Slippage maximum 15%");
      const dec = side === "buy" ? c.quoteDecimals : 18;
      const input = unit(amount, dec);
      const body = {
        slug: c.slug,
        side,
        amount: input.toString(),
        slippageBps: Number(bps),
        ...(S.account ? { user: S.account } : {}),
      };
      let output, min, d, sym;
      const raw = await api("flap-quote", body);
      output = BigInt(raw.amount);
      min = (output * (10000n - bps)) / 10000n;
      d = side === "buy" ? 18 : c.quoteDecimals;
      sym = side === "buy" ? c.symbol : c.quote;
      if (id !== generation) return;
      if (min <= 0n) throw Error("Amount is too small");
      current = { body, input, min, d, sym, at: Date.now() };
      $("#out", host).textContent = n(formatUnits(output, d), 8);
      $("#quoteInfo", host).innerHTML = kv(
        t("Minimum received", "最低到账"),
        n(formatUnits(min, d), 10) + " " + esc(sym),
      );
    } catch (e) {
      if (id !== generation) return;
      $("#out", host).textContent = "—";
      $("#quoteInfo", host).innerHTML =
        '<p class="msg">' +
        esc(e.message) +
        "</p>" +
        (c.status === 4
          ? external(
              "https://flap.sh/bnb/" + c.ca,
              t("Trade on Flap", "前往 Flap 交易"),
            )
          : "");
    }
  }
  async function execute() {
    if (!S.account) {
      connect();
      return;
    }
    if (busy) return;
    if (!current || Date.now() - current.at > 45000) {
      queue();
      notify(
        t(
          "Refreshing quote. Review the new minimum.",
          "正在更新报价，请核对新的最低到账。",
        ),
      );
      return;
    }
    const r = current,
      wallet = S.account,
      selected = c,
      ss = side,
      ver = generation;
    const btn = $("#swapAction", host);
    busy = true;
    btn.disabled = true;
    host.inert = true;
    try {
      const p = await ensure("bsc", wallet);
      let steps,
        minimum = r.min;
      {
        const tx = flapSwapTx(selected, ss, r.input, r.min);
        steps = [];
        const inputToken = ss === "buy" ? selected.quoteAddress : selected.ca;
        if (!same(inputToken, NATIVE)) {
          const raw = await p.request({
            method: "eth_call",
            params: [
              {
                to: inputToken,
                data: erc.encodeFunctionData("allowance", [wallet, PORTAL]),
              },
              "latest",
            ],
          });
          if (BigInt(raw) < r.input)
            steps.push({
              tx: {
                to: inputToken,
                chainId: 56,
                data: erc.encodeFunctionData("approve", [PORTAL, r.input]),
              },
              label: t("Approve exact amount", "授权本次金额"),
            });
        }
        steps.push({ tx, label: t("Confirm swap", "确认兑换") });
      }
      if (ver !== generation || !same(wallet, S.account))
        throw Error(
          t(
            "The form or wallet changed. Review again.",
            "表单或钱包已改变，请重新核对。",
          ),
        );
      const title =
        (ss === "buy" ? t("Buy", "买入") : t("Sell", "卖出")) +
        " " +
        selected.symbol;
      const hash = await sendSteps({
        chain: "bsc",
        account: wallet,
        steps,
        title,
        id: [wallet, selected.ca, ss, r.input].join("/"),
        summary:
          kv(t("Protocol", "协议"), "Flap Portal") +
          kv(
            t("You pay", "支付"),
            esc(amount) +
              " " +
              esc(ss === "buy" ? selected.quote : selected.symbol),
          ) +
          kv(
            t("Minimum received", "最低到账"),
            formatUnits(minimum, r.d) + " " + esc(r.sym),
          ),
        expires: r.at + 75000,
      });
      $("#swapFeedback", host).innerHTML =
        t("Confirmed", "已确认") + " " + txLink("bsc", hash);
    } catch (e) {
      $("#swapFeedback", host).textContent = e.message;
    } finally {
      busy = false;
      host.inert = false;
      btn.disabled = false;
      queue();
    }
  }
  render();
  document.addEventListener("ring:wallet", () => {
    if (!busy) render();
  });
}
export async function swap() {
  const slug = new URLSearchParams(location.search).get("coin"),
    address = slug?.replace(/^flap-/, "");
  let coin = slug
    ? S.market.coins.find((c) => c.ca?.toLowerCase() === address.toLowerCase())
    : preferred();
  if (slug && !coin) {
    if (!valid(address))
      throw Error(t("Invalid BSC token address", "BSC 代币地址无效"));
    coin = await api("asset?token=" + encodeURIComponent(address));
  }
  if (!coin)
    throw Error(t("No Flap markets available", "没有可用的 Flap 市场"));
  tradeWidget($("#page"), coin);
}
export function move() {
  let c = null,
    locked = false;
  const host = $("#page");
  host.innerHTML =
    '<div class="moves"><section><h1>' +
    t("Transfer", "转账") +
    '</h1><div class="gap"></div><div class="panel swapbox"><div class="amountbox"><label for="transferAmt">' +
    t("You send", "你发送") +
    '</label><div class="between"><input id="transferAmt" inputmode="decimal" placeholder="0"><button class="outline" id="pick">' +
    net("bsc") +
    ' BNB</button></div><button class="link" id="useBNB">' +
    t("Use native BNB", "使用原生 BNB") +
    '</button></div><div class="amountbox field"><label for="destination">' +
    t("Recipient on BNB Chain", "币安链收款地址") +
    '</label><input id="destination" class="textin" placeholder="0x…" style="width:100%;font:14px Inter"><small>' +
    net("bsc") +
    ' BNB Smart Chain · 56</small></div><div class="note" id="netNote"></div><button class="primary largebtn" id="send">' +
    (S.account
      ? t("Review transfer", "核对转账")
      : t("Connect wallet", "连接钱包")) +
    '</button><p class="note" id="transferMsg"></p></div></section><section class="panel"><h3>' +
    t("Recent transfers", "近期转账") +
    '</h3><p class="note">' +
    t(
      "Transactions submitted from this Ring browser.",
      "当前浏览器通过 Ring 提交的转账。",
    ) +
    '</p><div id="transferFeed" class="feed"></div></section></div>';
  const update = () => {
    $("#transferFeed").innerHTML =
      journal()
        .filter(
          (x) =>
            x.id.startsWith("transfer/") &&
            (!S.account || same(x.account, S.account)),
        )
        .slice(0, 30)
        .map(
          (x) =>
            '<div class="feedrow between"><div><strong>' +
            esc(x.title) +
            '</strong><p class="note">' +
            esc(x.state) +
            "</p></div>" +
            txLink("bsc", x.hash) +
            "</div>",
        )
        .join("") ||
      empty(t("No local transfer receipts yet.", "本机暂无转账回执。"));
    $("#netNote").textContent = c
      ? t(
          "The contract determines any transfer tax. The recipient’s net balance can differ from the amount sent.",
          "转账税由代币合约决定，收款方净到账量可能与发送量不同。",
        )
      : "";
    $("#pick").innerHTML =
      (c ? avatar(c, "mini") : net("bsc")) + " " + esc(c?.symbol || "BNB");
    $("#send").textContent = S.account
      ? t("Review transfer", "核对转账")
      : t("Connect wallet", "连接钱包");
  };
  $("#pick").onclick = () =>
    searchDialog((x) => {
      c = x;
      update();
    });
  $("#useBNB").onclick = () => {
    c = null;
    update();
  };
  $("#send").onclick = async () => {
    if (!S.account) {
      connect();
      return;
    }
    if (locked) return;
    locked = true;
    host.inert = true;
    try {
      const account = S.account,
        to = $("#destination").value.trim(),
        amount = $("#transferAmt").value.trim();
      if (!isAddress(to) || same(to, NATIVE))
        throw Error(
          t(
            "Enter a valid, nonzero BSC recipient.",
            "请填写有效的非零 BSC 收款地址。",
          ),
        );
      const a = unit(amount, 18),
        abi = new Interface([
          "function transfer(address,uint256) returns(bool)",
        ]),
        tx = c
          ? {
              chainId: 56,
              to: c.ca,
              value: "0",
              data: abi.encodeFunctionData("transfer", [to, a]),
            }
          : { chainId: 56, to, value: a.toString(), data: "0x" };
      const h = await sendSteps({
        chain: "bsc",
        account,
        steps: [
          { tx, label: t("Confirm transfer", "确认转账"), checkBool: !!c },
        ],
        title: t("Transfer ", "转账 ") + (c?.symbol || "BNB"),
        id: ["transfer", account, to, c?.ca || "BNB", a].join("/"),
        summary:
          kv(t("Asset", "资产"), esc(c?.symbol || "BNB")) +
          kv(t("Amount", "数量"), esc(amount)) +
          kv(t("Destination", "收款地址"), esc(to)),
        expires: Date.now() + 120000,
      });
      $("#transferMsg").innerHTML =
        t("Confirmed", "已确认") + " " + txLink("bsc", h);
    } catch (e) {
      $("#transferMsg").textContent = e.message;
    } finally {
      locked = false;
      host.inert = false;
      update();
    }
  };
  update();
  document.addEventListener("ring:wallet", update);
}
