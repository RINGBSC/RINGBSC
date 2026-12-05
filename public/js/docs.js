import { S, t, esc, external } from "./ui.js";

export async function renderDocs(container, overview) {
  const topics = [
    ["guide", t("User guide", "使用教程")],
    ["xmoney", t("X Money payouts", "X Money 付款流程")],
    ["overview", t("Platform reference", "平台参考")],
  ];
  const requested = new URLSearchParams(location.search).get("topic");
  const legacyAnchor = overview.some(([id]) => "#" + id === location.hash);
  const topic = topics.some(([key]) => key === requested) ? requested : legacyAnchor ? "overview" : "guide";
  const language = S.lang === "zh" ? "zh" : "en";
  const contents = t("On this page", "本页目录");
  container.innerHTML = `<div class="doc-frame">
    <header class="doc-header"><span class="doc-name">${t("Ring documentation", "Ring 文档")}</span>
      <nav class="doc-topics" aria-label="${t("Documentation topics", "文档主题")}">${topics.map(([key, title]) =>
        `<a href="/app/docs${key === "guide" ? "" : "?topic=" + key}"${key === topic ? ' aria-current="page"' : ""}>${title}</a>`).join("")}</nav>
    </header>
    <div class="docsgrid"><article class="article" aria-busy="true"></article>
      <nav class="docnav" aria-label="${contents}" hidden><h2>${contents}</h2><div></div></nav>
    </div></div>`;
  const article = container.querySelector(".article");
  if (topic === "overview") {
    article.innerHTML = "<h1>" + t("The BSC launchpad", "币安链发射台") + "</h1>" +
      overview.map(([id, title, body]) => `<section><h2 id="${id}">${title}</h2><p>${body}</p></section>`).join("") +
      external("https://docs.flap.sh/en/flap/v2/developers/bonding-curve/launch-tokens", t("Flap launch specification", "Flap 发行规范"));
  } else {
    article.textContent = t("Loading the guide…", "正在读取教程…");
    const response = await fetch(`/handbook/${topic}.${language}.html`);
    if (!response.ok) throw Error(t("This guide could not be loaded.", "教程暂时无法载入。"));
    article.innerHTML = await response.text();
  }
  article.removeAttribute("aria-busy");
  const navigation = container.querySelector(".docnav");
  const headings = [...article.querySelectorAll("h2[id]")];
  navigation.querySelector("div").innerHTML = headings.map(h =>
    `<a href="#${esc(h.id)}">${esc(h.textContent)}</a>`).join("");
  navigation.hidden = false;
  const links = navigation.querySelectorAll("a");
  function selectAnchor() {
    for (const link of links) {
      if (link.hash === location.hash) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }
  selectAnchor();
  window.addEventListener("hashchange", selectAnchor);
  headings.find(h => "#" + h.id === location.hash)?.scrollIntoView();
}
