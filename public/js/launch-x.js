import { S, t, esc, kv } from "./ui.js";
import { basis } from "./flap.js";

// The preview canvas is also the artwork sent to Flap.
function drawIcon(canvas, ticker) {
  const ctx = canvas.getContext("2d");
  const size = canvas.width,
    center = size / 2;
  let hue = 37;
  for (const letter of ticker) hue = (hue * 31 + letter.charCodeAt(0)) % 360;
  ctx.fillStyle = "hsl(" + hue + " 38% 88%)";
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = "hsl(" + hue + " 32% 58%)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(center, center, size * 0.47, size * 0.36, -0.58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "hsl(" + hue + " 35% 19%)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = "bold 145px sans-serif";
  ctx.fillText(ticker.slice(0, 2) || "R", center, center + 6);
}

export function renderXLaunch({ root, draft, progress, save, submit }) {
  const option = (id, label, extra = "") =>
    '<div class="field"><label for="' +
    id +
    '">' +
    label +
    '</label><input id="' +
    id +
    '" data-x-option="' +
    id +
    '" value="' +
    esc(draft[id] || "") +
    '" ' +
    extra +
    "></div>";
  root.innerHTML = `<div class="stack x-launch">
    <header class="between"><h1>${t("Create a token", "创建代币")}</h1>
    <a class="outline" href="/app/launch?mode=custom">${t("Custom launch", "自定义发行")}</a></header>
    <div class="launchgrid"><form class="panel stack" id="xLaunchForm" novalidate>
      <div class="field"><label for="xHandle">${t("Tax recipient’s X username", "收取交易税的 X 用户名")}</label>
      <input id="xHandle" name="handle" autocomplete="off" spellcheck="false" autocapitalize="none" maxlength="16" placeholder="@username" required value="${esc(draft.xHandle)}"></div>
      <p class="note">${t("Ring looks up the account ID and prepares this token’s collection address. Your wallet signs the launch on Flap.", "Ring 自动查找 X 账号 ID，并为这枚代币生成收款地址。发行交易由你自己的钱包在 Flap 签名。")}</p>
      <details class="details"><summary>${t("Edit token name and tax settings", "修改代币名称和税收分成")}</summary>
        <div class="stack x-options"><div class="two">
          ${option("customName", t("Token name", "代币名称"), 'maxlength="64"')}
          ${option("customTicker", t("Ticker", "代币代码"), 'maxlength="16"')}
        </div><div class="three">
          ${option("buy", t("Buy tax %", "买税 %"), 'inputmode="decimal"')}
          ${option("sell", t("Sell tax %", "卖税 %"), 'inputmode="decimal"')}
          ${option("marketing", t("X share of tax %", "X 用户分成 %"), 'inputmode="decimal"')}
        </div>
        <small class="note">${t("The rest of the distributable tax goes to eligible holders.", "可分配税款的剩余部分分给符合条件的持有人。")}</small></div>
      </details>
      <p id="launchMsg" class="msg" role="status" ${progress ? "" : "hidden"}>${esc(progress)}</p>
      <div><button type="submit" class="primary" id="advance">${S.account ? t("Publish details & review", "发布资料并复核发行") : t("Connect wallet", "连接钱包")}</button></div>
      <small class="note">${t("Starting the review publishes the token artwork and metadata to Flap IPFS. You confirm the on-chain transaction in your wallet.", "开始复核时会把头像和代币资料发布至 Flap IPFS。链上交易由你在钱包内确认。")}</small>
      <div id="recovery"></div>
    </form>
    <aside class="preview" aria-label="${t("Token preview", "代币预览")}">
      <div class="coin-id"><canvas id="xTokenIcon" width="400" height="400" aria-hidden="true"></canvas>
      <div><h2 id="xTokenName"></h2><span class="dim" id="xTokenTicker"></span></div></div>
      <div id="xTokenTerms" class="panel"></div>
    </aside></div></div>`;
  const field = (id) => root.querySelector("#" + id);
  function update() {
    const handle = draft.xHandle.trim().replace(/^@/, "").toLowerCase();
    draft.name = draft.customName?.trim() || handle;
    draft.symbol = draft.customTicker?.trim() || handle.toUpperCase();
    try {
      draft.holders = String(Math.max(0, 10000 - basis(draft.marketing)) / 100);
    } catch {
      draft.holders = "";
    }
    field("customName").placeholder = handle;
    field("customTicker").placeholder = handle.toUpperCase();
    field("xTokenName").textContent = draft.name || t("Your token", "你的代币");
    field("xTokenTicker").textContent = draft.symbol
      ? "$" + draft.symbol
      : t("BNB Chain · Flap", "币安链 · Flap");
    drawIcon(field("xTokenIcon"), draft.symbol);
    field("xTokenTerms").innerHTML =
      kv(t("X recipient", "X 收款人"), handle ? "@" + esc(handle) : "—") +
      kv(
        t("Buy / sell tax", "买税 / 卖税"),
        esc(draft.buy) + "% / " + esc(draft.sell) + "%",
      ) +
      kv(
        t("Share of distributable tax", "占可分配税款"),
        esc(draft.marketing) + "%",
      ) +
      kv(t("Tax duration", "税期"), t("365 days", "365 天")) +
      kv(t("First buy", "首购"), "0 BNB");
  }
  update();
  const form = field("xLaunchForm");
  form.oninput = (event) => {
    const key =
      event.target.dataset.xOption ||
      (event.target.id === "xHandle" ? "xHandle" : null);
    if (!key) return;
    draft[key] = event.target.value;
    field("launchMsg").hidden = true;
    update();
    save();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    submit();
  };
}
