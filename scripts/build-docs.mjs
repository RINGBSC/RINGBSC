import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { Marked } from "marked";

const root = new URL("../", import.meta.url);
const check = process.argv.includes("--check");
const topics = {
  guide: { file: "user-guide", sections: ["create-token", "tax-share", "track-payments", "market-tools", "local-preview"] },
  xmoney: { file: "settlement", sections: ["bind-recipient", "tax-collection", "peer-payment", "payment-proof", "recovery"] },
};
const sources = new Set([
  "api.md", "operations.md", "https://money.x.com/en/i/faq",
  "https://docs.flap.sh/en/flap/developers/basic-and-mechanism/flap-tax-token/tax-liquidation-mechanism",
]);

async function output(file, content) {
  const target = new URL(file, root);
  if (check) {
    if (!(await readFile(target)).equals(Buffer.from(content))) throw Error("Rebuild the documentation: " + file);
    return;
  }
  await mkdir(dirname(fileURLToPath(target)), { recursive: true });
  await writeFile(target, content);
}

function html(value) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function siteArticle(markdown, topic, language, figures) {
  const config = topics[topic];
  let section = 0;
  const md = new Marked({ gfm: true, renderer: {
    heading({ depth, tokens }) {
      const title = this.parser.parseInline(tokens);
      if (depth === 1) return "<h1>" + title + "</h1>\n";
      const id = config.sections[section++];
      if (!id || depth !== 2) throw Error("Unmapped documentation section: " + title);
      return `<h2 id="${id}">${title}</h2>\n`;
    },
    link({ href, tokens }) {
      const linked = Object.entries(topics).find(([, item]) =>
        href === item.file + ".md" || href === item.file + ".en.md");
      const url = linked ? "/app/docs?topic=" + linked[0]
        : ["https://ringbsc.fun/app/launch","https://ringbsc.fun/app/collector"].includes(href) ? new URL(href).pathname : null;
      if (!url) throw Error("Map this documentation link to a site destination: " + href);
      return `<a href="${url}">${this.parser.parseInline(tokens)}</a>`;
    },
    image({ href, text }) {
      const size = figures.get(href);
      if (!size || !href.endsWith("." + language + ".svg")) throw Error("Invalid localized figure: " + href);
      return `<img src="/handbook/${href}" width="${size[0]}" height="${size[1]}" loading="lazy" decoding="async" alt="${html(text)}">`;
    },
    html() { throw Error("The site guides use Markdown content only"); },
  }});
  const blocks = md.lexer(markdown);
  // Repository editions link to translations here. The site uses the shared language control.
  const alternate = config.file + (language === "zh" ? ".en.md" : ".md");
  const switcher = blocks.findIndex((b) => b.type === "paragraph" && b.tokens.every((t) =>
    t.type === "link" || (t.type === "text" && /^[\s·]*$/.test(t.text))) && b.tokens.some((t) => t.href === alternate));
  if (switcher >= 0) blocks.splice(switcher, 1);
  md.walkTokens(blocks, (block) => {
    if (!block.tokens?.some((t) => t.type === "link")) return;
    const kept = [];
    for (const token of block.tokens) {
      if (token.type === "link" && (sources.has(token.href) || /^\.\.\/.+\.m?js$/.test(token.href))) {
        const previous = kept.at(-1);
        if (previous?.type === "text") previous.text = previous.text.replace(/\s*·\s*$/, "");
      } else {
        kept.push(token);
      }
    }
    block.tokens = kept;
  });
  const article = md.parser(blocks);
  if (section !== config.sections.length) throw Error("Section anchors out of sync: " + topic + "/" + language);
  return article;
}

function readmeArticle(markdown) {
  let inCode = false;
  return markdown.trimEnd().split("\n").map((line) => {
    if (line.startsWith("```")) { inCode = !inCode; return line; }
    if (inCode) return line;
    return line.replace(/^#{1,5} /, (heading) => "#" + heading)
      .replace(/(!?\[[^\]]*\]\()([^)\s]+)(\))/g, (match, before, href, after) =>
        /^(?:https?:|#)/.test(href) ? match : before + posix.join("docs", href) + after);
  }).join("\n");
}

for (const language of ["zh", "en"]) {
  const figures = new Map();
  for (const name of ["funds", "payment-proof"]) {
    const relative = `diagrams/${name}.${language}.svg`;
    const svg = await readFile(new URL("docs/" + relative, root), "utf8");
    const box = svg.match(/viewBox="0 0 (\d+) (\d+)"/);
    if (!box) throw Error("Missing figure dimensions: " + relative);
    figures.set(relative, box.slice(1, 3));
    await output("public/handbook/" + relative, svg);
  }
  for (const [topic, config] of Object.entries(topics)) {
    const suffix = language === "en" ? ".en.md" : ".md";
    const markdown = await readFile(new URL("docs/" + config.file + suffix, root), "utf8");
    await output(`public/handbook/${topic}.${language}.html`, siteArticle(markdown, topic, language, figures));
    if (language === "zh" && topic === "xmoney") {
      const readme = await readFile(new URL("README.md", root), "utf8");
      const marker = /<!-- payout-guide:start -->[\s\S]*?<!-- payout-guide:end -->/g;
      if (Array.from(readme.matchAll(marker)).length !== 1) throw Error("Expected one README payout chapter");
      await output("README.md", readme.replace(marker, () =>
        "<!-- payout-guide:start -->\n\n" + readmeArticle(markdown) + "\n\n<!-- payout-guide:end -->"));
    }
  }
}
console.log(check ? "Site guides, figures and README match their sources." : "Built site guides, figures and the README payout chapter.");
