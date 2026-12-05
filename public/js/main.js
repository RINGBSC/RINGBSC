import {
  S,
  t,
  $,
  esc,
  ic,
  net,
  netNames,
  ref,
  external,
  usd,
  n,
  px,
  pct,
  short,
  api,
  notify,
  modal,
  searchDialog,
  href,
  saved,
  stamp,
} from "./ui.js";
import { sky } from "./sky.js";
import { connect, restore } from "./wallet.js";
import { explore, live, profile, docs, token, projectToken } from "./pages.js";
import { swap, move } from "./trade.js";
import { launch } from "./launch.js";
document.documentElement.classList.toggle(
  "dark",
  localStorage.getItem("ring.theme") === "dark",
);
document.documentElement.lang = S.lang === "zh" ? "zh-CN" : "en";
const home = location.pathname === "/",
  paths = location.pathname.split("/").filter(Boolean),
  page = paths[1] || "explore";
const publishedCA = document.querySelector('meta[name="ring-project-token"]')?.content || "";
const nav = [
  ["explore", t("Explore", "发现")],
  ["swap", t("Swap", "兑换")],
  ["bridge", "跨链"],
  ["transfer", t("Transfer", "转账")],
  ["live", t("Live data", "实时数据")],
  ["profile", t("Profile", "账户")],
];
const brand =
  '<a class="brand" href="/" aria-label="Ring home"><img src="/assets/ring.svg" alt=""><span>Ring</span></a>';
function tools(isHome) {
  return (
    '<div class="tools"><button class="lang" data-lang aria-label="Language">' +
    ic("globe") +
    (S.lang === "zh" ? "中文" : "EN") +
    "</button>" +
    (isHome ? theme() : "") +
    external(
      "https://flap.sh/",
      '<span title="Flap">F</span><span class="sr">Flap</span>',
      "iconbtn",
    ) +
    '<a class="iconbtn" href="/app/docs" title="' +
    t("Ring documentation", "Ring 文档") +
    '">' +
    ic("docs") +
    "</a>" +
    external(
      "https://github.com/RINGBSC",
      t("GitHub docs", "GitHub 文档"),
      "outline",
    ) +
    (isHome
      ? '<a class="primary" href="/app/explore">' +
        t("Open app", "进入应用") +
        "</a>"
      : theme() +
        '<button class="primary" data-wallet>' +
        t("Connect", "连接钱包") +
        "</button>") +
    "</div>"
  );
}
function theme() {
  return (
    '<button class="iconbtn" data-theme title="' +
    t("Switch theme", "切换主题") +
    '">' +
    ic("theme") +
    "</button>"
  );
}
const help =
  '<button class="help" title="' +
  t("Help & documentation", "帮助与文档") +
  '" data-help>' +
  ic("chat") +
  "</button>";
