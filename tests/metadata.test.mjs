import assert from "node:assert/strict";
import test from "node:test";
import { uploadMetadata } from "../metadata.mjs";

test("Flap uploads preserve the image format produced by the issuer’s browser", async (t) => {
  const creator = "0x" + "12".repeat(20);
  const cid = "b" + "a".repeat(55);
  const images = {
    png: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jS7sAAAAASUVORK5CYII=",
    webp: "UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==",
  };
  const files = [];
  t.mock.method(globalThis, "fetch", async (url, { body }) => {
    assert.equal(url, "https://funcs.flap.sh/api/upload");
    files.push(body.get("0"));
    const metadata = JSON.parse(body.get("operations")).variables.meta;
    assert.equal(metadata.creator, creator);
    return Response.json({ data: { create: cid } });
  });
  for (const [format, encoded] of Object.entries(images)) {
    const image = "data:image/" + format + ";base64," + encoded;
    assert.deepEqual(await uploadMetadata({ creator, image }, assert.ok), {
      cid,
    });
    const file = files.at(-1);
    assert.equal(file.name, "coin." + format);
    assert.equal(file.type, "image/" + format);
    assert.deepEqual(
      Buffer.from(await file.arrayBuffer()),
      Buffer.from(encoded, "base64"),
    );
  }
  await assert.rejects(
    uploadMetadata(
      { creator, image: "data:image/png;base64," + images.webp },
      assert.ok,
    ),
  );
  assert.equal(files.length, 2);
});
