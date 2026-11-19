import assert from "node:assert/strict";
import { test } from "node:test";
import {
  loadTermsDraft,
  mapTermsAdminResponse,
  publishTermsDraft,
  saveTermsDraft,
  toTermsPayload,
  validateTermsDocument,
} from "../src/features/contenido/services/terms-api.ts";
import {
  createTermsPublicationGate,
  runTermsPublication,
  TermsPublicationError,
} from "../src/features/contenido/services/terms-publication.ts";

const publishedAt = "2026-09-25T18:30:00.000Z";
const content = {
  title: "Condiciones",
  sections: [
    { heading: "Segunda", order: 2, blocks: [
      { type: "NUMBERED_LIST", items: ["Primero", "Segundo"] },
      { type: "PARAGRAPH", text: "Párrafo final" },
    ] },
    { heading: "Primera", order: 1, blocks: [
      { type: "PARAGRAPH", text: "Texto inicial" },
      { type: "BULLET_LIST", items: ["Uno", "Dos"] },
    ] },
  ],
};
const envelope = (data) => ({ success: true, data, timestamp: publishedAt });
const admin = (draftContent = content, overrides = {}) => ({
  id: "terms-id", type: "TERMS", status: "PUBLISHED", draftContent,
  publishedAt, lastUpdatedAt: publishedAt, createdAt: publishedAt, ...overrides,
});

test("GET maps sections by backend order without losing paragraphs, lists or publishedAt", async () => {
  let request;
  const doc = await loadTermsDraft(async (url, options) => {
    request = { url, options };
    return Response.json(envelope(admin()));
  });
  assert.equal(request.url, "/api/content/legal/terms");
  assert.equal(request.options.method, "GET");
  assert.equal(request.options.cache, "no-store");
  assert.equal(doc.publishedAt, publishedAt);
  assert.deepEqual(doc.draft.sections.map((section) => section.title), ["Primera", "Segunda"]);
  assert.deepEqual(doc.draft.sections[0].blocks.map((block) => block.content), [
    { type: "paragraph", text: "Texto inicial" },
    { type: "bulletList", items: ["Uno", "Dos"] },
  ]);
  assert.deepEqual(doc.draft.sections[1].blocks.map((block) => block.content), [
    { type: "numberedList", items: ["Primero", "Segundo"] },
    { type: "paragraph", text: "Párrafo final" },
  ]);
  assert.deepEqual(toTermsPayload(doc.draft), {
    content: {
      title: "Condiciones",
      sections: [
        { heading: "Primera", order: 1, blocks: [
          { type: "PARAGRAPH", text: "Texto inicial" },
          { type: "BULLET_LIST", items: ["Uno", "Dos"] },
        ] },
        { heading: "Segunda", order: 2, blocks: [
          { type: "NUMBERED_LIST", items: ["Primero", "Segundo"] },
          { type: "PARAGRAPH", text: "Párrafo final" },
        ] },
      ],
    },
  });
});

test("mapping rejects the wrong document type, duplicate order and malformed blocks", () => {
  assert.throws(() => mapTermsAdminResponse(envelope(admin(content, { type: "PRIVACY" }))));
  assert.throws(() => mapTermsAdminResponse(envelope(admin({ ...content, sections: content.sections.map((s) => ({ ...s, order: 1 })) }))));
  assert.throws(() => mapTermsAdminResponse(envelope(admin({ ...content, sections: [{ heading: "Uno", order: 1, blocks: [{ type: "PARAGRAPH" }] }] }))));
});

test("terms validation matches mandatory fields, length limits and backend HTML rejection", () => {
  const draft = mapTermsAdminResponse(envelope(admin())).draft;
  assert.deepEqual(validateTermsDocument(draft), { sections: {} });
  draft.sections[0].title = "<b>HTML</b>";
  assert.ok(validateTermsDocument(draft).sections[draft.sections[0].id].title);
  draft.sections[0].title = "Primera";
  draft.sections[0].blocks[0].content.text = "<script>alert(1)</script>";
  assert.ok(validateTermsDocument(draft).sections[draft.sections[0].id].blockErrors[draft.sections[0].blocks[0].id]);
  draft.sections[0].blocks[0].content.text = "Texto inicial";
  draft.title = "";
  assert.deepEqual(validateTermsDocument(draft), { sections: {} });
  draft.sections = [];
  assert.ok(validateTermsDocument(draft).document);
});

test("PATCH completes before one POST and publication date comes only from the next GET", async () => {
  const draft = mapTermsAdminResponse(envelope(admin())).draft;
  const requests = [];
  const fetcher = async (url, options) => {
    requests.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : null });
    if (options.method === "PATCH") return Response.json(envelope(admin(options.body && JSON.parse(options.body).content, { publishedAt: null })));
    return Response.json(envelope({ message: "Términos y Condiciones publicados exitosamente" }));
  };
  let saved;
  const message = await runTermsPublication(
    draft,
    (payload) => saveTermsDraft(payload, fetcher),
    () => publishTermsDraft(fetcher),
    (value) => { saved = value; },
  );
  assert.equal(message, "Términos y Condiciones publicados exitosamente");
  assert.equal(saved.publishedAt, null);
  assert.deepEqual(requests.map(({ url, method }) => [method, url]), [
    ["PATCH", "/api/content/legal/terms"],
    ["POST", "/api/content/legal/terms/publish"],
  ]);
  assert.deepEqual(requests[0].body, toTermsPayload(draft));
});

test("save failure never sends POST; publish failure leaves the saved draft for retry", async () => {
  const draft = mapTermsAdminResponse(envelope(admin())).draft;
  const requests = [];
  await assert.rejects(
    runTermsPublication(draft, async () => {
      requests.push("PATCH");
      throw new Error("falló guardado");
    }, async () => { requests.push("POST"); return "ok"; }, () => {}),
    (error) => error instanceof TermsPublicationError && error.stage === "save",
  );
  assert.deepEqual(requests, ["PATCH"]);

  let saved;
  await assert.rejects(
    runTermsPublication(draft, async () => {
      requests.push("PATCH");
      return mapTermsAdminResponse(envelope(admin()));
    }, async () => {
      requests.push("POST");
      throw new Error("falló publicación");
    }, (value) => { saved = value; }),
    (error) => error instanceof TermsPublicationError && error.stage === "publish",
  );
  assert.deepEqual(requests, ["PATCH", "PATCH", "POST"]);
  assert.deepEqual(toTermsPayload(saved.draft), toTermsPayload(draft));
});

test("invalid document and duplicate click cannot send publication requests", async () => {
  const draft = mapTermsAdminResponse(envelope(admin())).draft;
  draft.sections = [];
  let count = 0;
  await assert.rejects(runTermsPublication(draft, async () => { count++; }, async () => { count++; }, () => {}),
    (error) => error instanceof TermsPublicationError && error.stage === "validation");
  assert.equal(count, 0);

  draft.sections = mapTermsAdminResponse(envelope(admin())).draft.sections;
  const gate = createTermsPublicationGate();
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  const first = gate(() => runTermsPublication(draft, async () => {
    count++;
    return mapTermsAdminResponse(envelope(admin()));
  }, async () => { count++; await wait; return "ok"; }, () => {}));
  assert.equal(await gate(async () => { count++; return "duplicate"; }), null);
  release();
  assert.equal(await first, "ok");
  assert.equal(count, 2);
});
