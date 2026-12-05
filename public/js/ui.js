import { bridgeNetworks } from "./bridge-networks.js";
export const S = {
  market: null,
  lang: localStorage.getItem("ring.lang") || "en",
  account: "",
  provider: null,
};
export const t = (en, zh) => (S.lang === "zh" ? zh : en);
export const $ = (s, node = document) => node.querySelector(s);
export const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
export const short = (a) => (a ? a.slice(0, 6) + "…" + a.slice(-4) : "—");
export const valid = (a) => /^0x[0-9a-f]{40}$/i.test(a || "");
export const n = (v, max = 2) =>
  v == null || !Number.isFinite(Number(v))
    ? "—"
    : Number(v).toLocaleString("en-US", { maximumFractionDigits: max });
export const compact = (v) =>
  v == null
    ? "—"
    : Intl.NumberFormat("en", {
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(v);
export const usd = (v) =>
  v == null || !Number.isFinite(Number(v))
    ? "—"
    : "$" + (Math.abs(v) >= 1000 ? compact(v) : n(v, 2));
export function px(v) {
  if (v == null || !Number.isFinite(Number(v))) return "—";
  if (v === 0) return "$0";
  if (v >= 0.01) return "$" + n(v, 4);
  const [m, e] = Number(v).toExponential(3).split("e");
  const zeros = -Number(e) - 1;
  return zeros >= 3
    ? "$0.0" +
        String(zeros)
          .split("")
          .map((n) => "₀₁₂₃₄₅₆₇₈₉"[n])
          .join("") +
        m.replace(".", "")
    : "$" + Number(v).toPrecision(4);
}
export const pct = (v) =>
  v == null ? "—" : (v >= 0 ? "+" : "") + n(v, 2) + "%";
export const age = (ts) => {
  if (!ts) return "—";
  let m = Math.max(0, Math.floor((Date.now() / 1000 - ts) / 60));
  return m < 60
    ? m + "m"
    : m < 1440
      ? Math.floor(m / 60) + "h"
      : Math.floor(m / 1440) + "d";
};
export const ref = "https://flap.sh";
export const href = (c) => "/app/t/" + encodeURIComponent(c.slug);
export const netNames = Object.fromEntries(
  Object.entries(bridgeNetworks).map(([key, chain]) => [key, chain.name]),
);
export const ids = Object.fromEntries(
  Object.entries(bridgeNetworks)
    .filter(([, chain]) => chain.id)
    .map(([key, chain]) => [key, chain.id]),
);
export const scans = Object.fromEntries(
  Object.entries(bridgeNetworks).map(([key, chain]) => [key, chain.scan]),
);
const logos = {
  bsc: [
    "#edba18",
    '<path fill="white" d="m12 1 4 4-4 4-4-4zm-7 7 4 4-4 4-4-4zm14 0 4 4-4 4-4-4zm-7 7 4 4-4 4-4-4zm0-6 3 3-3 3-3-3z"/>',
  ],
};
export function net(k) {
  const [color, d] = logos[k] || logos.bsc;
  return (
    '<span class="network" style="--net:' +
    color +
    '" title="' +
    esc(netNames[k] || k) +
    '"><svg viewBox="0 0 24 24" aria-hidden="true">' +
    d +
    "</svg></span>"
  );
}
const glyph = {
  bridge:
    '<path d="M3 17V9m18 8V9M2 16h20M3 10c5 0 5-6 9-6s4 6 9 6M7 10v6m5-12v12m5-6v6"/>',
  explore:
    '<circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5z"/>',
  swap: '<path d="M3 8h15l-3-3m6 11H6l3 3M18 8l-3 3M6 16l3-3"/>',
  transfer: '<path d="M4 8h16m-4-4 4 4-4 4M20 16H4l4-4m-4 4 4 4"/>',
  live: '<path d="M2 14h5l3-10 4 16 3-8h5"/>',
  profile:
    '<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 9h18m-6 4h6"/>',
  docs: '<path d="M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1zm0 0v15"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  theme:
    '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 1 1 0 16z" fill="currentColor"/>',
  chat: '<path d="M4 19.5 5.2 16a8.6 8.6 0 1 1 3.3 3z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12m0-12L6 18"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  lens: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M10 4v16"/>',
  image:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m4 18 6-6 3 3 3-5 5 5"/>',
  flame:
    '<path d="M11 2c2 7-4 7-2 12-2-1-2-3-2-4-6 6 0 13 6 11 8-2 7-9 2-13 .5 4-1 5-2 5 0-3 1-6-2-11z"/>',
  x: '<path d="m4 3 15 18h2L6 3zM20 3 4 21"/>',
  telegram:
    '<path fill="currentColor" stroke="none" d="m2 11 19-8-4 18-6-6 7-8-9 7z"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V4H4v12h4"/>',
  arrow: '<path d="M4 12h15m-5-5 5 5-5 5"/>',
  star: '<path d="m12 2 3 6.2 6.8 1-4.9 4.8 1.2 6.8-6.1-3.2-6.1 3.2 1.2-6.8-4.9-4.8 6.8-1z"/>',
};
export function ic(k) {
  return (
    '<svg viewBox="0 0 24 24" class="svgicon" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (glyph[k] || "") +
    "</svg>"
  );
}
export const external = (url, label, cl = "link") =>
  '<a rel="noopener noreferrer" target="_blank" class="' +
  cl +
  '" href="' +
  esc(url) +
  '">' +
  label +
  "</a>";
export function avatar(c, size = "") {
  const initials = (c.symbol || "?").slice(0, 2).toUpperCase(),
    h =
      [...String(c.slug || c.symbol)].reduce((a, x) => a + x.charCodeAt(0), 0) %
      360;
  let img = "";
  const id = String(c.image || "")
    .replace(/^https:\/\/flap\.mypinata\.cloud\/ipfs\//, "")
    .replace(/^ipfs:\/\//, "");
  if (/^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{40,110})$/.test(id))
    img =
      '<img loading="lazy" referrerpolicy="no-referrer" alt="" src="https://flap.mypinata.cloud/ipfs/' +
      id +
      '">';
  return (
    '<span class="avatar ' +
    size +
    '" style="--avbg:hsl(' +
    h +
    ' 50% 88%)">' +
    esc(initials) +
    img +
    "</span>"
  );
}
export function kv(k, v) {
  return '<div class="kv"><span>' + k + "</span><b>" + v + "</b></div>";
}
export function empty(s) {
  return '<div class="empty">' + esc(s) + "</div>";
}
export async function api(endpoint, body) {
  const r = await fetch(
    "/api/" + endpoint,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const d = await r.json();
  if (!r.ok) throw Error(d.error || t("Request failed", "请求失败"));
  return d;
}
export function notify(s) {
  const n = $("#notice");
  n.textContent = s;
  n.classList.add("on");
  clearTimeout(notify.id);
  notify.id = setTimeout(() => n.classList.remove("on"), 4500);
}
export function modal(title, html) {
  const d = $("#dialog");
  if (d.open) d.close();
  d.innerHTML =
    '<div class="between"><h2>' +
    esc(title) +
    '</h2><button class="iconbtn" aria-label="' +
    t("Close", "关闭") +
    '" data-close>' +
    ic("close") +
    '</button></div><div class="body">' +
    html +
    "</div>";
  d.showModal();
  $("[data-close]", d).onclick = () => d.close();
  return d;
}
export const stamp = (at, snapshot) =>
  '<p class="source">' +
  t("Ring index · Flap", "Ring 索引 · Flap") +
  " · " +
  (snapshot
    ? t("Saved snapshot", "已保存快照")
    : t("Last indexed", "索引时间")) +
  " " +
  esc(
    at ? new Date(at).toLocaleString(S.lang === "zh" ? "zh-CN" : "en-GB") : "—",
  ) +
  "</p>";
export function searchDialog(
  fn,
  filter = () => true,
  title = t("Search markets", "搜索市场"),
) {
  const dialog = modal(
    title,
    '<input class="searchinput" id="lookup" placeholder="' +
      t("Name, ticker or contract address", "名称、代码或合约地址") +
      '"><div class="results"></div>',
  );
  const input = $("#lookup", dialog),
    results = $(".results", dialog),
    list = S.market.coins
      .filter(filter)
      .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1));
  function update() {
    const query = input.value.trim().toLowerCase(),
      hits = list
        .filter((c) =>
          [c.name, c.symbol, c.ca, c.slug].some((v) =>
            v?.toLowerCase().includes(query),
          ),
        )
        .slice(0, 50);
    results.innerHTML = hits
      .map(
        (c, i) =>
          '<button class="result" data-hit="' +
          i +
          '">' +
          avatar(c) +
          "<div><b>" +
          esc(c.name) +
          "</b><br><small>" +
          esc(c.symbol) +
          ' · BSC</small></div><span class="push">' +
          px(c.price) +
          "</span></button>",
      )
      .join("");
    for (const button of results.querySelectorAll("[data-hit]"))
      button.onclick = () => {
        dialog.close();
        fn(hits[Number(button.dataset.hit)]);
      };
    if (hits.length) return;
    if (!valid(query)) {
      results.innerHTML = empty(t("No matching coin", "没有匹配代币"));
      return;
    }
    const lookup = document.createElement("button");
    lookup.className = "result";
    lookup.textContent = t(
      "Look up this contract on Flap",
      "在 Flap 查询这个合约",
    );
    results.append(lookup);
    lookup.onclick = async () => {
      lookup.disabled = true;
      try {
        const coin = await api("asset?token=" + query);
        if (!dialog.open || input.value.trim().toLowerCase() !== query) return;
        if (!filter(coin))
          throw Error(t("Unavailable for this action", "此操作不支持该代币"));
        dialog.close();
        fn(coin);
      } catch (e) {
        lookup.textContent = e.message;
        lookup.disabled = false;
      }
    };
  }
  input.oninput = update;
  update();
  input.focus();
}
export function card(c) {
  return (
    '<article class="coincard"><a class="coinsum" href="' +
    href(c) +
    '"><div class="coin-id">' +
    avatar(c) +
    '<div><h3 class="ell">' +
    esc(c.name) +
    '</h3><span class="muted">$' +
    esc(c.symbol) +
    " &nbsp;<small>" +
    (c.listed ? age(c.listed) : "") +
    '</small></span></div></div><div class="price"><b>' +
    usd(c.cap) +
    '</b><div class="small muted">' +
    px(c.price) +
    '</div><strong class="small ' +
    (c.change < 0 ? "down" : "up") +
    '">' +
    pct(c.change) +
    '</strong><div class="small muted">Vol ' +
    usd(c.volume) +
    '</div></div></a><div class="cardfoot"><small>' +
    (c.ca
      ? net("bsc") +
        " &nbsp; " +
        (c.origin === "ring" ? "Ring / Flap" : "Flap") +
        " · BSC"
      : t("Source chain only", "仅原链")) +
    '</small><div class="row"><button class="iconbtn" data-watch="' +
    esc(c.slug) +
    '" title="' +
    t("Watch coin", "收藏代币") +
    '">' +
    ic("star") +
    '</button><a class="iconbtn" href="' +
    (c.ca ? "/app/swap?coin=" + encodeURIComponent(c.slug) : href(c)) +
    '" title="' +
    t("Open coin", "打开代币") +
    '">' +
    ic("plus") +
    "</a></div></div></article>"
  );
}
export function saved() {
  try {
    return JSON.parse(localStorage.getItem("ring.watch") || "[]");
  } catch {
    return [];
  }
}
document.addEventListener(
  "error",
  (e) => {
    if (e.target instanceof HTMLImageElement && e.target.closest(".avatar"))
      e.target.remove();
  },
  true,
);
export function on(sel, fn) {
  const el = $(sel);
  if (el) el.onclick = fn;
}
export const dateText = (s) => (s ? new Date(s).toLocaleString() : "—");
