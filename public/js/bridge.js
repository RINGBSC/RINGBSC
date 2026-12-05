import {
  S,
  t,
  $,
  esc,
  n,
  compact,
  px,
  usd,
  age,
  short,
  kv,
  empty,
  api,
  external,
  modal,
  ic,
  valid,
} from "./ui.js";
import { bridgeNetworks as nets } from "./bridge-networks.js";
import { connect, sendSteps, txLink } from "./wallet.js";
import { formatUnits } from "./ethers.js";

const site = "https://www.pangea.trade/app/";
const bridgeLink = (c) =>
  site + "bridge" + (c ? "?token=" + encodeURIComponent(c.slug) : "");
const name = (k) => nets[k]?.name || k;
const opts = (keys, value) =>
  keys
    .map(
      (k) =>
        '<option value="' +
        esc(k) +
        '" ' +
        (k === value ? "selected" : "") +
        ">" +
        esc(name(k)) +
        "</option>",
    )
    .join("");
const usesProvider = (from, to) => !nets[from].rpc || !nets[to].eid;
const tokenUnit = (amount, dec, symbol) =>
  formatUnits(BigInt(amount), dec) + " " + esc(symbol);
const sameWallet = (a, b) =>
  String(a || "").toLowerCase() === String(b || "").toLowerCase();
const tx = (chain, hash, label) =>
  hash && nets[chain]
    ? external(nets[chain].scan + "/tx/" + encodeURIComponent(hash), label)
    : "";
const tabs = () => [
  ["bridge", t("Bridge", "跨链转移")],
  ["markets", t("Markets", "多链市场")],
  ["activity", t("Activity", "跨链记录")],
];

