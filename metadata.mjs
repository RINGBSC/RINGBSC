import { cidOK } from "./public/js/flap.js";
export async function uploadMetadata(b, requireValue) {
  requireValue(
    /^0x[\da-f]{40}$/i.test(b.creator || ""),
    "A creator wallet is required",
  );
  const imageHeader =
    typeof b.image === "string" &&
    /^data:image\/(webp|png);base64,/.exec(b.image);
  requireValue(imageHeader, "Choose a WebP or PNG image");
  const format = imageHeader[1];
  const bytes = Buffer.from(b.image.slice(imageHeader[0].length), "base64");
  const matches =
    format === "webp"
      ? bytes.toString("ascii", 0, 4) === "RIFF" &&
        bytes.toString("ascii", 8, 12) === "WEBP"
      : bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
        bytes.toString("ascii", 12, 16) === "IHDR";
  requireValue(
    bytes.length > 16 && bytes.length <= 1_200_000 && matches,
    "Invalid token image",
  );
  const meta = {
    creator: b.creator,
    description: String(b.description || "").slice(0, 1500),
  };
  for (const key of ["website", "twitter", "telegram"]) {
    if (!b[key]) {
      meta[key] = null;
      continue;
    }
    const u = new URL(b[key]);
    requireValue(
      ["http:", "https:"].includes(u.protocol) && u.href.length <= 1200,
      "Invalid social link",
    );
    meta[key] = u.href;
  }
  const form = new FormData();
  form.append(
    "operations",
    JSON.stringify({
      query:
        "mutation Create($file: Upload!, $meta: MetadataInput!) { create(file: $file, meta: $meta) }",
      variables: { file: null, meta },
    }),
  );
  form.append("map", JSON.stringify({ 0: ["variables.file"] }));
  form.append(
    "0",
    new Blob([bytes], { type: "image/" + format }),
    "coin." + format,
  );
  const r = await fetch("https://funcs.flap.sh/api/upload", {
    method: "POST",
    body: form,
    signal: AbortSignal.timeout(40000),
  });
  const d = await r.json();
  if (!r.ok || !cidOK(d.data?.create))
    throw Error(
      d.errors?.[0]?.message || "Flap could not pin the image and metadata",
    );
  return { cid: d.data.create };
}
