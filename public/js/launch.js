import {
  S,
  t,
  $,
  esc,
  ic,
  net,
  short,
  n,
  kv,
  external,
  scans,
  api,
  modal,
  notify,
  valid,
} from "./ui.js";
import { connect, ensure, sendSteps, txLink, journal } from "./wallet.js";
import {
  buildLaunch,
  PORTAL,
  erc,
  NATIVE,
  basis,
  cidOK,
  predicted,
} from "./flap.js";
import { formatUnits, parseUnits, getAddress } from "./ethers.js";
import { renderXLaunch } from "./launch-x.js";
const pendingKey = "ring.flap.pending";
const quickDraftKey = "ring.flap.x-draft.v1",
  customDraftKey = "ring.flap.draft.v1";
const fresh = () => ({
  name: "",
  symbol: "",
  kind: "standard",
  quote: "",
  quoteSymbol: "BNB",
  decimals: 18,
  first: "0",
  buy: "3",
  sell: "3",
  days: "365",
  marketing: "0",
  beneficiaryMode: "wallet",
  xHandle: "",
  burn: "0",
  holders: "100",
  lp: "0",
  minimum: "10000",
  beneficiary: "",
  description: "",
  website: "",
  twitter: "",
  telegram: "",
  image: "",
  cid: "",
  step: 0,
});
function read(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function field(id, label, value, placeholder = "", extra = "") {
  return (
    '<div class="field"><label for="' +
    id +
    '">' +
    label +
    '</label><input id="' +
    id +
    '" ' +
    extra +
    ' value="' +
    esc(value) +
    '" placeholder="' +
    esc(placeholder) +
    '"></div>'
  );
}
export async function launch() {
  const params = new URLSearchParams(location.search);
  const quick = !params.has("pair") && params.get("mode") !== "custom";
  const draftKey = quick ? quickDraftKey : customDraftKey;
  let xConfig = { enabled: false, thresholdUSDC: 10 };
  const loadConfig = api("xmoney/config").catch(() => xConfig);
  let stockRows = [];
  api("stocks")
    .then((d) => {
      stockRows = d.tokens.filter((x) => x.category !== "crypto");
    })
    .catch(() => {});
  let f = {
      ...fresh(),
      ...(quick
        ? {
            kind: "tax",
            beneficiaryMode: "xmoney",
            marketing: "100",
            holders: "0",
          }
        : {}),
      ...read(draftKey, {}),
    },
    stage = quick ? 3 : Math.min(3, Math.max(0, Number(f.step) || 0)),
    locked = false,
    worker = null,
    saltResult = null,
    latestKind = "",
    progress = "";
  const root = $("#page");
  function save() {
    f.step = stage;
    try {
      localStorage.setItem(draftKey, JSON.stringify(f));
    } catch {
      notify(
        t(
          "Browser storage is full. This draft is only in this tab.",
          "浏览器空间已满，草稿仅保存在当前标签页。",
        ),
      );
    }
  }
  const xMode = () => f.kind === "tax" && f.beneficiaryMode === "xmoney";
  const nativeQuote = () => !f.quote || f.quote.toLowerCase() === NATIVE;
  const supportedQuote = () =>
    nativeQuote() ||
    (xConfig.assets || []).includes(String(f.quote).toLowerCase());
  const xName = () => f.xHandle.trim().replace(/^@/, "").toLowerCase();
  function checkX() {
    if (!xConfig.enabled || !supportedQuote())
      throw Error(
        t(
          "X Money requires a supported quote asset and an available settlement service.",
          "X Money 结算需要受支持的报价资产及可用的服务。",
        ),
      );
    if (!/^[a-z0-9_]{1,15}$/.test(xName()))
      throw Error(
        t(
          "Enter a valid X username (1–15 letters, digits or underscores).",
          "请输入有效的 X 用户名（1–15 位字母、数字或下划线）。",
        ),
      );
    if (basis(f.marketing) < 1)
      throw Error(
        t("Set a positive X Money share.", "请填写大于零的 X Money 分成比例。"),
      );
  }
  function fillRemainder() {
    if (!xMode()) return;
    try {
      const bps =
        10000 -
        [f.marketing, f.burn, f.lp].map(basis).reduce((a, b) => a + b, 0);
      if (bps < 0) return;
      f.holders = String(bps / 100);
      if ($("#holders")) $("#holders").value = f.holders;
    } catch {}
  }
  function mine() {
    if (f.cachedSalt?.kind === f.kind) return Promise.resolve(f.cachedSalt);
    if (f.kind === latestKind && saltResult) return saltResult;
    worker?.terminate();
    latestKind = f.kind;
    worker = new Worker("/js/salt-worker.js", { type: "module" });
    saltResult = new Promise((resolve, reject) => {
      worker.onmessage = (e) => {
        f.cachedSalt = { ...e.data, kind: f.kind };
        save();
        resolve(e.data);
        worker.terminate();
      };
      worker.onerror = (e) => {
        saltResult = null;
        reject(Error(e.message || "Could not compute launch address"));
      };
      worker.postMessage(f.kind);
    });
    return saltResult;
  }
  function persistForm() {
    for (const b of root.querySelectorAll("[data-field]")) {
      f[b.id] = b.value.trim();
    }
    save();
  }
  function preview() {
    const nm = esc(f.name || t("Your coin", "你的代币")),
      sy = esc(f.symbol || "TICKER"),
      im = f.image ? '<img src="' + esc(f.image) + '" alt="">' : "";
    const fee =
      f.kind === "tax" ? esc(f.buy) + " / " + esc(f.sell) + "%" : "0%";
    $("#preview").innerHTML =
      '<div class="eyebrow">' +
      t("On explore", "市场卡片预览") +
      '</div><article class="coincard"><div class="coinsum"><div class="coin-id"><span class="avatar">' +
      (im || sy.slice(0, 2)) +
      "</span><div><h3>" +
      nm +
      "</h3><small>$" +
      sy +
      '</small></div></div><small class="tag">Flap</small></div><div class="cardfoot"><small>' +
      net("bsc") +
      " BNB Chain</small><small>" +
      t("Launch preview", "发行预览") +
      '</small></div></article><div class="eyebrow">' +
      t("On its page", "详情页预览") +
      '</div><section class="panel"><div class="coin-id"><span class="avatar big">' +
      (im || sy.slice(0, 2)) +
      "</span><div><h2>" +
      nm +
      "</h2><p>$" +
      sy +
      ' · Flap</p></div></div><div class="gap"></div><div class="three">' +
      [
        [t("Pair", "交易对"), f.quoteSymbol],
        [t("Supply", "总供应量"), "1B"],
        [t("Buy / sell tax", "买卖税"), fee],
      ]
        .map(
          ([k, v]) =>
            '<div class="soft"><small>' +
            k +
            "</small><br><b>" +
            esc(v) +
            "</b></div>",
        )
        .join("") +
      '</div><div class="linebar" style="background:#b38939"></div><p class="note">' +
      t(
        "Flap bonding curve · DEX migration at 80% sold",
        "Flap 内盘曲线 · 售出 80% 后迁移至 DEX",
      ) +
      '</p><div class="gap"></div><p class="muted wrap">' +
      esc(f.description || t("No description yet.", "暂无描述。")) +
      "</p></section>";
  }
  function render() {
    if (quick) {
      renderXLaunch({ root, draft: f, progress, save, submit: next });
      recovery();
      return;
    }
    const labels = [
      t("Coin & chain", "代币与链"),
      t("Fees", "费用"),
      t("First buy", "首购"),
      t("Launch", "发行"),
    ];
    root.innerHTML =
      '<div class="launchhead"><div class="row"><h2>' +
      t("Create a coin", "创建代币") +
      '</h2><a class="outline" href="/app/launch">' +
      t("Launch with an X username", "用 X 用户名发行") +
      '</a><button class="outline" id="drafts">' +
      t("Draft", "草稿") +
      '</button></div><div class="steps">' +
      labels
        .map(
          (v, i) =>
            '<button class="step ' +
            (stage === i ? "sel" : "") +
            '" data-step="' +
            i +
            '" ' +
            (i > stage ? "disabled" : "") +
            "><i>" +
            (i === 3 ? "✓" : i + 1) +
            "</i>" +
            v +
            "</button>",
        )
        .join("") +
      '</div><span class="tag">Flap · BSC</span></div><div class="launchgrid"><div class="launchform"><small class="gold">' +
      (stage + 1) +
      " " +
      t("of", "/") +
      " 4</small><h1>" +
      [
        t("Name your coin", "命名你的代币"),
        t("Set the fee rules", "设置费用规则"),
        t("Choose your first buy", "设置首购"),
        t("Review your launch", "核对发行信息"),
      ][stage] +
      '</h1><div id="fields" class="stack"></div><p class="msg" id="launchMsg" role="status" ' +
      (!progress ? "hidden" : "") +
      ">" +
      esc(progress) +
      '</p><div class="actions" style="justify-content:space-between;margin-top:20px">' +
      (stage > 0
        ? '<button class="outline" id="back">' + t("Back", "返回") + "</button>"
        : "<span></span>") +
      '<button class="primary" id="advance">' +
      (stage < 3
        ? t("Next", "下一步") + " · " + labels[stage + 1]
        : S.account
          ? t("Simulate & review", "模拟并核对")
          : t("Connect a wallet", "连接钱包")) +
      '</button></div></div><aside class="preview" id="preview"></aside></div>';
    const el = $("#fields");
    const qlabel = t("Quote asset", "报价资产");
    const F = (id, label, ph = "", ex = "") =>
      field(id, label, f[id], ph, "data-field " + ex);
    if (stage === 0) {
      el.innerHTML =
        '<div class="row" style="align-items:end;gap:16px"><label class="image-upload" for="file" tabindex="0">' +
        (f.image
          ? '<img src="' + esc(f.image) + '" alt="">'
          : ic("image") + "<small>" + t("Image", "图片") + "</small>") +
        '</label><input type="file" id="file" accept="image/png,image/jpeg,image/webp" hidden><div class="stack" style="flex:1">' +
        F("name", t("Name", "名称"), "My coin", 'maxlength="64"') +
        F("symbol", t("Ticker", "代币代码"), "TICKER", 'maxlength="16"') +
        '</div></div><div class="field"><label>' +
        t("Lives on", "发行网络") +
        '</label><div class="panel between"><b>' +
        net("bsc") +
        ' BNB Chain</b><span class="tag">Flap Portal</span></div></div><div class="field"><label for="pair">' +
        qlabel +
        '</label><select id="pair"><option value="native">BNB</option><option value="custom" ' +
        (f.quote ? "selected" : "") +
        ">" +
        t("BEP-20 / tokenized stock", "BEP-20 / 代币化股票") +
        '</option></select></div><div id="quoteAddr" ' +
        (!f.quote ? "hidden" : "") +
        ">" +
        F("quote", t("BSC quote contract", "BSC 报价代币合约"), "0x…") +
        '<button id="stocks" class="link">' +
        t("Browse tokenized stocks", "浏览代币化股票") +
        '</button><br><small class="note">' +
        t(
          "The quote asset must be supported by Flap for the selected token type.",
          "所选类型须支持该报价资产，发行前由 Flap 模拟核对。",
        ) +
        '</small></div><details class="details" ' +
        (f.description || f.cid ? "open" : "") +
        "><summary>" +
        t("Details, links & IPFS metadata", "简介、社交链接与 IPFS 元数据") +
        '</summary><div class="gap"></div><div class="stack">' +
        F("description", t("Description", "简介"), "", 'maxlength="1500"') +
        F("website", t("Website", "网站"), "https://") +
        F("twitter", "X", "https://x.com/") +
        F("telegram", "Telegram", "https://t.me/") +
        F(
          "cid",
          t("Existing Flap-pinned metadata CID", "已由 Flap 固定的元数据 CID"),
          "baf…",
        ) +
        "</div></details>";
      $("#stocks").onclick = async () => {
        try {
          if (!stockRows.length)
            stockRows = (await api("stocks")).tokens.filter(
              (x) => x.category !== "crypto",
            );
          const d = modal(
            t("BSC stock pairs", "BSC 股票交易对"),
            '<p class="note">' +
              t(
                "Supported quote assets from Flap’s BSC catalog.",
                "来自 Flap 官方 BSC 报价资产目录。",
              ) +
              "</p>" +
              stockRows
                .map(
                  (x, i) =>
                    '<button class="result" data-stock="' +
                    i +
                    '"><b>' +
                    esc(x.symbol) +
                    "</b> " +
                    esc(x.name || x.category) +
                    '<small class="push">' +
                    short(x.address) +
                    "</small></button>",
                )
                .join(""),
          );
          d.querySelectorAll("[data-stock]").forEach(
            (b) =>
              (b.onclick = () => {
                const x = stockRows[+b.dataset.stock];
                f.quote = x.address;
                f.quoteSymbol = x.symbol;
                f.decimals = x.decimals;
                $("#quote").value = x.address;
                save();
                preview();
                d.close();
              }),
          );
        } catch (e) {
          message(e.message);
        }
      };
      $("#pair").onchange = (e) => {
        $("#quoteAddr").hidden = e.target.value === "native";
        if ($("#quoteAddr").hidden) {
          f.quote = "";
          $("#quote").value = "";
          f.quoteSymbol = "BNB";
          f.decimals = 18;
          preview();
          save();
        }
      };
      $("#file").onchange = async (e) => {
        try {
          const file = e.target.files[0];
          if (!file) return;
          if (
            !["image/png", "image/webp", "image/jpeg"].includes(file.type) ||
            file.size > 8 * 1024 * 1024
          )
            throw Error(
              t(
                "Choose a PNG, JPG or WebP up to 8 MiB.",
                "请选择不超过 8 MiB 的 PNG、JPG 或 WebP。",
              ),
            );
          const img = await createImageBitmap(file);
          const canvas = document.createElement("canvas");
          const ratio = Math.min(1, 640 / Math.max(img.width, img.height));
          canvas.width = Math.max(1, Math.round(img.width * ratio));
          canvas.height = Math.max(1, Math.round(img.height * ratio));
          canvas
            .getContext("2d")
            .drawImage(img, 0, 0, canvas.width, canvas.height);
          img.close();
          persistForm();
          f.image = canvas.toDataURL("image/webp", 0.86);
          f.cid = "";
          save();
          render();
        } catch (e) {
          message(e.message);
        }
      };
    }
    if (stage === 1) {
      el.innerHTML =
        '<div class="row">' +
        [
          ["standard", t("Standard token", "标准代币")],
          ["tax", t("Tax token", "税费代币")],
        ]
          .map(
            ([k, v]) =>
              '<button class="option ' +
              (f.kind === k ? "sel" : "") +
              '" data-kind="' +
              k +
              '"><b>' +
              v +
              "</b><br><small>Flap " +
              (k === "tax" ? "V6 · 7777" : "V7 · 8888") +
              "</small></button>",
          )
          .join("") +
        "</div>" +
        (f.kind === "standard"
          ? '<div class="soft">' +
            t(
              "Zero buy and sell tax. After migration, the pool’s LP fee is distributed to eligible holders in the quote asset.",
              "买卖税为零。迁移后，池内 LP 费用以报价资产分配给符合条件的持有人。",
            ) +
            "</div>"
          : '<div class="three">' +
            F("buy", t("Buy tax %", "买税 %")) +
            F("sell", t("Sell tax %", "卖税 %")) +
            F("days", t("Tax days", "税期天数")) +
            "</div><h3>" +
            t("Tax distribution", "税收分配") +
            '</h3><div class="three">' +
            F(
              "holders",
              t("Holders %", "持有人 %"),
              "",
              xMode() ? "readonly" : "",
            ) +
            F(
              "marketing",
              xMode()
                ? t("X Money share %", "X 用户分成 %")
                : t("Beneficiary %", "受益人 %"),
            ) +
            F("burn", t("Burn %", "销毁 %")) +
            F("lp", t("Liquidity %", "流动性 %")) +
            "</div>" +
            '<div class="field"><label for="beneficiaryMode">' +
            t("Send the beneficiary share to", "分成收款方式") +
            '</label><select id="beneficiaryMode">' +
            '<option value="wallet">' +
            t("BSC wallet", "BSC 钱包") +
            '</option><option value="xmoney" ' +
            (xMode() ? "selected " : "") +
            (!xConfig.enabled || !supportedQuote() ? "disabled" : "") +
            ">" +
            t("X Money · USD", "X Money · 美元") +
            "</option></select></div>" +
            (xMode()
              ? F(
                  "xHandle",
                  t("Recipient on X", "收款人的 X 用户名"),
                  "@username",
                  'maxlength="16" autocapitalize="none" spellcheck="false"',
                ) +
                '<p class="note">' +
                t(
                  "The recipient must have X Money enabled. Ring manages this coin’s collection address. After network and conversion costs, batches of at least ",
                  "收款账号须已开通 X Money。Ring 管理本币的归集地址，扣除网络和兑换成本后，每批达到 ",
                ) +
                esc(xConfig.thresholdUSDC) +
                " USDC" +
                t(
                  " are offered on Peer. USD arrives when a buyer pays.",
                  " 后在 Peer 挂单，买家付款后美元到账。",
                ) +
                (nativeQuote()
                  ? ""
                  : t(
                      " After launch, fund this collection wallet with 0.0001 BNB for its first BSC gas fees.",
                      " 发行后需单独确认 0.0001 BNB 作为该地址的首次 BSC Gas 储备。",
                    )) +
                "</p>"
              : F(
                  "beneficiary",
                  t("Beneficiary address", "受益地址"),
                  t("Defaults to your connected wallet", "默认当前连接钱包"),
                ) +
                (!supportedQuote()
                  ? '<small class="dim">' +
                    t(
                      "This asset has no X Money settlement route.",
                      "该资产暂无 X Money 结算路线。",
                    ) +
                    "</small>"
                  : !xConfig.enabled
                    ? '<small class="dim">' +
                      t(
                        "X Money settlement is currently offline.",
                        "X Money 结算服务暂不可用。",
                      ) +
                      "</small>"
                    : ""))) +
        F(
          "minimum",
          t("Minimum tokens for holder rewards", "持有人奖励最低代币余额"),
        );
    }
    if (stage === 2)
      el.innerHTML =
        F(
          "first",
          t("First buy in ", "首购金额 · ") + esc(f.quoteSymbol),
          "0",
        ) +
        '<div class="panel">' +
        kv(
          t("Buyer / recipient", "购买者 / 接收者"),
          S.account ? esc(S.account) : t("Connected wallet", "连接的钱包"),
        ) +
        kv(t("Network", "网络"), "BNB Smart Chain") +
        kv(
          t("Launch method", "发行方法"),
          "Flap Portal · " + (f.kind === "tax" ? "newTokenV6" : "newTokenV7"),
        ) +
        '</div><p class="note">' +
        t(
          "Zero opens the curve without an initial purchase. Network gas is paid in BNB.",
          "填写 0 可不进行首购。网络 Gas 使用 BNB 支付。",
        ) +
        "</p>";
    if (stage === 3)
      el.innerHTML =
        '<div class="panel">' +
        kv(
          t("Name / ticker", "名称 / 代码"),
          esc(f.name) + " · $" + esc(f.symbol),
        ) +
        kv(t("Issuer", "发行协议"), "Flap · BSC 56") +
        kv(t("Quote asset", "报价资产"), esc(f.quote || "BNB")) +
        kv(t("First buy", "首购"), esc(f.first) + " " + esc(f.quoteSymbol)) +
        kv(
          t("Buy / sell tax", "买卖税"),
          f.kind === "standard"
            ? "0% / 0%"
            : esc(f.buy) + "% / " + esc(f.sell) + "%",
        ) +
        (f.kind === "tax"
          ? kv(
              t(
                "Holders / beneficiary / burn / LP",
                "持有人 / 受益人 / 销毁 / LP",
              ),
              [f.holders, f.marketing, f.burn, f.lp].map(esc).join(" / ") + "%",
            ) +
            kv(
              xMode()
                ? t("X Money recipient", "X Money 收款人")
                : t("Beneficiary", "受益地址"),
              esc(xMode() ? "@" + xName() : f.beneficiary || S.account || "—"),
            ) +
            kv(t("Tax duration", "税期"), esc(f.days) + " " + t("days", "天"))
          : "") +
        kv(t("Holder minimum", "持有门槛"), esc(f.minimum)) +
        kv(
          t("Metadata", "元数据"),
          esc(f.cid || t("Ready to upload", "待上传")),
        ) +
        kv(
          t("Portal contract", "Portal 合约"),
          external(scans.bsc + "/address/" + PORTAL, short(PORTAL)),
        ) +
        "</div>" +
        (!f.cid
          ? '<button class="outline" id="uploadMeta">' +
            t(
              "Publish image & metadata to Flap IPFS",
              "发布图片与元数据至 Flap IPFS",
            ) +
            "</button>"
          : "") +
        '<div id="recovery"></div>';
    root.querySelectorAll("[data-field]").forEach(
      (el) =>
        (el.oninput = () => {
          if (
            ["description", "website", "twitter", "telegram"].includes(el.id)
          ) {
            f.cid = "";
            if ($("#cid")) $("#cid").value = "";
          }
          f[el.id] = el.value;
          if (["marketing", "burn", "lp"].includes(el.id)) fillRemainder();
          save();
          preview();
        }),
    );
    if ($("#beneficiaryMode"))
      $("#beneficiaryMode").onchange = (e) => {
        persistForm();
        f.beneficiaryMode = e.target.value;
        fillRemainder();
        save();
        render();
      };
    root.querySelectorAll("[data-kind]").forEach(
      (b) =>
        (b.onclick = () => {
          persistForm();
          f.kind = b.dataset.kind;
          mine();
          save();
          render();
        }),
    );
    root.querySelectorAll("[data-step]").forEach(
      (b) =>
        (b.onclick = () => {
          if (!locked) {
            persistForm();
            stage = +b.dataset.step;
            progress = "";
            render();
          }
        }),
    );
    if ($("#back"))
      $("#back").onclick = () => {
        persistForm();
        stage--;
        progress = "";
        render();
      };
    $("#drafts").onclick = () => {
      const d = modal(
        t("Saved draft", "本地草稿"),
        "<p>" +
          esc(f.name || t("Untitled coin", "未命名代币")) +
          " · " +
          labels[stage] +
          '</p><div class="footlinks"><button class="primary" id="resume">' +
          t("Continue draft", "继续草稿") +
          '</button><button class="outline" id="resetDraft">' +
          t("Start a new draft", "新建草稿") +
          "</button></div>",
      );
      $("#resume").onclick = () => d.close();
      $("#resetDraft").onclick = () => {
        if (!confirm(t("Replace the current draft?", "替换当前草稿？"))) return;
        f = fresh();
        stage = 0;
        progress = "";
        save();
        d.close();
        render();
      };
    };
    $("#advance").onclick = next;
    if ($("#uploadMeta")) $("#uploadMeta").onclick = upload;
    preview();
    if (stage === 3) recovery();
  }
  function message(s) {
    progress = String(s);
    const el = $("#launchMsg");
    el.hidden = !s;
    el.textContent = s;
  }
  async function pinMetadata(image, creator, details) {
    const d = await api("flap-upload", {
      image,
      creator,
      description: details.description,
      website: details.website,
      twitter: details.twitter,
      telegram: details.telegram,
    });
    if (!cidOK(d.cid))
      throw Error(
        t(
          "Flap did not return a valid metadata CID.",
          "Flap 未返回有效的元数据 CID。",
        ),
      );
    return d.cid;
  }
  async function upload() {
    if (locked) return;
    if (!S.account) {
      connect();
      return;
    }
    if (!f.image) {
      message(
        t(
          "Choose an image on the first step, or supply an existing Flap metadata CID.",
          "请在第一步选择图片，或填写已由 Flap 固定的元数据 CID。",
        ),
      );
      return;
    }
    locked = true;
    $("#uploadMeta").disabled = true;
    try {
      f.cid = await pinMetadata(f.image, S.account, f);
      save();
      progress = t(
        "Flap returned the pinned metadata CID.",
        "Flap 已返回固定元数据 CID。",
      );
      render();
    } catch (e) {
      message(e.message);
    } finally {
      locked = false;
      if ($("#uploadMeta")) $("#uploadMeta").disabled = false;
    }
  }
  function pending() {
    const p = read(pendingKey, []);
    for (const row of journal()) {
      if (
        !row.hash ||
        !row.id?.startsWith("0x") ||
        row.title !== "Flap · " + f.symbol ||
        p.some((x) => x.id === row.id) ||
        !["sent", "confirmed"].includes(row.state) ||
        row.to?.toLowerCase() !== PORTAL.toLowerCase()
      )
        continue;
      if (!f.cachedSalt?.expected) continue;
      const owner = row.account;
      try {
        const payee =
          xMode() && f.lastPayout?.owner === owner.toLowerCase()
            ? f.lastPayout.collector
            : null;
        const plan = buildLaunch(
          payee ? { ...f, beneficiary: payee } : f,
          owner,
          f.cachedSalt.salt,
        );
        if (plan.tx.data !== row.data) continue;
        p.push({
          id: row.id,
          account: owner,
          name: f.name,
          symbol: f.symbol,
          hash: row.hash,
        });
      } catch {}
    }
    return p;
  }
  async function verify(item) {
    let last;
    for (let i = 0; i < 5; i++) {
      try {
        const r = await api("launch-receipt", { id: item.id, hash: item.hash });
        for (const key of [quickDraftKey, customDraftKey]) {
          const saved = read(key, null);
          if (
            saved?.cachedSalt?.expected?.toLowerCase() ===
              r.ca?.toLowerCase() &&
            r.ca
          )
            localStorage.removeItem(key);
        }
        localStorage.setItem(
          pendingKey,
          JSON.stringify(pending().filter((p) => p.id !== item.id)),
        );
        return r;
      } catch (e) {
        last = e;
        await new Promise((r) => setTimeout(r, 1300));
      }
    }
    throw last;
  }
  function recovery() {
    const el = $("#recovery");
    if (!el) return;
    const rows = pending().filter(
      (p) => !S.account || p.account.toLowerCase() === S.account.toLowerCase(),
    );
    el.innerHTML = rows
      .map(
        (p, i) =>
          '<div class="msg">' +
          t("Pending launch", "待核实发行") +
          " " +
          txLink("bsc", p.hash) +
          ' <button class="link" data-recover="' +
          i +
          '">' +
          t("Check receipt", "核实回执") +
          "</button></div>",
      )
      .join("");
    el.querySelectorAll("[data-recover]").forEach(
      (b) =>
        (b.onclick = async () => {
          b.disabled = true;
          try {
            const r = await verify(rows[+b.dataset.recover]);
            location.assign("/app/t/" + r.slug);
          } catch (e) {
            message(e.message);
            b.disabled = false;
          }
        }),
    );
  }
  async function next() {
    if (locked) return;
    persistForm();
    locked = true;
    root.inert = true;
    const btn = $("#advance");
    btn.disabled = true;
    try {
      if (stage === 0) {
        if (!f.name || !f.symbol || f.name.length > 64 || f.symbol.length > 16)
          throw Error(t("Enter a name and ticker.", "请填写名称与代币代码。"));
        if ($("#pair").value === "custom" && !valid(f.quote))
          throw Error(
            t("Enter a valid BEP-20 contract.", "请填写有效 BEP-20 合约。"),
          );
        if (f.cid && !cidOK(f.cid)) throw Error("Invalid IPFS CID");
        const asset = await api("quote-asset?address=" + (f.quote || NATIVE));
        f.quoteSymbol = asset.quote;
        f.decimals = asset.quoteDecimals;
      }
      if (stage === 1) {
        if (parseUnits(f.minimum, 18) < parseUnits("10000", 18))
          throw Error("Minimum holding is 10,000 tokens");
        if (f.kind === "tax") {
          const rates = [basis(f.buy), basis(f.sell)];
          if (
            rates.some((v) => v < 100 || v > 1000) ||
            [f.marketing, f.burn, f.holders, f.lp]
              .map(basis)
              .reduce((a, b) => a + b, 0) !== 10000
          )
            throw Error(
              t(
                "Use 1–10% taxes and allocate exactly 100% of the tax.",
                "买卖税各为 1–10%，分配比例合计须为 100%。",
              ),
            );
          if (xMode()) checkX();
          if (!xMode() && f.beneficiary && !valid(f.beneficiary))
            throw Error("Invalid beneficiary address");
        }
      }
      if (stage === 2) {
        if (
          !/^\d+(\.\d+)?$/.test(f.first) ||
          (f.first.split(".")[1] || "").length > f.decimals
        )
          throw Error(t("Check the opening buy amount.", "请检查首购金额。"));
        mine();
      }
      if (stage < 3) {
        stage++;
        progress = "";
        save();
        render();
        return;
      }
      if (!S.account) {
        connect();
        return;
      }
      if (quick) {
        xConfig = await loadConfig;
        if (!xConfig.enabled) xConfig = await api("xmoney/config");
        checkX();
        const rates = [basis(f.buy), basis(f.sell)];
        if (
          rates.some((v) => v < 100 || v > 1000) ||
          basis(f.marketing) > 10000
        )
          throw Error(
            t(
              "Use 1–10% buy and sell tax and a share of up to 100%.",
              "买税和卖税可填 1–10%，X 用户分成最高为 100%。",
            ),
          );
      }
      if (
        pending().some(
          (p) =>
            p.account.toLowerCase() === S.account.toLowerCase() &&
            p.name === f.name &&
            p.symbol === f.symbol,
        )
      )
        throw Error(
          t(
            "Check the pending launch receipt below before creating another.",
            "请先核对下方待确认发行回执。",
          ),
        );
      if (!quick && !f.cid)
        throw Error(
          t(
            "Publish the metadata or enter a Flap-pinned CID first.",
            "请先发布元数据，或填写已由 Flap 固定的 CID。",
          ),
        );
      if (xMode() && xConfig.preview)
        throw Error(
          t(
            "Local preview. Mainnet X Money launches are disabled here.",
            "本地预览模式，此处不会发起 X Money 主网发行。",
          ),
        );
      const owner = S.account;
      const p = await ensure("bsc", owner);
      const tokenKey = quick
        ? JSON.stringify([owner.toLowerCase(), xName(), f.name, f.symbol])
        : "";
      if (quick && f.quickTokenKey !== tokenKey) {
        f.cachedSalt = null;
        saltResult = null;
        f.quickTokenKey = tokenKey;
        save();
      }
      message(
        t(
          "Checking metadata and computing the Flap address…",
          "正在验证元数据并计算 Flap 地址…",
        ),
      );
      const { salt } = await mine();
      let recipient = null;
      if (xMode()) {
        checkX();
        recipient = await api("xmoney/recipient", {
          owner,
          token: predicted("tax", salt),
          quote: f.quote || NATIVE,
          handle: xName(),
          bps: basis(f.marketing),
        });
        if (
          !valid(recipient.collector) ||
          typeof recipient.xid !== "string" ||
          !/^[1-9]\d{0,19}$/.test(recipient.xid) ||
          recipient.handle !== xName() ||
          recipient.bps !== basis(f.marketing) ||
          recipient.quote.toLowerCase() !== (f.quote || NATIVE).toLowerCase()
        )
          throw Error(t("Payout configuration mismatch", "收款设置不匹配"));
        f.lastPayout = {
          owner: owner.toLowerCase(),
          collector: recipient.collector,
        };
      }
      if (quick) {
        if (!cidOK(f.cid) || f.quickMetaKey !== tokenKey) {
          await ensure("bsc", owner, false);
          message(
            t(
              "Publishing this token’s artwork and metadata to Flap IPFS…",
              "正在将这枚代币的头像和资料发布至 Flap IPFS…",
            ),
          );
          f.cid = await pinMetadata(
            $("#xTokenIcon").toDataURL("image/webp", 0.9),
            owner,
            {
              description: "Trading-tax recipient on X: @" + xName() + ".",
            },
          );
          f.quickMetaKey = tokenKey;
        }
      }
      save();
      // The shortcut already has Flap’s upload acknowledgement. A new CID can take time to reach the gateway.
      if (!quick) await api("flap-meta?cid=" + encodeURIComponent(f.cid));
      const plan = buildLaunch(
        recipient ? { ...f, beneficiary: recipient.collector } : f,
        owner,
        salt,
      );
      const steps = [];
      if (plan.quote !== NATIVE && plan.first > 0n) {
        const current = await p.request({
          method: "eth_call",
          params: [
            {
              to: plan.quote,
              data: erc.encodeFunctionData("allowance", [owner, PORTAL]),
            },
            "latest",
          ],
        });
        if (BigInt(current) < plan.first)
          steps.push({
            tx: {
              chainId: 56,
              to: plan.quote,
              data: erc.encodeFunctionData("approve", [PORTAL, plan.first]),
            },
            label: t("Approve first buy", "授权首购金额"),
          });
      }
      const intent = await api(
        "launch-intent",
        recipient ? { ...plan.tx, xMoney: recipient } : plan.tx,
      );
      if (intent.expected.toLowerCase() !== plan.expected.toLowerCase())
        throw Error("Expected token mismatch");
      steps.push({
        tx: plan.tx,
        expected: plan.expected,
        label: t("Launch through Flap", "通过 Flap 发行"),
      });
      const launchStep = steps.length - 1;
      const fundGas = Boolean(recipient && !nativeQuote());
      if (fundGas)
        steps.push({
          tx: {
            chainId: 56,
            to: recipient.collector,
            value: xConfig.gasReserveWei,
            data: "0x",
          },
          label: t(
            "Fund this coin’s BSC settlement gas",
            "给本币归集地址补充 BSC Gas",
          ),
        });
      const summary =
        kv(t("Coin", "代币"), esc(f.name) + " · $" + esc(f.symbol)) +
        kv(t("Expected token", "预计代币地址"), esc(plan.expected)) +
        kv(t("Metadata", "元数据"), esc(f.cid)) +
        kv(t("First buy", "首购"), esc(f.first) + " " + esc(f.quoteSymbol)) +
        kv(
          t("Buy / sell tax", "买卖税"),
          f.kind === "tax"
            ? esc(f.buy) + "% / " + esc(f.sell) + "%"
            : "0% / 0%",
        ) +
        (f.kind === "tax"
          ? (recipient
              ? kv(
                  t("X Money recipient", "X Money 收款人"),
                  esc("@" + recipient.handle + " · ID " + recipient.xid),
                ) +
                kv(
                  t("Share of distributable tax", "占可分配税款"),
                  esc(f.marketing) + "%",
                ) +
                kv(
                  t("Ring collection address", "Ring 归集地址"),
                  esc(recipient.collector),
                ) +
                (fundGas
                  ? kv(
                      t(
                        "Separate gas deposit after launch",
                        "发行后独立确认的 Gas 储备",
                      ),
                      "0.0001 BNB",
                    )
                  : "")
              : kv(t("Beneficiary", "受益人"), esc(f.beneficiary || owner))) +
            kv(
              t(
                "Beneficiary / burn / holders / LP",
                "受益人 / 销毁 / 持有人 / LP",
              ),
              [f.marketing, f.burn, f.holders, f.lp].map(esc).join(" / ") + "%",
            ) +
            kv(t("Tax days", "税期天数"), esc(f.days))
          : "") +
        kv(t("Holder minimum", "持有门槛"), esc(f.minimum));
      message(
        t("Simulating with your BSC account…", "正在以当前 BSC 账户模拟…"),
      );
      let item = {
        id: intent.id,
        account: owner,
        name: f.name,
        symbol: f.symbol,
      };
      const hash = await sendSteps({
        chain: "bsc",
        account: owner,
        steps,
        title: "Flap · " + f.symbol,
        summary,
        id: intent.id,
        expires: Date.now() + 240000,
        onBroadcast: (hash, i) => {
          if (i === launchStep) {
            item = { ...item, hash };
            if (recipient)
              api("xmoney/broadcast", { id: intent.id, hash }).catch(() => {});
            localStorage.setItem(
              pendingKey,
              JSON.stringify([
                ...pending().filter((x) => x.id !== item.id),
                item,
              ]),
            );
            recovery();
          }
        },
      });
      const c = await verify({ ...item, hash: item.hash || hash });
      location.assign("/app/t/" + c.slug);
    } catch (e) {
      message(e.shortMessage || e.message);
    } finally {
      locked = false;
      root.inert = false;
      btn.disabled = false;
    }
  }
  const pair = params.get("pair");
  if (pair && valid(pair)) {
    try {
      const a = await api("quote-asset?address=" + pair);
      f.quote = pair.toLowerCase() === NATIVE ? "" : pair;
      f.quoteSymbol = a.quote;
      f.decimals = a.quoteDecimals;
      stage = 0;
      save();
    } catch (e) {
      progress = e.message;
    }
  }
  render();
  loadConfig.then((config) => {
    xConfig = config;
    if (stage === 1 && !locked && $("#beneficiaryMode")) {
      persistForm();
      render();
    }
  });
  document.addEventListener("ring:wallet", () => {
    if (!locked) {
      persistForm();
      render();
    }
  });
}