export async function bridgePage() {
  const host = $("#page"),
    params = new URLSearchParams(location.search);
  let coins = [],
    asset = null,
    from = "bsc",
    to = "base",
    amount = "1",
    recipient = "",
    quote = null,
    version = 0,
    locked = false,
    feed = null,
    feedError = "",
    my = false,
    marketQuery = "",
    marketPage = 0,
    marketTime = "";
  let tab = params.get("view");
  if (!tabs().some(([k]) => k === tab)) tab = "bridge";
  host.innerHTML =
    '<div class="bridgehead"><div><h1>跨链</h1><p class="note">' +
    t(
      "Move supported Pangea assets between networks.",
      "通过 Pangea 在不同网络间转移已支持的资产。",
    ) +
    '</p></div><details class="bridgeMore"><summary class="outline">Pangea · ' +
    t("More", "更多功能") +
    "</summary><div>" +
    [
      ["explore", t("Explore markets", "市场发现")],
      ["swap", t("Multi-chain swap", "多链兑换")],
      ["live", t("Live data", "实时数据")],
      ["profile", t("Multi-chain profile", "多链账户")],
      ["buyback", t("Buybacks and burns", "回购与销毁")],
      ["docs", t("Protocol documentation", "协议文档")],
    ]
      .map(([k, v]) => external(site + k, v, "result"))
      .join("") +
    '</div></details></div><nav class="tabs bridgeTabs" aria-label="Pangea">' +
    tabs()
      .map(
        ([k, v]) =>
          '<button class="tab" data-bridge-tab="' + k + '">' + v + "</button>",
      )
      .join("") +
    '</nav><div id="bridgePane"></div>';
  const panel = $("#bridgePane");
  function setRoute(c, start, end) {
    asset = c;
    const chains = Object.keys(c.pools);
    from = chains.includes(start)
      ? start
      : chains.includes("bsc")
        ? "bsc"
        : chains[0];
    to =
      end !== from && chains.includes(end)
        ? end
        : chains.find((k) => k !== from);
    recipient = "";
    quote = null;
    version++;
  }
  function activate(next) {
    tab = next;
    version++;
    quote = null;
    const url = new URL(location.href);
    url.searchParams.set("view", tab);
    if (asset) url.searchParams.set("token", asset.slug);
    history.replaceState(null, "", url);
    draw();
  }
  host.querySelectorAll("[data-bridge-tab]").forEach(
    (b) =>
      (b.onclick = () => {
        if (!locked) activate(b.dataset.bridgeTab);
      }),
  );
  function selected(c) {
    setRoute(c, from, to);
    activate("bridge");
  }
  function lookup() {
    const d = modal(
      t("Choose a cross-chain asset", "选择跨链资产"),
      '<input id="bridgeSearch" class="searchinput" placeholder="' +
        t("Token name, symbol or contract", "代币名称、代码或合约地址") +
        '"><div class="results" id="bridgeHits"></div>',
    );
    const input = $("#bridgeSearch", d);
    function find() {
      const rows = matches(input.value).slice(0, 45);
      $("#bridgeHits", d).innerHTML =
        rows
          .map(
            (c, i) =>
              '<button class="result" data-i="' +
              i +
              '"><b>' +
              esc(c.symbol) +
              "</b><span>" +
              esc(c.name) +
              '</span><small class="push">' +
              Object.keys(c.pools).length +
              " " +
              t("networks", "条链") +
              "</small></button>",
          )
          .join("") || empty(t("No matching assets", "没有匹配资产"));
      d.querySelectorAll("[data-i]").forEach(
        (b) =>
          (b.onclick = () => {
            d.close();
            selected(rows[+b.dataset.i]);
          }),
      );
    }
    find();
    input.oninput = find;
    input.focus();
  }
  function matches(query) {
    const q = query.trim().toLowerCase();
    return coins.filter((c) =>
      [
        c.name,
        c.symbol,
        c.slug,
        ...Object.values(c.pools).map((p) => p.token),
      ].some((v) => v.toLowerCase().includes(q)),
    );
  }
  function markets() {
    panel.innerHTML =
      '<div class="panel bridgeMarkets"><div class="between"><h2>' +
      t("Multi-chain markets", "多链市场") +
      '</h2><input class="textin" id="marketFind" placeholder="' +
      t("Search markets", "搜索市场") +
      '" value="' +
      esc(marketQuery) +
      '"></div><div id="marketRows"></div><div class="pages" id="marketPages"></div><small class="dim">' +
      esc(marketTime) +
      "</small></div>";
    function rows() {
      const all = matches(marketQuery),
        start = marketPage * 12,
        list = all.slice(start, start + 12);
      $("#marketRows").innerHTML =
        list
          .map(
            (c, i) =>
              '<div class="bridgeMarket"><div><b>' +
              esc(c.symbol) +
              "</b><small>" +
              esc(c.name) +
              "</small></div><div>" +
              Object.entries(c.pools)
                .map(
                  ([k, p]) =>
                    '<span title="' +
                    esc(name(k)) +
                    '">' +
                    esc(name(k)) +
                    " <b>" +
                    px(p.price) +
                    "</b></span>",
                )
                .join("") +
              '</div><button class="outline" data-i="' +
              i +
              '">' +
              t("Bridge", "跨链") +
              "</button></div>",
          )
          .join("") || empty(t("No matching assets", "没有匹配资产"));
      $("#marketPages").innerHTML =
        '<button class="outline" id="marketPrev" ' +
        (start === 0 ? "disabled" : "") +
        ">‹</button><span>" +
        n(all.length) +
        " " +
        t("markets", "个市场") +
        " · " +
        (marketPage + 1) +
        " / " +
        Math.max(1, Math.ceil(all.length / 12)) +
        '</span><button class="outline" id="marketNext" ' +
        (start + 12 >= all.length ? "disabled" : "") +
        ">›</button>";
      panel
        .querySelectorAll("[data-i]")
        .forEach((b) => (b.onclick = () => selected(list[+b.dataset.i])));
      $("#marketPrev").onclick = () => {
        marketPage--;
        rows();
      };
      $("#marketNext").onclick = () => {
        marketPage++;
        rows();
      };
    }
    $("#marketFind").oninput = (e) => {
      marketQuery = e.target.value;
      marketPage = 0;
      rows();
    };
    rows();
  }
  function activityBody(full) {
    const el = $("#crossFeed");
    if (!el) return;
    if (!feed) {
      el.innerHTML = empty(
        feedError || t("Loading confirmed records…", "正在读取跨链记录…"),
      );
      return;
    }
    const rows = feed.rows
      .filter((x) => !my || (S.account && sameWallet(x.party, S.account)))
      .slice(0, full ? 100 : 7);
    el.innerHTML =
      rows
        .map(
          (r) =>
            '<div class="feedrow"><div class="between"><b>' +
            compact(r.amount) +
            " " +
            esc(coins.find((c) => c.slug === r.slug)?.symbol || r.slug) +
            '</b><span class="small ' +
            (r.complete ? "up" : "dim") +
            '">' +
            (r.complete ? t("Arrived", "已到账") : t("In transit", "在途")) +
            '</span></div><div class="between note"><span>' +
            esc(name(r.from)) +
            " → " +
            esc(name(r.to)) +
            "</span><span>" +
            age(r.at) +
            '</span></div><div class="row small">' +
            tx(r.from, r.sentTx, t("Source transaction", "源链交易")) +
            tx(r.to, r.receivedTx, t("Arrival transaction", "到账交易")) +
            "</div></div>",
        )
        .join("") ||
      empty(
        my && !S.account
          ? t(
              "Connect a wallet to filter the latest activity.",
              "连接钱包后可筛选近期记录。",
            )
          : t(
              "No matching records in the latest 100 events.",
              "最近 100 条记录中暂无匹配项。",
            ),
      );
    const at = $("#feedAt");
    if (at)
      at.textContent =
        (feedError ||
          (feed.snapshot ? t("Cached", "缓存") : t("Updated", "更新"))) +
        " · " +
        new Date(feed.at).toLocaleString();
  }
  function activity(full) {
    return (
      '<section class="panel bridgeFeed"><div class="between"><h2>' +
      t("Recent activity", "近期跨链活动") +
      "</h2>" +
      (full
        ? ""
        : '<button class="link" id="viewAll">' +
          t("View all", "查看全部") +
          "</button>") +
      '</div><div class="bridgeFeedTools"><button class="tab ' +
      (!my ? "sel" : "") +
      '" data-my="0">' +
      t("Everyone", "所有人") +
      '</button><button class="tab ' +
      (my ? "sel" : "") +
      '" data-my="1">' +
      t("My wallet", "我的钱包") +
      '</button></div><div class="feed" id="crossFeed"></div><small class="dim" id="feedAt"></small></section>'
    );
  }
  function bindFeed(full) {
    panel.querySelectorAll("[data-my]").forEach(
      (b) =>
        (b.onclick = () => {
          my = b.dataset.my === "1";
          if (my && !S.account) connect();
          panel
            .querySelectorAll("[data-my]")
            .forEach((el) =>
              el.classList.toggle("sel", (el.dataset.my === "1") === my),
            );
          activityBody(full);
        }),
    );
    if ($("#viewAll")) $("#viewAll").onclick = () => activate("activity");
    activityBody(full);
  }
  async function refresh() {
    try {
      feed = await api("cross-chain/activity");
      feedError = "";
    } catch (e) {
      feedError = e.message;
    }
    activityBody(tab === "activity");
  }
  function resetQuote() {
    version++;
    quote = null;
    const out = $("#bridgeOut");
    if (!out) return;
    out.textContent = "—";
    $("#bridgeRoutes").innerHTML = "";
    $("#bridgeMsg").textContent = "";
    label();
  }
  function label() {
    const b = $("#bridgeAction");
    if (!b) return;
    b.disabled = locked;
    b.textContent = usesProvider(from, to)
      ? t("Continue on Pangea", "前往 Pangea 跨链")
      : !quote
        ? t("Get quote", "获取报价")
        : !quote.route?.available
          ? t("Refresh quote", "刷新报价")
          : !S.account
            ? t("Connect wallet", "连接钱包")
            : quote.route.call
              ? t("Review transfer", "核对跨链交易")
              : t("Continue on Pangea", "前往 Pangea 跨链");
  }
  function quotes() {
    const r = quote.route,
      d = quote.data,
      c = asset;
    $("#bridgeOut").textContent = r?.available
      ? formatUnits(r.received, d.decimals)
      : "—";
    const routes = d.routes
      .map(
        (x, i) =>
          '<button class="tab ' +
          (r === x ? "sel" : "") +
          '" data-quote-route="' +
          i +
          '">' +
          esc(
            x.id === "canonical"
              ? t("Standard", "标准")
              : x.id === "fast"
                ? t("Fast", "快速")
                : x.label,
          ) +
          "</button>",
      )
      .join("");
    const summary = r?.available
      ? kv(
          t("Token fee", "代币费用"),
          tokenUnit(r.tokenFee, d.decimals, c.symbol),
        ) +
        kv(
          t("Bridge fee", "跨链网络费"),
          tokenUnit(r.nativeFee, 18, nets[from].native),
        ) +
        (r.burned !== "0"
          ? kv(
              t("Amount burned", "销毁数量"),
              tokenUnit(r.burned, d.decimals, c.symbol),
            )
          : "") +
        (r.seconds != null
          ? kv(t("Estimated arrival", "预计到账"), n(r.seconds) + " s")
          : "") +
        (d.recipient ? kv(t("Recipient", "收款地址"), esc(d.recipient)) : "")
      : "";
    $("#bridgeRoutes").innerHTML =
      '<div class="tabs">' +
      routes +
      "</div>" +
      summary +
      (!r?.available
        ? '<p class="note">' +
          esc(r?.reason || t("No route available", "暂无可用路线")) +
          "</p>"
        : "");
    panel.querySelectorAll("[data-quote-route]").forEach(
      (b) =>
        (b.onclick = () => {
          quote.route = d.routes[+b.dataset.quoteRoute];
          quotes();
        }),
    );
    label();
  }
  function form() {
    const chains = Object.keys(asset.pools);
    panel.innerHTML =
      '<div class="bridgeGrid"><section class="panel swapbox"><div class="between"><h2>' +
      t("Transfer across chains", "跨链转移") +
      '</h2><span class="tag">Pangea</span></div><div class="amountbox"><label for="bridgeAmt">' +
      t("You send", "你发送") +
      '</label><div class="between"><input id="bridgeAmt" inputmode="decimal" value="' +
      esc(amount) +
      '"><button class="outline" id="bridgeAsset">' +
      esc(asset.symbol) +
      ' ▾</button></div><label for="bridgeFrom">' +
      t("From", "源链") +
      '</label><select class="select" id="bridgeFrom">' +
      opts(chains, from) +
      '</select></div><button class="flip" id="bridgeFlip" title="' +
      t("Reverse route", "反向路线") +
      '">⇅</button><div class="amountbox"><label>' +
      t("You receive", "预计收到") +
      '</label><div class="between"><b class="output" id="bridgeOut">—</b><b>' +
      esc(asset.symbol) +
      '</b></div><label for="bridgeTo">' +
      t("To", "目标链") +
      '</label><select class="select" id="bridgeTo">' +
      opts(
        chains.filter((x) => x !== from),
        to,
      ) +
      '</select></div><div class="field"><label for="bridgeRecipient">' +
      t("Destination wallet", "目标链收款地址") +
      '</label><input class="textin" id="bridgeRecipient" value="' +
      esc(recipient) +
      '" placeholder="' +
      (to === "solana"
        ? t("Solana address", "Solana 地址")
        : t("Connected wallet by default", "默认使用已连接钱包")) +
      '"></div><div id="bridgeRoutes"></div><button class="primary largebtn" id="bridgeAction"></button><p class="note" id="bridgeMsg" role="status"></p>' +
      external(
        bridgeLink(asset),
        t("Open official bridge", "打开官方跨链桥"),
        "link small",
      ) +
      "</section>" +
      activity(false) +
      "</div>";
    $("#bridgeAsset").onclick = lookup;
    $("#bridgeFrom").onchange = (e) => {
      setRoute(asset, e.target.value, to);
      form();
    };
    $("#bridgeTo").onchange = (e) => {
      setRoute(asset, from, e.target.value);
      form();
    };
    $("#bridgeFlip").onclick = () => {
      setRoute(asset, to, from);
      form();
    };
    $("#bridgeAmt").oninput = (e) => {
      amount = e.target.value.trim();
      resetQuote();
    };
    $("#bridgeRecipient").oninput = (e) => {
      recipient = e.target.value.trim();
      resetQuote();
    };
    $("#bridgeAction").onclick = act;
    bindFeed(false);
    label();
    if (usesProvider(from, to))
      $("#bridgeMsg").textContent = t(
        "Complete this route with the wallet supported by Pangea.",
        "这条路线通过 Pangea 官方页面连接对应网络的钱包。",
      );
  }
  async function act() {
    if (locked) return;
    if (usesProvider(from, to)) {
      window.open(bridgeLink(asset), "_blank", "noopener,noreferrer");
      return;
    }
    if (quote?.route?.available && !S.account) {
      connect();
      return;
    }
    if (
      quote?.route?.available &&
      quote.data.expires > Date.now() &&
      sameWallet(quote.account, S.account)
    ) {
      const { route: r, data: d } = quote;
      if (!r.call) {
        window.open(bridgeLink(asset), "_blank", "noopener,noreferrer");
        return;
      }
      const account = S.account;
      locked = true;
      panel.inert = true;
      const summary =
        kv(t("Route", "路线"), esc(name(from)) + " → " + esc(name(to))) +
        kv(t("You send", "发送"), esc(amount) + " " + esc(asset.symbol)) +
        kv(
          t("You receive", "预计收到"),
          tokenUnit(r.received, d.decimals, asset.symbol),
        ) +
        kv(t("Recipient", "收款地址"), esc(d.recipient)) +
        kv(
          t("Token fee", "代币费用"),
          tokenUnit(r.tokenFee, d.decimals, asset.symbol),
        ) +
        kv(
          t("Bridge fee", "跨链网络费"),
          tokenUnit(r.nativeFee, 18, nets[from].native),
        ) +
        (r.refund
          ? kv(t("Fee refund address", "费用退款地址"), esc(r.refund))
          : "");
      let message = "";
      try {
        const hash = await sendSteps({
          chain: from,
          account,
          steps: [
            { tx: r.call, label: t("Confirm bridge transfer", "确认跨链转移") },
          ],
          title: "Pangea · " + name(from) + " → " + name(to),
          id: [
            "bridge",
            account,
            asset.slug,
            from,
            to,
            d.recipient,
            amount,
          ].join("/"),
          summary,
          expires: d.expires,
        });
        message =
          t(
            "Source transaction confirmed. Check destination arrival in Activity.",
            "源链交易已确认，可在跨链记录中查看目标链到账情况。",
          ) +
          " " +
          txLink(from, hash);
        refresh();
      } catch (e) {
        message = esc(e.message);
      } finally {
        locked = false;
        panel.inert = false;
        resetQuote();
        $("#bridgeMsg").innerHTML = message;
      }
      return;
    }
    resetQuote();
    const id = version,
      account = S.account;
    const btn = $("#bridgeAction"),
      msg = $("#bridgeMsg");
    btn.disabled = true;
    btn.textContent = t("Reading quote…", "正在读取报价…");
    try {
      const d = await api("cross-chain/quote", {
        slug: asset.slug,
        from,
        to,
        amount,
        recipient,
        user: account,
      });
      if (id !== version || tab !== "bridge") return;
      quote = {
        data: d,
        route: d.routes.find((r) => r.available) || d.routes[0],
        account,
      };
      quotes();
    } catch (e) {
      if (id === version) {
        msg.textContent = e.message;
        label();
      }
    }
  }
  function draw() {
    host
      .querySelectorAll("[data-bridge-tab]")
      .forEach((b) => b.classList.toggle("sel", b.dataset.bridgeTab === tab));
    if (tab === "activity") {
      panel.innerHTML = activity(true);
      bindFeed(true);
      return;
    }
    if (!asset) {
      panel.innerHTML = empty(
        t("Reading Pangea markets…", "正在读取 Pangea 多链市场…"),
      );
      return;
    }
    if (tab === "markets") markets();
    else form();
  }
  draw();
  refresh();
  try {
    const d = await api("cross-chain/markets");
    coins = d.coins;
    marketTime =
      (d.snapshot ? t("Cached", "缓存") : t("Updated", "更新")) +
      " · " +
      new Date(d.at).toLocaleString();
    const c =
      coins.find((x) => x.slug === params.get("token")) ||
      coins.find((x) => x.slug === "pangea-dadd0d") ||
      coins[0];
    if (!c) throw Error(t("No supported markets", "暂无支持的市场"));
    setRoute(c, params.get("from") || "bsc", params.get("to") || "base");
    draw();
  } catch (e) {
    if (tab !== "activity")
      panel.innerHTML =
        empty(e.message) +
        '<div class="footlinks"><button class="outline" id="bridgeRetry">' +
        t("Retry", "重试") +
        "</button>" +
        external(bridgeLink(), t("Open Pangea", "打开 Pangea"), "primary") +
        "</div>";
    if ($("#bridgeRetry")) $("#bridgeRetry").onclick = () => location.reload();
  }
  document.addEventListener("ring:wallet", () => {
    if (!locked && tab === "bridge") resetQuote();
    activityBody(tab === "activity");
  });
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 30000);
}