if (home) {
  document.body.classList.add("home");
  $("#root").innerHTML =
    '<div class="land">' +
    [0.34, 0.462, 0.63, 0.856, 1.14]
      .map(
        (d, i) =>
          '<div class="orbit ' +
          (i % 2 ? "dash" : "") +
          '" style="--diam:' +
          d * 100 +
          'vw"></div>',
      )
      .join("") +
    '<header class="land-head">' +
    brand +
    '<nav class="links">' +
    nav
      .filter(([key]) =>
        ["explore", "bridge", "transfer", "live"].includes(key),
      )
      .map(([k, v]) => '<a href="/app/' + k + '">' + v + "</a>")
      .join("") +
    "</nav>" +
    tools(true) +
    '</header><main class="hero"><h1>' +
    t("The BNB Chain", "Ring 币安链") +
    "<br>" +
    t("Launchpad", "发射台") +
    "</h1><p>" +
    t(
      "Launch your coin on Flap. Explore and trade BNB Chain markets",
      "通过 Flap 发币，发现并交易币安链市场。",
    ) +
    " <b>" +
    t("with Ring.", "尽在 Ring。") +
    '</b></p><div class="actions"><a class="primary" href="/app/launch">' +
    t("Create a token", "创建代币") +
    '</a><a class="link" href="/app/explore">' +
    t("Open app", "进入应用") +
    ' →</a></div><a id="projectCA" class="project-ca" target="_blank" rel="noopener noreferrer" ' +
    (publishedCA ? 'href="https://bscscan.com/token/' + esc(publishedCA) + '">$RING CA · ' + esc(publishedCA) : 'hidden>') +
    '</a><div class="worlds" id="pairWorlds"></div></main><footer class="land-foot">' +
    [
      "$RING · Flap",
      t("BSC markets", "BSC 市场"),
      t("Indexed 24h volume", "收录市场 24h 成交"),
      t("Launched on Ring", "Ring 站内发行"),
    ]
      .map(
        (x, i) =>
          '<a href="' +
          (i === 0 ? "/app/ring" : i === 1 ? "/app/explore" : "/app/live") +
          '" class="metric"><span>' +
          x +
          '</span><b id="fig' +
          i +
          '">—</b></a>',
      )
      .join("") +
    "</footer></div>" +
    help;
} else {
  document.title =
    (nav.find((x) => x[0] === page)?.[1] ||
      {
        launch: t("Create a coin", "创建代币"),
        t: t("Coin", "代币详情"),
        docs: t("Docs", "文档"),
        collector: t("$RING tax collector", "$RING 专用收税合约"),
        ring: "$RING",
      }[page] ||
      "Ring") + " · Ring";
  $("#root").innerHTML =
    '<div class="layout ' +
    (localStorage.getItem("ring.narrow") === "1" ? "narrow" : "") +
    '"><aside class="side"><div class="side-top">' +
    brand +
    '<button data-collapse title="' +
    t("Toggle sidebar", "切换侧栏") +
    '">«</button></div><nav>' +
    nav
      .map(
        ([k, v]) =>
          '<a class="navitem ' +
          (page === k ? "active" : "") +
          '" title="' +
          v +
          '" href="/app/' +
          k +
          '">' +
          ic(k) +
          '<span class="navtext">' +
          v +
          "</span>" +
          (k === "explore" ? '<span class="count" id="count"></span>' : "") +
          "</a>",
      )
      .join("") +
    '<a class="primary launch-nav" href="/app/launch">' +
    ic("plus") +
    '<span class="navtext">' +
    t("Create coin", "创建代币") +
    '</span></a></nav><div class="side-bottom"><a class="navitem ' +
    (page === "docs" ? "active" : "") +
    '" href="/app/docs">' +
    ic("docs") +
    '<span class="navtext">' +
    t("Docs", "文档") +
    '</span></a><a class="side-stats" href="/app/ring"><strong>$RING <small class="dim">· Flap</small></strong><div class="between"><span class="muted">' +
    t("Market cap", "市值") +
    '</span><b id="sidecap">—</b></div><div class="between"><span class="muted">' +
    t("Pool liquidity", "池流动性") +
    '</span><b id="sidedepth">—</b></div></a></div></aside><div class="content"><header class="topbar"><button class="searchbtn" data-search><span class="loupe">' +
    ic("search") +
    "</span>" +
    t("Search for any coin", "搜索代币") +
    "<kbd>/</kbd></button>" +
    tools(false) +
    '</header><main class="page" id="page"><p class="source">' +
    t("Reading markets…", "读取市场中…") +
    "</p></main></div></div>" +
    help;
}
sky(home);
document.addEventListener("click", async (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.hasAttribute("data-theme")) {
    document.documentElement.classList.toggle("dark");
    localStorage.setItem(
      "ring.theme",
      document.documentElement.classList.contains("dark") ? "dark" : "light",
    );
    document.dispatchEvent(new Event("ring:theme"));
  }
  if (b.hasAttribute("data-lang")) {
    const d = modal(
      t("Language", "语言"),
      '<button class="result" data-l="en">English</button><button class="result" data-l="zh">简体中文</button>',
    );
    d.querySelectorAll("[data-l]").forEach(
      (el) =>
        (el.onclick = () => {
          localStorage.setItem("ring.lang", el.dataset.l);
          location.reload();
        }),
    );
  }
  if (b.hasAttribute("data-help"))
    modal(
      t("Ring support", "Ring 帮助"),
      "<p>" +
        t(
          "Ring uses its own BSC market index and Flap Portal for token launches and swaps.",
          "Ring 维护自己的 BSC 市场索引，通过 Flap Portal 发币与兑换。",
        ) +
        '</p><div class="footlinks"><a class="outline" href="/app/docs">' +
        t("Read Ring docs", "查看 Ring 文档") +
        "</a>" +
        external(
          "https://docs.flap.sh/en/flap/v2/developers",
          t("Flap handbook", "Flap 手册"),
          "outline",
        ) +
        "</div>",
    );
  if (b.hasAttribute("data-wallet")) connect();
  if (b.hasAttribute("data-search") && S.market)
    searchDialog((c) => location.assign(href(c)));
  if (b.hasAttribute("data-collapse")) {
    const l = $(".layout");
    l.classList.toggle("narrow");
    b.textContent = l.classList.contains("narrow") ? "»" : "«";
    localStorage.setItem(
      "ring.narrow",
      l.classList.contains("narrow") ? "1" : "0",
    );
  }
  if (b.dataset.watch) {
    const w = new Set(saved()),
      slug = b.dataset.watch;
    const already = w.delete(slug);
    if (!already) w.add(slug);
    localStorage.setItem("ring.watch", JSON.stringify([...w]));
    notify(
      already
        ? t("Removed from watchlist", "已移出收藏")
        : t("Added to watchlist", "已加入收藏"),
    );
    document.dispatchEvent(new Event("ring:watch"));
  }
  if (b.dataset.copy) {
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      notify(t("Copied", "已复制"));
    } catch {
      notify(b.dataset.copy);
    }
  }
});
document.addEventListener("keydown", (e) => {
  if (
    e.key === "/" &&
    !e.ctrlKey &&
    !e.metaKey &&
    !$("#dialog").open &&
    !e.target.matches("input,textarea,select") &&
    S.market
  ) {
    e.preventDefault();
    searchDialog((c) => location.assign(href(c)));
  }
});
function globalStats() {
  const c = S.market.project,
    available = S.market.coins.filter((x) => x.ca).length;
  if (home) {
    const address = S.market.projectAddress ?? publishedCA;
    const link = $("#projectCA");
    if (address) {
      link.href = "https://bscscan.com/token/" + address;
      link.textContent = "$RING CA · " + address;
      link.hidden = false;
    } else {
      link.hidden = true;
      link.removeAttribute("href");
      link.textContent = "";
    }
    $("#fig0").textContent = c
      ? px(c.price)
      : address ? t("Price unavailable", "暂无价格") : t("Address pending", "待公布地址");
    $("#fig1").textContent = n(available);
    $("#fig2").textContent = usd(
      S.market.coins
        .filter((c) => c.volume != null)
        .reduce((a, c) => a + c.volume, 0),
    );
    $("#fig3").textContent = n(S.market.ringCount);
    $(".land-foot").title =
      (S.market.snapshot
        ? t("Saved snapshot", "已保存快照")
        : t("Indexed", "索引时间")) +
      " " +
      S.market.at;
  } else {
    $("#count").textContent = available;
    $("#sidecap").textContent = usd(c?.cap);
    $("#sidedepth").textContent = usd(c?.depth);
  }
}
async function updateMarket() {
  S.market = await api("market");
  globalStats();
}
async function start() {
  if (!home && page === "launch") {
    updateMarket().catch(() => {});
    restore().catch(() => {});
    return launch();
  }
  if (!home && page === "collector") {
    updateMarket().catch(() => {});
    await restore().catch(() => {});
    const { showCollector } = await import("./collector.js");
    return showCollector();
  }
  if (!home && page === "docs") {
    updateMarket().catch(() => {});
    restore().catch(() => {});
    return docs();
  }
  await updateMarket();
  if (home) {
    const d = await api("stocks");
    const symbols = ["BNB", "USDT", "USDC", "MYX", "AAPL", "NVDA"];
    const pairs = symbols
      .map((k) =>
        d.tokens.find((x) => x.symbol === k || x.symbol.startsWith(k)),
      )
      .filter(Boolean);
    document.querySelector("#pairWorlds").innerHTML = pairs
      .map(
        (x, i) =>
          '<a href="/app/launch?pair=' +
          encodeURIComponent(x.address) +
          '" aria-label="' +
          esc(x.symbol) +
          '" title="' +
          esc(x.symbol) +
          '" style="--delay:-' +
          i * 1.6 +
          's"><span class="paircoin pair' +
          i +
          '">' +
          esc(x.symbol.slice(0, 4)) +
          "</span></a>",
      )
      .join("");
    return;
  }
  await restore();
  const routes = {
    explore,
    swap,
    bridge: async () => (await import("./bridge.js")).bridgePage(),
    transfer: move,
    live,
    profile,
    t: token,
    ring: projectToken,
  };
  if (routes[page]) await routes[page]();
  else
    $("#page").innerHTML =
      '<h1>404</h1><a class="link" href="/app/explore">' +
      t("Back to markets", "返回市场") +
      "</a>";
}
start().catch((e) => {
  const el = $("#page");
  if (el)
    el.innerHTML =
      '<p class="msg">' +
      esc(e.message) +
      '</p><button class="outline" id="retry">' +
      t("Retry", "重试") +
      "</button>";
  if ($("#retry")) $("#retry").onclick = () => location.reload();
});
setInterval(async () => {
  if (document.hidden) return;
  try {
    await updateMarket();
    document.dispatchEvent(new Event("ring:market"));
  } catch {}
}, 60000);
