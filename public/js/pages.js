import {
  S,
  t,
  $,
  esc,
  n,
  compact,
  px,
  pct,
  usd,
  short,
  valid,
  age,
  api,
  ic,
  net,
  netNames,
  avatar,
  card,
  href,
  external,
  ref,
  stamp,
  empty,
  kv,
  saved,
  on,
  modal,
  scans,
  notify,
} from "./ui.js";
import { connect, journal, txLink, reconcile, sendSteps } from "./wallet.js";
import { tradeWidget } from "./trade.js";
import { formatUnits } from "./ethers.js";
const page = () => $("#page");
function art(i) {
  if (i % 3 === 1)
    return (
      '<svg class="banner-art" viewBox="0 0 150 130">' +
      ["#8289ff", "#3576ed", "#45ce89", "#edbd20", "#8951f6", "#2e90a0"]
        .map(
          (c, j) =>
            Array.from(
              { length: 15 },
              (_, k) =>
                '<rect x="' +
                (j * 25 + 1) +
                '" y="' +
                k * 7 +
                '" width="17" height="6.2" rx=".8" fill="' +
                c +
                '"/>',
            ).join("") +
            '<text x="' +
            (j * 25 + 8) +
            '" y="119" fill="#aaa" text-anchor="middle" font-size="8">' +
            ["BNB", "USDT", "MYX", "USDC", "USD1", "XAUT"][j] +
            "</text>",
        )
        .join("") +
      "</svg>"
    );
  let dots = "";
  for (let k = 0; k < 115; k++) {
    const a = k * 2.39996,
      r = Math.sqrt(k) * 6.4;
    dots +=
      '<circle cx="' +
      (85 + Math.cos(a) * r) +
      '" cy="' +
      (66 + Math.sin(a) * r * 0.79) +
      '" r="' +
      (1 + (k % 4) * 0.45) +
      '" fill="' +
      (k % 3 ? "#755c2d" : "#bc9c55") +
      '" opacity="' +
      (0.15 + (k % 6) * 0.11) +
      '"/>';
  }
  return (
    '<svg class="banner-art" viewBox="0 0 160 132">' +
    dots +
    '<g fill="none" stroke="#ddb75b" stroke-width="2"><circle cx="33" cy="66" r="9"/><circle cx="33" cy="66" r="4"/><path d="m44 66 22-9m-22 9 23 1m-22 0 20 8"/></g></svg>'
  );
}
export function explore() {
  let sort = "trending",
    scope = "bsc",
    view = localStorage.getItem("ring.view") || "grid",
    pg = 1,
    banner = 0;
  const sorts = [
    ["trending", t("Trending", "热门")],
    ["listed", t("New", "最新")],
    ["cap", t("Top market cap", "市值")],
    ["change", t("Gainers", "涨幅")],
    ["depth", t("Liquidity", "流动性")],
    ["volume", t("Volume", "成交量")],
  ];
  const panels = [
    [
      "FLAP LAUNCH",
      t("Launch directly on BNB Chain", "在币安链发行代币"),
      t(
        "Name your coin and set its trading rules.",
        "命名代币并设置交易规则。",
      ),
      t("Create a token", "创建代币"),
      "/app/launch",
    ],
    [
      "RING MARKETS",
      t("Trade from the original Flap pool", "在 Flap 原始池交易"),
      t(
        "Read your quote before connecting a wallet.",
        "连接钱包前即可查看报价。",
      ),
      t("Open swap", "打开兑换"),
      "/app/swap",
    ],
    [
      "PROJECT TOKEN",
      t("The Ring project token", "Ring 项目代币"),
      t(
        "The owner publishes the official Flap contract here.",
        "项目方在此公布 Flap 官方合约地址。",
      ),
      t("View token", "查看代币"),
      "/app/ring",
    ],
    [
      "BSC TRANSFERS",
      t("Send assets to a BSC wallet", "向 BSC 钱包发送资产"),
      t(
        "Review the amount, asset and recipient.",
        "核对金额、资产与接收地址。",
      ),
      t("Transfer", "转账"),
      "/app/transfer",
    ],
    [
      "LIVE DATA",
      t("Follow the BSC markets", "查看 BSC 市场"),
      t(
        "Flap volume, liquidity and confirmed Portal events.",
        "Flap 成交量、流动性与已确认 Portal 事件。",
      ),
      t("See live data", "查看数据"),
      "/app/live",
    ],
  ];
  page().innerHTML =
    '<h1 class="sr">' +
    t("Explore BSC coins", "探索币安链代币") +
    '</h1><div class="strip"><span class="iconbtn">' +
    ic("flame") +
    '</span><div class="tape"><div class="track" id="tickers"></div></div></div><div class="banners" id="banners"></div><div class="dotsnav" id="dots"></div><div class="filters"><select class="select" id="scope" aria-label="' +
    t("Market scope", "市场范围") +
    '"><option value="bsc">BNB Chain</option><option value="ring">Ring · Flap</option><option value="curve">' +
    t("On curve", "内盘") +
    '</option><option value="dex">' +
    t("Migrated", "已毕业") +
    '</option><option value="watch">' +
    t("Watchlist", "我的收藏") +
    '</option></select><div class="tabs" id="sorts"></div><div class="seg push" id="views"></div></div><div id="coins"></div><div class="pages" id="pager"></div><div id="stamp"></div>';
  function hero() {
    const one = (p, i) =>
      '<a href="' +
      p[4] +
      '" class="banner"><span class="label">' +
      p[0] +
      "</span><strong>" +
      p[1] +
      "</strong><p>" +
      p[2] +
      '</p><span class="cta">' +
      p[3] +
      " →</span>" +
      art(i) +
      "</a>";
    $("#banners").innerHTML =
      one(panels[banner], banner) +
      one(panels[(banner + 1) % panels.length], banner + 1);
    $("#dots").innerHTML = panels
      .map(
        (p, i) =>
          '<button aria-label="' +
          esc(p[0]) +
          '" data-b="' +
          i +
          '" class="' +
          (i === banner ? "sel" : "") +
          '"></button>',
      )
      .join("");
    $("#dots")
      .querySelectorAll("button")
      .forEach(
        (b) =>
          (b.onclick = () => {
            banner = +b.dataset.b;
            hero();
          }),
      );
  }
  function draw() {
    let rows = S.market.coins.filter((c) =>
      scope === "ring"
        ? c.origin === "ring"
        : scope === "curve"
          ? c.status === 1
          : scope === "dex"
            ? c.status === 4
            : scope === "watch"
              ? saved().includes(c.slug)
              : true,
    );
    const val = (c) =>
      sort === "trending"
        ? (c.volume ?? 0) *
          (1 + Math.max(-0.5, Math.min(2, (c.change || 0) / 100)))
        : (c[sort] ?? -Infinity);
    rows.sort((a, b) => val(b) - val(a) || a.slug.localeCompare(b.slug));
    const max = Math.max(1, Math.ceil(rows.length / 9));
    pg = Math.min(pg, max);
    $("#sorts").innerHTML = sorts
      .map(
        ([k, v]) =>
          '<button class="tab ' +
          (sort === k ? "sel" : "") +
          '" data-sort="' +
          k +
          '">' +
          v +
          "</button>",
      )
      .join("");
    $("#views").innerHTML = ["grid", "lens"]
      .map(
        (k) =>
          '<button data-view="' +
          k +
          '" class="' +
          (view === k ? "sel" : "") +
          '">' +
          ic(k) +
          " " +
          (k === "grid" ? t("Grid", "网格") : t("Lens", "列表")) +
          "</button>",
      )
      .join("");
    const slice = rows.slice((pg - 1) * 9, pg * 9);
    $("#coins").innerHTML = !slice.length
      ? empty(
          scope === "ring"
            ? t(
                "No confirmed Flap launches have been indexed by Ring yet.",
                "Ring 尚未收录已确认的 Flap 新发行。",
              )
            : t("No coins match this filter.", "此筛选暂无匹配代币。"),
        )
      : view === "grid"
        ? '<div class="grid">' + slice.map(card).join("") + "</div>"
        : table(
            [
              t("Coin", "代币"),
              t("Price", "价格"),
              "24h",
              t("Market cap", "市值"),
              t("Liquidity", "流动性"),
              t("Volume", "成交量"),
            ],
            slice.map((c) => [
              '<a class="row" href="' +
                href(c) +
                '">' +
                avatar(c, "mini") +
                "<b>" +
                esc(c.name) +
                "</b> $" +
                esc(c.symbol) +
                "</a>",
              px(c.price),
              pct(c.change),
              usd(c.cap),
              usd(c.depth),
              usd(c.volume),
            ]),
          );
    $("#pager").innerHTML =
      '<button class="outline" id="prev" ' +
      (pg <= 1 ? "disabled" : "") +
      ">‹</button><span>" +
      t("Page", "页") +
      " " +
      pg +
      " / " +
      max +
      " · " +
      n(rows.length) +
      " " +
      t("coins", "种代币") +
      '</span><button class="outline" id="next" ' +
      (pg >= max ? "disabled" : "") +
      ">›</button>";
    on("#prev", () => {
      pg--;
      draw();
    });
    on("#next", () => {
      pg++;
      draw();
    });
    document.querySelectorAll("[data-sort]").forEach(
      (b) =>
        (b.onclick = () => {
          sort = b.dataset.sort;
          pg = 1;
          draw();
        }),
    );
    document.querySelectorAll("[data-view]").forEach(
      (b) =>
        (b.onclick = () => {
          view = b.dataset.view;
          localStorage.setItem("ring.view", view);
          draw();
        }),
    );
    $("#stamp").innerHTML = stamp(S.market.at, S.market.snapshot);
    const tape = S.market.coins
      .filter((c) => c.ca && c.volume > 0)
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 16)
      .map(
        (c) =>
          '<a class="tick" href="' +
          href(c) +
          '">' +
          avatar(c, "mini") +
          "<b>$" +
          esc(c.symbol) +
          "</b> " +
          px(c.price) +
          ' <b class="' +
          (c.change < 0 ? "down" : "up") +
          '">' +
          pct(c.change) +
          "</b></a>",
      )
      .join("");
    $("#tickers").innerHTML = tape + tape;
  }
  $("#scope").onchange = (e) => {
    scope = e.target.value;
    pg = 1;
    draw();
  };
  hero();
  draw();
  document.addEventListener("ring:watch", draw);
  document.addEventListener("ring:market", draw);
}
function table(headers, rows) {
  return (
    '<div class="tablewrap"><table><thead><tr>' +
    headers.map((h) => "<th>" + h + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (r) => "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>"
  );
}
const metrics = (xs) =>
  '<div class="statsbar">' +
  xs
    .map(
      ([k, v]) =>
        '<div class="metric"><span>' + k + "</span><b>" + v + "</b></div>",
    )
    .join("") +
  "</div>";
function chart(bars, mode, mc, supply, quoteUnit) {
  if (!bars.length)
    return empty(
      t(
        "No indexed BSC trades in this interval.",
        "此时间段没有已索引的 BSC 成交。",
      ),
    );
  const w = 800,
    h = 235,
    left = 6,
    right = 87,
    inner = w - left - right,
    lo = Math.min(...bars.map((b) => b.l)),
    hi = Math.max(...bars.map((b) => b.h)),
    delta = hi - lo || hi * 0.002 || 1;
  const y = (v) =>
    h - 20 - ((v - lo + delta * 0.08) / (delta * 1.16)) * (h - 36);
  const a = bars[0].t,
    z = bars.at(-1).t,
    dx = Math.max(1, z - a),
    x = (v) => left + (z === a ? 0.5 : (v - a) / dx) * inner;
  let g = "";
  for (let i = 0; i < 5; i++) {
    let v = lo + (delta * i) / 4;
    g +=
      '<path d="M0 ' +
      y(v) +
      "h" +
      (w - right + 8) +
      '" stroke="var(--rule)" stroke-dasharray="2 3"/><text x="' +
      (w - right + 12) +
      '" y="' +
      (y(v) + 4) +
      '" fill="var(--muted)" font-size="11">' +
      (quoteUnit
        ? n(v, 13) + " " + esc(quoteUnit)
        : mc
          ? usd(v * supply)
          : px(v)) +
      "</text>";
  }
  let marks =
    mode === "line"
      ? '<polyline points="' +
        bars.map((b) => x(b.t) + "," + y(b.c)).join(" ") +
        '" fill="none" stroke="#168e87" stroke-width="1.8"/>' +
        (bars.length === 1
          ? '<circle cx="' +
            x(a) +
            '" cy="' +
            y(bars[0].c) +
            '" r="3" fill="#168e87"/>'
          : "")
      : bars
          .map((b) => {
            let color = b.c >= b.o ? "#198f72" : "#c64f3a",
              bw = Math.max(1, Math.min(8, (inner / bars.length) * 0.7));
            return (
              '<line x1="' +
              x(b.t) +
              '" x2="' +
              x(b.t) +
              '" y1="' +
              y(b.h) +
              '" y2="' +
              y(b.l) +
              '" stroke="' +
              color +
              '"/><rect x="' +
              (x(b.t) - bw / 2) +
              '" y="' +
              Math.min(y(b.o), y(b.c)) +
              '" width="' +
              bw +
              '" height="' +
              Math.max(1, Math.abs(y(b.o) - y(b.c))) +
              '" fill="' +
              color +
              '"/>'
            );
          })
          .join("");
  return (
    '<div class="chart"><svg preserveAspectRatio="none" viewBox="0 0 ' +
    w +
    " " +
    h +
    '" role="img" aria-label="BSC OHLC">' +
    g +
    marks +
    '</svg></div><div class="chartfoot"><span>' +
    new Date(a * 1000).toLocaleString() +
    "</span><span>" +
    new Date(z * 1000).toLocaleString() +
    "</span></div>"
  );
}
export function projectToken() {
  const c = S.market.project;
  if (c) return flapDetail(c);
  page().innerHTML =
    '<div class="centerbox"><div class="panel stack"><div class="row"><img src="/assets/ring.svg" width="54" height="54" alt=""><div><small class="eyebrow">RING · BNB CHAIN</small><h1>$RING</h1></div></div><p>' +
    t(
      "The project owner will issue $RING on Flap. The verified BSC contract address will appear here.",
      "项目方将在 Flap 自行发行 $RING。已核对的 BSC 合约地址将在此公布。",
    ) +
    "</p>" +
    kv(t("Issuer platform", "发行平台"), "Flap") +
    kv(
      t("Contract", "合约地址"),
      esc(S.market.projectAddress || t("Awaiting announcement", "待公布")),
    ) +
    (S.market.projectError
      ? '<p class="msg">' + esc(S.market.projectError) + "</p>"
      : "") +
    '<div class="footlinks">' +
    external("https://flap.sh/", t("Visit Flap", "访问 Flap"), "outline") +
    '<a class="primary" href="/app/explore">' +
    t("Explore markets", "探索市场") +
    "</a></div></div></div>";
}
function payoutPanel(p) {
  if (!p) return "";
  const labels = {
    idle: t("Accumulating", "归集中"),
    transactions: t("Preparing settlement", "结算处理中"),
    bridging: t("Moving funds to Base", "跨链结算中"),
    "awaiting-buyer": t("Awaiting buyer", "等待买家"),
    matched: t("Buyer matched", "买家已接单"),
    delivering: t("Verifying payment", "核验付款中"),
    delivered: t("Delivered", "付款已完成"),
    returned: t("Returned to collection wallet", "已退回归集钱包"),
  };
  const notes = {
    identity: t(
      "Recipient identity changed. New payments are paused.",
      "收款账号身份有变，新付款已暂停。",
    ),
    source_gas: t(
      "Fund the collection address with BNB for network fees.",
      "归集地址需要 BNB 作为网络 Gas。",
    ),
    retry: t(
      "Provider unavailable. Ring will retry.",
      "结算服务暂不可用，系统将重试。",
    ),
    gas: t("Waiting for settlement gas.", "等待结算 Gas。"),
    bridge_review: t(
      "Bridge transfer awaiting reconciliation.",
      "跨链款项待核对。",
    ),
    expired_signed_route: t(
      "Waiting for transaction reconciliation.",
      "等待交易核对。",
    ),
    reverted: t(
      "Transaction reverted. Ring will retry.",
      "交易已回退，系统将重试。",
    ),
    bridge_refunded: t(
      "Bridge funds returned. Ring will retry.",
      "跨链资金已退回，系统将重试。",
    ),
  };
  return (
    "<h3>" +
    t("X Money payments", "X Money 付款") +
    "</h3>" +
    kv(
      t("Recipient", "收款人"),
      external("https://x.com/i/user/" + p.xid, esc("@" + p.handle)),
    ) +
    kv(
      t("Share of distributable tax", "可分配税款占比"),
      n(p.bps / 100, 2) + "%",
    ) +
    kv(
      t("Collection address", "BSC 归集地址"),
      external(scans.bsc + "/address/" + p.collector, short(p.collector)),
    ) +
    kv(
      t("Collected on BSC", "BSC 待结算余额"),
      p.assetBalance == null
        ? "—"
        : n(formatUnits(p.assetBalance, p.decimals), 8) + " " + esc(p.symbol),
    ) +
    (p.quote !== "0x0000000000000000000000000000000000000000"
      ? kv(
          t("BSC gas reserve", "BSC Gas 储备"),
          p.balanceWei == null
            ? "—"
            : n(formatUnits(p.balanceWei, 18), 8) + " BNB",
        ) +
        (p.balanceWei == null || BigInt(p.balanceWei) < 100000000000000n
          ? '<button id="payoutGas" class="outline">' +
            t("Fund gas · 0.0001 BNB", "补充 Gas · 0.0001 BNB") +
            "</button>"
          : "")
      : "") +
    kv(
      t("Available on Base", "Base 待付款余额"),
      p.baseUSDC == null ? "—" : n(formatUnits(p.baseUSDC, 6), 4) + " USDC",
    ) +
    kv(
      t("Verified USD paid", "已核验美元到账"),
      "$" + (p.paidCents / 100).toFixed(2),
    ) +
    kv(t("Settlement", "结算状态"), esc(labels[p.stage] || p.stage)) +
    (notes[p.note] ? '<p class="note">' + notes[p.note] + "</p>" : "") +
    (p.orders.length
      ? table(
          [
            t("Peer order", "Peer 订单"),
            t("Status", "状态"),
            t("Verified USD", "已核验美元"),
          ],
          p.orders.map((o) => [
            external("https://basescan.org/tx/" + o.tx, short(o.tx)),
            esc(labels[o.state] || o.state),
            "$" + (o.paid_cents / 100).toFixed(2),
          ]),
        )
      : '<small class="dim">' +
        t("Orders start at ", "每批达到 ") +
        p.thresholdUSDC +
        t(" USDC after costs.", " USDC 后发起付款。") +
        "</small>")
  );
}
async function flapDetail(c) {
  page().innerHTML =
    '<div class="tokenlayout"><section><div class="tokenhead">' +
    avatar(c, "big") +
    "<div><h1>" +
    esc(c.name) +
    "</h1><span>$" +
    esc(c.symbol) +
    " · " +
    (c.origin === "ring" ? "Ring / Flap" : "Flap") +
    " · BSC</span></div></div>" +
    '<div class="panel"><div class="between"><div><small class="eyebrow">' +
    t("Market price", "市场价格") +
    "</small><h2>" +
    px(c.price) +
    '</h2></div><b class="' +
    (c.change < 0 ? "down" : "up") +
    '">' +
    pct(c.change) +
    '</b></div><div class="between chartcontrols"><select class="select" id="series"><option value="market">' +
    t("Market price · USD", "市价 · 美元") +
    '</option><option value="trades">' +
    t("Portal fills", "Portal 成交") +
    " · " +
    esc(c.quote) +
    '</option></select><div class="row"><select id="period" aria-label="Interval" class="select"><option value="1">1h</option><option value="6">6h</option><option value="24" selected>24h</option><option value="168">7d</option></select><select class="select" aria-label="Chart style" id="style"><option value="candles">' +
    t("Candles", "K 线") +
    '</option><option value="line">' +
    t("Line", "折线") +
    '</option></select></div></div><div id="pricechart"></div><small class="dim" id="coverage"></small></div><div class="tabs detailtabs">' +
    [
      ["trades", t("Trades", "成交")],
      ["holders", t("Holders", "持有人")],
      ["about", t("Details", "详情")],
      ...(c.xMoney ? [["xmoney", "X Money"]] : []),
    ]
      .map(
        ([k, v]) =>
          '<button class="tab" data-dtab="' + k + '">' + v + "</button>",
      )
      .join("") +
    '</div><div class="panel" id="detailPane"></div></section><aside id="trade"></aside></div>';
  tradeWidget($("#trade"), c, true);
  let tab = "trades",
    history = null,
    historyError = "",
    samples = null,
    historyId = 0,
    sampleId = 0;
  const about = () =>
    (c.description ? "<p>" + esc(c.description) + "</p>" : "") +
    kv(
      t("Status", "状态"),
      c.status === 1
        ? t("Bonding curve", "内盘曲线")
        : t("Migrated to DEX", "已迁移至 DEX"),
    ) +
    kv(
      t("Token contract", "代币合约"),
      external(scans.bsc + "/token/" + c.ca, esc(c.ca)),
    ) +
    kv(t("Market cap", "市值"), usd(c.cap)) +
    kv(t("Pool liquidity", "池流动性"), usd(c.depth)) +
    kv(t("Pair asset", "报价资产"), esc(c.quote)) +
    (c.reserveQuote != null
      ? kv(
          t("Curve reserve", "内盘储备"),
          n(c.reserveQuote, 8) + " " + esc(c.quote),
        )
      : "") +
    kv(
      t("Migration progress", "毕业进度"),
      c.progress == null ? "—" : n(c.progress, 3) + "%",
    ) +
    kv(
      t("Buy / sell tax", "买卖税"),
      n(c.buyTax / 100) + "% / " + n(c.sellTax / 100) + "%",
    ) +
    (c.creator
      ? kv(
          t("Creator", "创建者"),
          external(scans.bsc + "/address/" + c.creator, short(c.creator)),
        )
      : "") +
    (c.hash
      ? kv(t("Creation transaction", "创建交易"), txLink("bsc", c.hash))
      : "") +
    (c.metadata ? kv(t("Metadata", "元数据"), esc(c.metadata)) : "") +
    '<div class="footlinks">' +
    external(
      "https://flap.sh/bnb/" + c.ca,
      t("View on Flap", "查看 Flap 市场"),
    ) +
    "</div>";
  function body() {
    document
      .querySelectorAll("[data-dtab]")
      .forEach((b) => b.classList.toggle("sel", b.dataset.dtab === tab));
    let html = tab === "xmoney" ? payoutPanel(c.xMoney) : about();
    if (tab === "holders") {
      const holders = c.topHolders || [];
      html =
        '<div class="between"><h3>' +
        t("Holders", "持有人") +
        " · " +
        n(c.holders) +
        "</h3>" +
        external(
          scans.bsc + "/token/" + c.ca + "#balances",
          t("View on BscScan", "在 BscScan 查看"),
        ) +
        "</div>" +
        (holders.length
          ? table(
              [
                t("Wallet", "钱包"),
                t("Balance", "数量"),
                t("Share of supply", "占总量"),
              ],
              holders.map((x) => [
                external(scans.bsc + "/address/" + x.address, short(x.address)),
                n(x.amount),
                c.supply ? n((100 * x.amount) / c.supply, 3) + "%" : "—",
              ]),
            )
          : empty(
              t(
                "Flap has not reported a holder breakdown for this token.",
                "Flap 暂未提供这个代币的持仓明细。",
              ),
            ));
    }
    if (tab === "trades") {
      html = history?.rows?.length
        ? table(
            [
              t("Time", "时间"),
              t("Side", "方向"),
              t("Tokens", "数量"),
              esc(c.quote),
              "Tx",
            ],
            history.rows
              .slice(0, 50)
              .map((x) => [
                age(x.ts),
                esc(x.side),
                compact(x.amount),
                n(x.quote, 8),
                txLink("bsc", x.tx),
              ]),
          )
        : empty(
            historyError ||
              (history
                ? t(
                    "No matching Portal trades in the indexed interval.",
                    "已索引时段内暂无匹配的 Portal 成交。",
                  )
                : t(
                    "Reading confirmed Portal trades…",
                    "正在读取已确认的 Portal 成交…",
                  )),
          );
    }
    $("#detailPane").innerHTML = html;
    if ($("#payoutGas") && c.xMoney)
      $("#payoutGas").onclick = async () => {
        if (!S.account) return connect();
        try {
          await sendSteps({
            chain: "bsc",
            account: S.account,
            id: "payout-gas-" + c.xMoney.collector,
            title: t("Fund settlement gas", "补充结算 Gas"),
            summary:
              kv(t("Recipient", "收款人"), esc("@" + c.xMoney.handle)) +
              kv(t("Collection address", "归集地址"), esc(c.xMoney.collector)),
            steps: [
              {
                label: t("Fund BSC network fees", "补充 BSC 网络费用"),
                tx: {
                  chainId: 56,
                  to: c.xMoney.collector,
                  value: "100000000000000",
                  data: "0x",
                },
              },
            ],
          });
        } catch (e) {
          notify(e.shortMessage || e.message);
        }
      };
  }
  function plot() {
    const market = $("#series").value === "market",
      source = market ? samples : history,
      raw = market ? samples?.rows : history?.rows?.slice().reverse();
    const slot =
        Number($("#period").value) > 24
          ? 3600
          : Number($("#period").value) > 1
            ? 300
            : 60,
      buckets = new Map();
    for (const tick of raw || []) {
      const time = Math.floor(tick.ts / slot) * slot;
      if (!Number.isFinite(tick.price)) continue;
      const b = buckets.get(time) || {
        t: time,
        o: tick.price,
        h: tick.price,
        l: tick.price,
        c: tick.price,
      };
      b.h = Math.max(b.h, tick.price);
      b.l = Math.min(b.l, tick.price);
      b.c = tick.price;
      buckets.set(time, b);
    }
    $("#pricechart").innerHTML = buckets.size
      ? chart(
          [...buckets.values()],
          $("#style").value,
          false,
          c.supply,
          market ? null : c.quote,
        )
      : empty(
          source
            ? t(
                "No observations in the selected interval.",
                "所选时间范围内暂无观测记录。",
              )
            : t("Loading observations…", "正在读取记录…"),
        );
    $("#coverage").textContent = market
      ? t(
          "USD observations recorded locally from Flap.",
          "本机记录的 Flap 美元价格快照。",
        )
      : history
        ? t(
            "Observed Portal fills. Latest block scan ",
            "Portal 成交记录。最近扫描区块 ",
          ) +
          history.from +
          " – " +
          history.to +
          (history.snapshot ? t(" · cached", " · 已缓存") : "")
        : historyError;
  }
  async function reload() {
    const hours = $("#period").value,
      i = ++historyId,
      j = ++sampleId;
    history = null;
    historyError = "";
    samples = null;
    body();
    plot();
    const fetchOne = async (key, cb) => {
      try {
        cb(
          await api(
            key + "?token=" + encodeURIComponent(c.ca) + "&hours=" + hours,
          ),
          null,
        );
      } catch (e) {
        cb(null, e.message);
      }
    };
    await Promise.all([
      fetchOne("observations", (d, e) => {
        if (j === sampleId) {
          samples = d || { rows: [] };
          plot();
          if (e && $("#series").value === "market")
            $("#coverage").textContent = e;
        }
      }),
      fetchOne("flap-history", (d, e) => {
        if (i === historyId) {
          history = d;
          historyError = e || "";
          body();
          plot();
        }
      }),
    ]);
  }
  document.querySelectorAll("[data-dtab]").forEach(
    (b) =>
      (b.onclick = async () => {
        tab = b.dataset.dtab;
        body();
        if (tab === "xmoney") {
          try {
            const latest = await api(
              "xmoney/status?token=" + encodeURIComponent(c.ca),
            );
            if (latest.payout) c.xMoney = latest.payout;
            if (tab === "xmoney") body();
          } catch {
            /* Keep the last confirmed snapshot. */
          }
        }
      }),
  );
  $("#period").onchange = reload;
  $("#series").onchange = plot;
  $("#style").onchange = plot;
  document.addEventListener("ring:market", reload);
  if (c.xMoney)
    document.addEventListener("ring:market", async () => {
      if (tab !== "xmoney") return;
      try {
        const { payout } = await api(
          "xmoney/status?token=" + encodeURIComponent(c.ca),
        );
        if (payout && tab === "xmoney") {
          c.xMoney = payout;
          body();
        }
      } catch {
        /* Keep the last observed settlement. */
      }
    });
  await reload();
}
export async function token() {
  const slug = decodeURIComponent(location.pathname.split("/")[3] || ""),
    a = slug.replace(/^flap-/, "");
  if (!valid(a))
    throw Error(t("Invalid BSC token address", "BSC 代币地址无效"));
  const c = await api("asset?token=" + encodeURIComponent(a));
  document.title = c.name + " ($" + c.symbol + ") · Ring";
  await flapDetail(c);
}
function networkArt(rows) {
  const data = rows
    .filter((c) => c.volume > 0)
    .sort((a, b) => b.volume - a.volume)
    .slice(0, 5);
  const xy = [
      [100, 92],
      [253, 61],
      [392, 90],
      [487, 161],
      [223, 184],
    ],
    colors = ["#bd9144", "#6389cb", "#52977f", "#9877ab", "#bd746f"];
  return (
    '<svg viewBox="0 0 600 250" role="img" aria-label="' +
    t("Markets by daily volume", "市场日成交量") +
    '">' +
    data
      .map((c, i) => {
        let rings = "";
        const [x, y] = xy[i];
        for (let j = 0; j < 5; j++) {
          const radius = 36 + j * 8;
          const points = Array.from({ length: 101 }, (_, k) => {
            const a = k * 0.02 * Math.PI,
              r = radius * (1 + 0.09 * Math.cos(3 * a + i));
            return (
              (x + Math.cos(a) * r * 1.28).toFixed(1) +
              "," +
              (y + Math.sin(a) * r * 0.74).toFixed(1)
            );
          });
          rings +=
            '<polygon points="' +
            points.join(" ") +
            '" stroke="' +
            colors[i] +
            '" stroke-width=".9" fill="' +
            colors[i] +
            '" fill-opacity=".035"/>';
        }
        return (
          '<a href="' +
          href(c) +
          '">' +
          rings +
          '<text text-anchor="middle" x="' +
          x +
          '" y="' +
          y +
          '" fill="currentColor" font-size="12">' +
          esc(c.symbol.slice(0, 12)) +
          '</text><text text-anchor="middle" x="' +
          x +
          '" y="' +
          (y + 17) +
          '" fill="currentColor" font-size="15" font-weight="650">' +
          usd(c.volume) +
          "</text></a>"
        );
      })
      .join("") +
    "</svg>"
  );
}
export async function live() {
  let generation = 0;
  async function draw() {
    const g = ++generation,
      m = S.market,
      coins = m.coins,
      volume = coins.reduce((a, c) => a + (c.volume || 0), 0),
      liquidity = coins.reduce((a, c) => a + (c.depth || 0), 0);
    page().innerHTML =
      '<div class="pagehead"><h1>' +
      t("Live data", "实时数据") +
      '</h1><span class="tag">' +
      net("bsc") +
      " BNB Chain</span></div>" +
      metrics([
        [t("Indexed markets", "收录市场"), n(coins.length)],
        [t("24h volume", "24h 成交额"), usd(volume)],
        [t("Listed liquidity", "已知流动性"), usd(liquidity)],
        [
          t("On curve", "内盘代币"),
          n(coins.filter((c) => c.status === 1).length),
        ],
        [t("Ring launches", "Ring 发行"), n(m.ringCount)],
      ]) +
      '<div class="livegrid"><section class="panel"><small class="eyebrow">FLAP · BSC</small><h2 style="margin:9px 0">' +
      t("Market leaders", "市场排行") +
      '</h2><p class="note">' +
      t(
        "By reported 24-hour trading volume.",
        "按已报告的 24 小时成交量排序。",
      ) +
      "</p>" +
      coins
        .filter((c) => c.volume != null)
        .sort((a, b) => b.volume - a.volume)
        .slice(0, 9)
        .map(
          (c) =>
            '<a class="feedrow between" href="' +
            href(c) +
            '"><span class="row">' +
            avatar(c, "mini") +
            " " +
            esc(c.symbol) +
            "</span><b>" +
            usd(c.volume) +
            "</b></a>",
        )
        .join("") +
      '</section><section class="stack"><div class="contour">' +
      networkArt(coins) +
      '</div><div class="panel"><h3>' +
      t("Confirmed Portal trades", "已确认的 Portal 成交") +
      '</h3><div id="latestTape" class="feed"><p class="note">' +
      t("Reading confirmed blocks…", "正在读取已确认区块…") +
      "</p></div></div></section></div>" +
      stamp(m.at, m.snapshot) +
      '<p class="note">' +
      t(
        "Totals cover the indexed markets with available values.",
        "合计统计当前已收录、且可取得对应数据的市场。",
      ) +
      "</p>";
    try {
      const d = await api("activity");
      if (g !== generation) return;
      $("#latestTape").innerHTML =
        table(
          [
            t("Time", "时间"),
            t("Side", "方向"),
            t("Token", "代币"),
            t("Amount", "数量"),
            "Tx",
          ],
          d.rows.slice(0, 30).map((x) => {
            const c = coins.find((c) => c.ca.toLowerCase() === x.token);
            return [
              age(x.ts),
              '<b class="' +
                (x.side === "Buy" ? "up" : "down") +
                '">' +
                esc(x.side) +
                "</b>",
              '<a class="link" href="/app/t/flap-' +
                x.token +
                '">' +
                esc(c?.symbol || short(x.token)) +
                "</a>",
              compact(x.amount),
              txLink("bsc", x.tx),
            ];
          }),
        ) +
        (!d.rows.length
          ? empty(t("No recorded trades yet.", "暂无记录成交。"))
          : "") +
        '<small class="dim">' +
        t("Last scan", "最近扫描") +
        " #" +
        n(d.from) +
        " – #" +
        n(d.to) +
        "</small>";
    } catch (e) {
      if (g === generation) $("#latestTape").textContent = e.message;
    }
  }
  await draw();
  document.addEventListener("ring:market", draw);
}
export async function profile() {
  const a =
    new URLSearchParams(location.search).get("wallet") ||
    decodeURIComponent(location.pathname.split("/")[3] || "") ||
    S.account ||
    "";
  page().innerHTML =
    '<div class="pagehead"><h1>' +
    t("Profile", "账户") +
    '</h1></div><form class="row profileform" id="addrForm"><input class="textin" id="publicAddr" aria-label="EVM address" placeholder="' +
    t("Look up a BSC wallet", "查询 BSC 钱包") +
    '" value="' +
    esc(a) +
    '"><button class="primary">' +
    t("View", "查看") +
    '</button></form><div id="profileContent"></div>';
  $("#addrForm").onsubmit = (e) => {
    e.preventDefault();
    const v = $("#publicAddr").value.trim();
    if (!valid(v)) {
      notify(t("Enter a valid EVM address", "请输入有效的 EVM 地址"));
      return;
    }
    location.assign("/app/profile?wallet=" + v);
  };
  if (!a) {
    $("#profileContent").innerHTML =
      '<div class="centerbox panel stack"><h2>' +
      t("Your wallet on Ring", "你的 Ring 钱包账户") +
      '</h2><p class="muted">' +
      t(
        "View BNB, Flap holdings and launches from one BSC wallet.",
        "查看同一个 BSC 钱包的 BNB、Flap 持仓及发行记录。",
      ) +
      '</p><button class="primary" data-wallet>' +
      t("Connect wallet", "连接钱包") +
      "</button></div>";
    document.addEventListener(
      "ring:wallet",
      () => {
        if (S.account) location.assign("/app/profile?wallet=" + S.account);
      },
      { once: true },
    );
    return;
  }
  if (!valid(a)) throw Error(t("Invalid EVM address", "EVM 地址无效"));
  $("#profileContent").innerHTML =
    '<div class="panel" style="margin-top:24px">' +
    t("Reading BSC wallet balances…", "正在读取 BSC 钱包余额…") +
    "</div>";
  const r = await api("portfolio?wallet=" + a);
  let tab = "holdings";
  function draw() {
    const p = $("#profileContent");
    p.innerHTML =
      '<div class="profiletop between"><div><small class="eyebrow">BSC WALLET</small><h2 class="heroaddress">' +
      short(a) +
      '</h2></div><button class="outline" data-copy="' +
      a +
      '">' +
      ic("copy") +
      " " +
      t("Copy", "复制") +
      "</button></div>" +
      metrics([
        ["BNB", n(r.native, 7)],
        [
          t("Priced holdings", "可计价持仓"),
          usd(r.rows.reduce((a, x) => a + (x.value ?? 0), 0)),
        ],
        [
          t("Held coins", "持币种数"),
          n(r.rows.filter((x) => Number(x.balance) > 0).length),
        ],
        [
          t("Created on Ring", "Ring 发行"),
          n(r.rows.filter((x) => x.created).length),
        ],
        [t("Unread balances", "未读取余额"), n(r.unread)],
      ]) +
      '<div class="tabs">' +
      [
        ["holdings", t("Coins", "代币")],
        ["created", t("Created", "已创建")],
        ["activity", t("Activity", "活动")],
      ]
        .map(
          ([k, v]) =>
            '<button data-k="' +
            k +
            '" class="tab ' +
            (k === tab ? "sel" : "") +
            '">' +
            v +
            "</button>",
        )
        .join("") +
      '</div><div id="pdata"></div><p class="source">' +
      t("BSC balance check", "BSC 余额查询") +
      " · " +
      esc(new Date(r.readAt).toLocaleString()) +
      "</p>";
    p.querySelectorAll("[data-k]").forEach(
      (b) =>
        (b.onclick = () => {
          tab = b.dataset.k;
          draw();
        }),
    );
    const body = $("#pdata");
    if (tab === "activity") {
      const entries = journal().filter(
        (x) => x.account?.toLowerCase() === a.toLowerCase(),
      );
      body.innerHTML = entries.length
        ? table(
            [t("Action", "操作"), t("State", "状态"), "Tx", ""],
            entries.map((x, i) => [
              esc(x.title),
              esc(x.state),
              txLink(x.chain || "bsc", x.hash),
              ["unknown", "awaiting-wallet", "sent"].includes(x.state)
                ? '<button class="link" data-check="' +
                  i +
                  '">' +
                  t("Check receipt", "核实回执") +
                  "</button>"
                : "",
            ]),
          )
        : empty(
            t(
              "No transactions recorded by this browser.",
              "本机暂无交易记录。",
            ),
          );
      body.querySelectorAll("[data-check]").forEach(
        (b) =>
          (b.onclick = async () => {
            try {
              const x = entries[+b.dataset.check];
              const h = x.hash || prompt(t("Transaction hash", "交易哈希"));
              if (h) {
                await reconcile(x, h);
                draw();
              }
            } catch (e) {
              notify(e.message);
            }
          }),
      );
      return;
    }
    const data = r.rows.filter((x) =>
      tab === "created" ? x.created : Number(x.balance) > 0,
    );
    body.innerHTML = data.length
      ? table(
          [t("Coin", "代币"), t("Balance", "余额"), t("Value", "价值")],
          data.map((x) => [
            '<a class="link" href="/app/t/' +
              x.slug +
              '">' +
              esc(x.name) +
              " · $" +
              esc(x.symbol) +
              "</a>",
            n(x.balance, 6),
            usd(x.value),
          ]),
        )
      : empty(
          t(
            "No matching Flap coins in the Ring index.",
            "Ring 索引中暂无匹配的 Flap 代币。",
          ),
        );
  }
  draw();
}
export function docs() {
  const sections = [
    [
      "ring",
      t("Ring on BNB Chain", "币安链上的 Ring"),
      t(
        "Ring maintains its own market catalog, launch receipts and trade index. Ring-created coins and the project owner’s $RING use Flap. Your connected wallet holds the assets and signs each transaction.",
        "Ring 维护自己的市场目录、发行回执和成交索引。用户新币及项目方的 $RING 均由 Flap 发行。资产由用户钱包持有，每笔交易在钱包中签名。",
      ),
    ],
    [
      "launch",
      t("Token launch", "代币发行"),
      t(
        "Choose a name, ticker, quote asset and initial buy. Publish the image and metadata through Flap, or use a Flap-pinned CID. Ring predicts the address, checks the actual contract call and shows its terms before signing. A matching Portal creation event and three confirmations admit the coin to the Ring launch list.",
        "填写名称、代码、报价币与首购，通过 Flap 发布图片和元数据，或填写已固定的 CID。Ring 预测合约地址、模拟真实调用并展示签名参数。核对创建事件并达到三次确认后收录至 Ring 发行列表。",
      ),
    ],
    [
      "fees",
      t("Fees and rewards", "费用与奖励"),
      t(
        "Standard tokens use the V7 holder-dividend fee configuration. V6 tax tokens let the creator set buy and sell rates and split tax between holders, a beneficiary, burning and liquidity. The review shows these allocations. The current Ring frontend adds no fee recipient.",
        "标准币采用 V7 持有人分红方案。V6 税币可分别设置买卖税，并分配给持有人、受益人、销毁及流动性。确认页展示具体参数，当前 Ring 前端无额外收费地址。",
      ),
    ],
    [
      "markets",
      t("Markets and quotes", "市场与报价"),
      t(
        "The market combines confirmed Ring launches, the public Flap BSC board and tokens seen in confirmed Portal trades. Reported USD volume and liquidity cover the displayed catalog. Ring quotes the actual input and output assets at Flap Portal. Minimum output is encoded after applying your slippage limit.",
        "市场汇集 Ring 已确认发行、Flap BSC 公共榜单与已确认 Portal 成交中发现的代币。美元成交额和流动性仅统计已收录市场。Ring 从 Flap Portal 读取真实报价，按你的滑点上限编码最低到账。",
      ),
    ],
    [
      "history",
      t("Trade history", "成交记录"),
      t(
        "The local index reads confirmed Portal events while Ring runs. Charts aggregate observed trades into candles in the pair asset. Data coverage starts with the local index. Flap’s official token page provides its broader market history.",
        "Ring 运行期间，本地索引读取已确认的 Portal 事件，按报价资产将已观察到的成交汇成 K 线。本地记录从索引运行时开始，Flap 官方代币页提供更长的市场历史。",
      ),
    ],
    [
      "cross-chain",
      t("Cross-chain markets and transfers", "跨链市场与转移"),
      t(
        "Open 跨链 to compare Pangea markets by network, request a bridge quote and track source and arrival transactions. Each asset has its own supported routes. Standard transfers with verified OFT parameters can be signed in Ring. Other routes open Pangea’s official bridge.",
        "在「跨链」可对比 Pangea 各链市场、获取跨链报价、查看源链与目标链交易。每种资产的可用路线由 Pangea 提供。Ring 核实标准 OFT 路线的参数后，可在站内完成钱包签名；其他路线在 Pangea 官方桥完成。",
      ),
    ],
    [
      "transfer",
      t("Transfers and receipts", "转账与回执"),
      t(
        "Use Transfer to send BNB or a selected Flap token to a BSC address. Review the full recipient and native value. A hash is saved at submission. Profile can recheck a pending receipt against the wallet’s original request.",
        "转账页支持向 BSC 地址发送 BNB 或已选择的 Flap 代币。请核对完整收款地址与原生币金额。提交时保存哈希，账户页可按原交易内容复核待确认回执。",
      ),
    ],
    [
      "project",
      t("Project token", "项目代币"),
      t(
        "The project owner launches $RING on Flap. The official asset page activates after its BSC address is configured and Flap state can be read.",
        "项目方自行在 Flap 发行 $RING。填入 BSC 合约地址并读取到 Flap 状态后，项目币页面启用。",
      ),
    ],
  ];
  page().innerHTML =
    '<div class="pagehead"><h1>' +
    t("Ring documentation", "Ring 文档") +
    '</h1><span class="tag">Flap · BSC 56</span></div><div class="docsgrid"><nav class="docnav"><span class="eyebrow">' +
    t("Contents", "目录") +
    "</span>" +
    sections.map(([k, v]) => '<a href="#' + k + '">' + v + "</a>").join("") +
    '</nav><article class="article"><p class="eyebrow">RING / BNB SMART CHAIN</p><h1>' +
    t("The BSC launchpad", "币安链发射台") +
    '</h1><div class="gap"></div>' +
    sections
      .map(
        ([k, title, body]) =>
          '<section id="' +
          k +
          '"><h2>' +
          title +
          "</h2><p>" +
          body +
          "</p></section>",
      )
      .join("") +
    external(
      "https://docs.flap.sh/en/flap/v2/developers/bonding-curve/launch-tokens",
      t("Flap launch specification", "Flap 发行规范"),
    ) +
    "</article></div>";
  if (location.hash)
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
