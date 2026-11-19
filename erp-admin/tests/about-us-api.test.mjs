import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BLOCK_TYPES,
  loadAboutUsDraft,
  mapAdminPage,
  publishAboutUsDraft,
  saveAboutUsBlock,
} from "../src/features/contenido/services/about-us-api.ts";
import {
  createPublicationGate,
  PublicationFlowError,
  runAboutUsPublication,
} from "../src/features/contenido/services/about-us-publication.ts";

const media = (id) => ({
  id,
  publicUrl: `https://example.test/${id}.webp`,
  widthPx: 1200,
  heightPx: 900,
  alt: `${id}.webp`,
});

const block = (type, suffix) => ({
  id: `${type}-${suffix}`,
  type,
  draftText: `borrador ${suffix}`,
  draftImage: media(`${suffix}-draft`),
  publishedText: `publicado ${suffix}`,
  publishedImage: media(`${suffix}-published`),
  updatedAt: new Date().toISOString(),
});

const envelope = (data) => ({ success: true, data, timestamp: new Date().toISOString() });

test("GET maps HISTORY, MISSION and VISION from draft without mixing published snapshots", async () => {
  const payload = envelope({ blocks: [
    block("VISION", "v"),
    block("HISTORY", "h"),
    block("MISSION", "m"),
  ] });
  const mapped = mapAdminPage(payload);
  assert.deepEqual(Object.keys(mapped).sort(), ["history", "mission", "vision"]);
  assert.equal(mapped.history.text, "borrador h");
  assert.equal(mapped.history.image.publicUrl, "https://example.test/h-draft.webp");
  assert.equal(mapped.history.publishedText, "publicado h");
  assert.equal(mapped.history.publishedImage.publicUrl, "https://example.test/h-published.webp");
  assert.notEqual(mapped.history.image.publicUrl, mapped.history.publishedImage.publicUrl);

  let requested;
  await loadAboutUsDraft(async (url, options) => {
    requested = { url, options };
    return Response.json(payload);
  });
  assert.equal(requested.url, "/api/content/about-us");
  assert.equal(requested.options.method, "GET");
  assert.equal(requested.options.cache, "no-store");
});

test("GET rejects missing or duplicated blocks rather than displaying another snapshot", () => {
  assert.throws(() => mapAdminPage(envelope({ blocks: [block("HISTORY", "a")] })));
  assert.throws(() => mapAdminPage(envelope({ blocks: [
    block("HISTORY", "a"), block("HISTORY", "b"), block("VISION", "c"),
  ] })));
});

test("PATCH sends only changed text and keeps the existing image without multipart image", async () => {
  let requested;
  const result = await saveAboutUsBlock("mission", { text: "nuevo texto" }, async (url, options) => {
    requested = { url, options };
    return Response.json(envelope({ ...block("MISSION", "m"), draftText: "nuevo texto" }));
  });
  assert.equal(requested.url, `/api/content/about-us/blocks/${BLOCK_TYPES.mission}`);
  assert.equal(requested.options.method, "PATCH");
  assert.equal(requested.options.headers, undefined);
  assert.deepEqual([...requested.options.body.keys()], ["text"]);
  assert.equal(requested.options.body.get("text"), "nuevo texto");
  assert.equal(result.image.publicUrl, "https://example.test/m-draft.webp");
});

test("PATCH attaches a new image only to the selected block and keeps it available on failure", async () => {
  const file = new File(["sample"], "nueva.webp", { type: "image/webp" });
  let requested;
  await assert.rejects(
    saveAboutUsBlock("history", { image: file }, async (url, options) => {
      requested = { url, options };
      return Response.json({ message: "Error temporal" }, { status: 503 });
    }),
    /Tus cambios siguen en el editor/,
  );
  assert.equal(requested.url, "/api/content/about-us/blocks/HISTORY");
  assert.deepEqual([...requested.options.body.keys()], ["image"]);
  assert.equal(requested.options.body.get("image"), file);
  assert.equal(file.name, "nueva.webp");
});

const publicationBlocks = () => [
  { id: "history", text: "Historia", hasImage: true, dirty: true },
  { id: "mission", text: "Misión", hasImage: true, dirty: false },
  { id: "vision", text: "Visión", hasImage: true, dirty: true },
];

