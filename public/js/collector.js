import { S, t, $, esc, kv, api, notify, external } from "./ui.js";
import { connect, sendSteps } from "./wallet.js";
import { collectorAbi } from "./collector-abi.js";
import { formatUnits } from "./ethers.js";

export async function showCollector() {
  const { config, route, live } = await api("collector/status"),
    page = $("#page");
  const txLink = (hash, label) =>
    external("https://bscscan.com/tx/" + hash, label);
  const title = t("$RING tax collector", "$RING 专用收税合约");
  const createLink =
    '<a class="primary" href="/app/launch">' +
    t("Create your own token", "创建自己的代币") +
    "</a>";
  if (!config) {
    page.innerHTML =
      '<div class="panel stack"><h1>' +
      title +
      "</h1><p>" +
      t("Deployment details are pending.", "等待公布部署信息。") +
      "</p>" +
      createLink +
      "</div>";
    return;
  }
  const symbols = config.quotes.map((q) => esc(q.symbol)).join(" · ");
  const field = (id, label, placeholder) =>
    '<div class="field"><label for="' +
    id +
    '">' +
    label +
    '</label><input id="' +
    id +
    '" type="text" spellcheck="false" autocomplete="off" placeholder="' +
    placeholder +
    '"></div>';
  const flapUrl =
    "https://flap.sh/launch?vaultfactory=" +
    encodeURIComponent(config.address) +
    "&chain=bnb&lang=" +
    (S.lang === "zh" ? "zh" : "en");
  page.innerHTML =
    '<div class="stack"><header class="between"><h1>' +
    title +
    "</h1>" +
    createLink +
    '</header><section class="panel stack">' +
    kv(
      t("BSC contract", "BSC 合约"),
      external(
        "https://bscscan.com/address/" + config.address,
        esc(config.address),
      ),
    ) +
    kv(t("Required Flap issuer", "指定的 Flap 发行钱包"), esc(config.issuer)) +
    kv(t("Supported quote assets", "支持的报价资产"), symbols) +
    kv(
      t("Deployment", "部署交易"),
      txLink(
        config.transactionHash,
        t("View deployment receipt", "查看部署回执"),
      ),
    ) +
    '<div class="footlinks">' +
    (!route
      ? external(
          flapUrl,
          t("Issue the project’s $RING on Flap", "项目方在 Flap 发行 $RING"),
          "outline",
        )
      : "") +
    '<a class="outline" href="/app/docs?topic=xmoney">' +
    t("How X Money payouts work", "X Money 付款流程") +
    "</a></div></section></div>";
  const content = page.firstElementChild;
  const section = document.createElement("section");
  section.className = "panel stack";
  content.append(section);
  if (!route) {
    section.innerHTML =
      "<h2>" +
      t("Bind the X payee", "绑定 X 收款人") +
      "</h2><p>" +
      t(
        "Look up the username and its permanent ID. Open the Flap form above, enter these two values in the vault fields and set its share under Tax Allocation. Check the permanent ID before signing on Flap. This collector binds one token and one X payee.",
        "先查询用户名和固定 X ID。打开上方 Flap 官网发行表单，在 Vault 参数栏填入用户名和 ID，再在 Tax Allocation 填写拨给合约的比例。请在 Flap 签名前核对完整 ID。这份合约只绑定一枚代币和一位收款人。",
      ) +
      "</p>" +
      field("collectorHandle", t("X username", "X 用户名"), "@username") +
      '<div><button class="outline" id="collectorLookup">' +
      t("Look up X ID", "查询固定 X ID") +
      '</button></div><p role="status" id="collectorIdentity"></p>' +
      "<details><summary>" +
      t(
        "Used the recipient wallet field on Flap?",
        "在 Flap 用的是收税钱包地址栏？",
      ) +
      '</summary><div class="stack"><p>' +
      t(
        "After the launch is final, enter its BSC transaction hash. The issuer signs one binding transaction. Ring reads the tax percentage from the launch receipt.",
        "等发行交易最终确认后填入 BSC 发行哈希。发行人只需再签一次绑定，Ring 从发行交易读取实际税款分成。",
      ) +
      "</p>" +
      field(
        "collectorHash",
        t("Flap launch transaction", "Flap 发行交易哈希"),
        "0x…",
      ) +
      '<div><button class="outline" id="collectorBind">' +
      t("Review binding", "复核绑定") +
      "</button></div></div></details>";
  } else {
    section.innerHTML =
      "<h2>" +
      t("Settle trading tax", "结算交易税") +
      "</h2>" +
      kv(
        t("X payee", "X 收款人"),
        esc("@" + route.handle) + " · " + esc(route.xid),
      ) +
      kv(
        t("Share of distributable tax", "可分配税款份额"),
        String(route.bps / 100) + "%",
      ) +
      kv(
        t("Flap launch", "Flap 发行回执"),
        txLink(
          route.launchHash,
          t("View verified launch", "查看已核对的发行交易"),
        ),
      ) +
      "<p>" +
      t(
        "Any BSC wallet can pay gas to submit a quote. The recipient and refund address are fixed. Ring's keeper handles the Base sale, and the matched buyer sends the dollars in X Money.",
        "任何 BSC 钱包都可付 Gas 提交报价。收款地址和退款地址由规则确定。Base 挂单由 Ring 的 keeper 签名，美元由接单买家在 X Money 支付。",
      ) +
      '</p><div class="footlinks"><button class="primary" id="collectorSettle">' +
      t("Review BSC settlement", "复核 BSC 结算") +
      '</button><a class="outline" href="/app/t/flap-' +
      esc(route.token) +
      '">' +
      t("View payout receipts", "查看付款凭证") +
      "</a></div>";
  }
  const handleAction = (id, fn) => {
    const button = $(id);
    if (!button) return;
    button.onclick = async () => {
      button.disabled = true;
      try {
        await fn();
      } catch (e) {
        notify(e.message);
      } finally {
        button.disabled = false;
      }
    };
  };
  handleAction("#collectorLookup", async () => {
    const who = await api("collector/identity", {
      handle: $("#collectorHandle").value,
    });
    $("#collectorIdentity").textContent =
      "@" + who.handle + " · X ID " + who.xid;
  });
  const equal = (a, b) =>
    typeof a === "string" &&
    typeof b === "string" &&
    a.toLowerCase() === b.toLowerCase();
  handleAction("#collectorBind", async () => {
    if (!live)
      throw Error(t("Live binding is unavailable.", "实盘绑定暂不可用。"));
    if (!S.account) {
      await connect();
      if (!S.account) return;
    }
    if (S.account.toLowerCase() !== config.issuer.toLowerCase())
      throw Error(
        t("Connect the Flap issuer wallet.", "请连接在 Flap 发币的钱包。"),
      );
    const hash = $("#collectorHash").value.trim();
    const handle = $("#collectorHandle")
      .value.trim()
      .replace(/^@/, "")
      .toLowerCase();
    const q = await api("collector/binding", { hash, handle });
    const call = collectorAbi.decodeFunctionData("bindAfterLaunch", q.data);
    if (
      !equal(q.to, config.address) ||
      !equal(call.token, q.token) ||
      !equal(call.quote, q.quote) ||
      call.handle !== handle ||
      q.handle !== handle ||
      String(call.xid) !== q.xid ||
      !equal(call.hash, hash) ||
      !equal(q.launchHash, hash)
    )
      throw Error(
        t(
          "Binding data does not match the launch or payee.",
          "绑定数据与发行交易或收款人不一致。",
        ),
      );
    const label = t("Bind X payee", "绑定 X 收款人");
    await sendSteps({
      chain: "bsc",
      account: S.account,
      id: "flap-collector-bind-" + config.address,
      title: label,
      summary:
        kv(t("Payee", "收款人"), esc("@" + q.handle) + " · " + esc(q.xid)) +
        kv(t("Share", "分成"), String(q.bps / 100) + "%") +
        kv(t("Token", "代币"), esc(q.token)),
      steps: [
        {
          label,
          tx: { chainId: 56, to: config.address, value: "0", data: q.data },
        },
      ],
    });
    notify(
      t(
        "Binding submitted. The receipt is checked after BSC finality.",
        "绑定已提交，BSC 最终确认后会核对回执。",
      ),
    );
  });
  handleAction("#collectorSettle", async () => {
    if (!live)
      throw Error(t("Live settlement is unavailable.", "实盘结算暂不可用。"));
    if (!S.account) {
      await connect();
      if (!S.account) return;
    }
    const q = await api("collector/quote", {}),
      label = t("Submit BSC settlement", "提交 BSC 结算");
    if (
      q.to.toLowerCase() !== config.address.toLowerCase() ||
      q.recipient.toLowerCase() !== config.settlementWallet.toLowerCase() ||
      q.refundTo.toLowerCase() !== config.address.toLowerCase()
    )
      throw Error(
        t(
          "Quote addresses do not match this collector.",
          "报价地址与本合约不匹配。",
        ),
      );
    const [call] = collectorAbi.decodeFunctionData("settle", q.data);
    if (
      !equal(call.deposit, q.deposit) ||
      String(call.nonce) !== q.nonce ||
      String(call.amount) !== q.amount ||
      String(call.minimumOut) !== q.minimumOut ||
      Number(call.deadline) !== q.deadline ||
      !["Base USDC", "Base ETH"].includes(q.kind) ||
      Number(call.kind) !== (q.kind === "Base ETH" ? 1 : 0)
    )
      throw Error(
        t(
          "Settlement data does not match the displayed quote.",
          "结算数据与显示的报价不一致。",
        ),
      );
    const summary =
      kv(t("X payee", "X 收款人"), esc("@" + route.handle)) +
      kv(
        t("From contract balance", "从合约余额转出"),
        esc(formatUnits(q.amount, route.decimals) + " " + route.symbol),
      ) +
      kv(
        t("Minimum received", "最低到账"),
        esc(
          formatUnits(q.minimumOut, q.kind === "Base ETH" ? 18 : 6) +
            " " +
            q.kind,
        ),
      ) +
      kv(t("Base recipient", "Base 收款地址"), esc(q.recipient)) +
      kv(t("BSC refund", "BSC 退款地址"), esc(q.refundTo));
    await sendSteps({
      chain: "bsc",
      account: S.account,
      id: "flap-collector-" + config.address + "-" + q.nonce,
      title: label,
      summary,
      expires: q.deadline * 1000,
      steps: [
        {
          label,
          tx: { chainId: 56, to: config.address, value: "0", data: q.data },
        },
      ],
    });
  });
}