test("publish saves only dirty blocks in order, then POSTs with no body and requires backend confirmation", async () => {
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, method: options.method, keys: options.body ? [...options.body.keys()] : [] });
    if (options.method === "PATCH") {
      const type = url.split("/").at(-1);
      return Response.json(envelope(block(type, type.toLowerCase())));
    }
    return Response.json(envelope({ message: "Página de Sobre Nosotros publicada exitosamente" }));
  };
  const message = [];
  const count = await runAboutUsPublication(
    publicationBlocks(),
    async (id) => {
      await saveAboutUsBlock(id, { text: `nuevo ${id}` }, fetcher);
      return true;
    },
    async () => { message.push(await publishAboutUsDraft(fetcher)); },
  );
  assert.equal(count, 2);
  assert.deepEqual(requests, [
    { url: "/api/content/about-us/blocks/HISTORY", method: "PATCH", keys: ["text"] },
    { url: "/api/content/about-us/blocks/VISION", method: "PATCH", keys: ["text"] },
    { url: "/api/content/about-us/publish", method: "POST", keys: [] },
  ]);
  assert.deepEqual(message, ["Página de Sobre Nosotros publicada exitosamente"]);
});

test("incomplete blocks never send a save or publish request", async () => {
  let requests = 0;
  const blocks = publicationBlocks();
  blocks[1].text = "  ";
  await assert.rejects(
    runAboutUsPublication(blocks, async () => { requests++; return true; }, async () => { requests++; }),
    (error) => error instanceof PublicationFlowError && error.stage === "validation",
  );
  assert.equal(requests, 0);
});

test("failed save stops before POST; retry only saves the blocks still marked dirty", async () => {
  const requests = [];
  const blocks = publicationBlocks();
  const save = async (id) => {
    requests.push(`PATCH ${id}`);
    if (id === "vision" && requests.filter((item) => item === "PATCH vision").length === 1) return false;
    blocks.find((item) => item.id === id).dirty = false;
    return true;
  };
  const publish = async () => { requests.push("POST publish"); };
  await assert.rejects(
    runAboutUsPublication(blocks, save, publish),
    (error) => error instanceof PublicationFlowError && error.stage === "save" && error.savedCount === 1,
  );
  assert.deepEqual(requests, ["PATCH history", "PATCH vision"]);
  await runAboutUsPublication(blocks, save, publish);
  assert.deepEqual(requests, ["PATCH history", "PATCH vision", "PATCH vision", "POST publish"]);
});

test("failed publication preserves saved draft and retries POST without another PATCH", async () => {
  const blocks = publicationBlocks();
  const requests = [];
  const save = async (id) => {
    requests.push(`PATCH ${id}`);
    blocks.find((item) => item.id === id).dirty = false;
    return true;
  };
  let attempts = 0;
  const publish = async () => {
    requests.push("POST publish");
    attempts++;
    if (attempts === 1) await publishAboutUsDraft(async () => Response.json(
      { message: "Sin permiso" }, { status: 403 },
    ));
  };
  await assert.rejects(
    runAboutUsPublication(blocks, save, publish),
    (error) => error instanceof PublicationFlowError && error.stage === "publish" &&
      error.savedCount === 2 && /permiso para publicar/.test(error.message),
  );
  assert.deepEqual(requests, ["PATCH history", "PATCH vision", "POST publish"]);
  await runAboutUsPublication(blocks, save, publish);
  assert.deepEqual(requests, ["PATCH history", "PATCH vision", "POST publish", "POST publish"]);
});

test("double click gate sends one publication request until the whole flow settles", async () => {
  const gate = createPublicationGate();
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  let posts = 0;
  const first = gate(async () => {
    await runAboutUsPublication(publicationBlocks(), async () => true, async () => {
      posts++;
      await wait;
    });
    return "confirmed";
  });
  const second = await gate(async () => { posts++; return "duplicate"; });
  assert.equal(second, null);
  assert.equal(posts, 0);
  release();
  assert.equal(await first, "confirmed");
  assert.equal(posts, 1);
  assert.equal(await gate(async () => "retry"), "retry");
});

test("publish rejects success-shaped HTTP response without publication confirmation", async () => {
  await assert.rejects(
    publishAboutUsDraft(async () => Response.json(envelope({ message: "" }))),
    /no confirmó la publicación/,
  );
});
