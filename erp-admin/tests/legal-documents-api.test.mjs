import assert from "node:assert/strict";
import { test } from "node:test";

import {
  loadTermsDraft,
  saveTermsDraft,
  toTermsPayload,
} from "../src/features/contenido/services/terms-api.ts";
import {
  loadPrivacyDraft,
  savePrivacyDraft,
  toPrivacyPayload,
} from "../src/features/contenido/services/privacy-api.ts";

const timestamp = "2026-09-26T18:30:00.000Z";
const envelope = (data) => ({ success: true, data, timestamp });

function legalDocument(type, title, text) {
  return {
    id: `${type.toLowerCase()}-id`,
    type,
    status: "DRAFT",
    draftContent: {
      title,
      sections: [{
        heading: "Información general",
        order: 1,
        blocks: [
          { type: "PARAGRAPH", text },
          { type: "BULLET_LIST", items: ["Derechos y obligaciones", "Niños, niñas y jóvenes"] },
          { type: "NUMBERED_LIST", items: ["Primero: leer", "Segundo: aceptar"] },
        ],
      }],
    },
    publishedAt: null,
    lastUpdatedAt: timestamp,
    createdAt: timestamp,
  };
}

test("Términos y Privacidad conservan estados y rutas independientes", async () => {
  let termsState = legalDocument(
    "TERMS",
    "Términos y condiciones",
    "Contenido original de Términos.",
  );
  const privacyState = legalDocument(
    "PRIVACY",
    "Política de Privacidad",
    "Contenido independiente de Privacidad.",
  );
  const requests = [];

  const fetcher = async (url, options) => {
    requests.push([options.method, url]);
    if (url === "/api/content/legal/terms" && options.method === "PATCH") {
      termsState = { ...termsState, draftContent: JSON.parse(options.body).content };
      return Response.json(envelope(termsState));
    }
    if (url === "/api/content/legal/terms") return Response.json(envelope(termsState));
    if (url === "/api/content/legal/privacy") return Response.json(envelope(privacyState));
    return Response.json({}, { status: 404 });
  };

  const terms = await loadTermsDraft(fetcher);
  const privacyBefore = await loadPrivacyDraft(fetcher);
  terms.draft.sections[0].blocks[0].content.text = "Términos modificados.";
  await saveTermsDraft(toTermsPayload(terms.draft), fetcher);
  const privacyAfter = await loadPrivacyDraft(fetcher);

  assert.equal(
    privacyAfter.draft.sections[0].blocks[0].content.text,
    privacyBefore.draft.sections[0].blocks[0].content.text,
  );
  assert.equal(privacyAfter.id, "privacy-id");
  assert.deepEqual(requests, [
    ["GET", "/api/content/legal/terms"],
    ["GET", "/api/content/legal/privacy"],
    ["PATCH", "/api/content/legal/terms"],
    ["GET", "/api/content/legal/privacy"],
  ]);
});

test("los caracteres especiales se conservan en párrafos y ambos tipos de listas", async () => {
  const title = "Política de Privacidad – información para niños, niñas y jóvenes";
  const text = "¿Cómo usamos tus datos? Dirección: San Salvador; correo: atención@tienda.com. ¡Información segura!";
  const source = legalDocument("PRIVACY", title, text);
  let savedPayload;

  const loaded = await loadPrivacyDraft(async () => Response.json(envelope(source)));
  const payload = toPrivacyPayload(loaded.draft);
  await savePrivacyDraft(payload, async (_url, options) => {
    savedPayload = JSON.parse(options.body);
    return Response.json(envelope({ ...source, draftContent: savedPayload.content }));
  });

  assert.equal(payload.content.title, title);
  assert.equal(payload.content.sections[0].blocks[0].text, text);
  assert.deepEqual(payload.content.sections[0].blocks[1], {
    type: "BULLET_LIST",
    items: ["Derechos y obligaciones", "Niños, niñas y jóvenes"],
  });
  assert.deepEqual(payload.content.sections[0].blocks[2], {
    type: "NUMBERED_LIST",
    items: ["Primero: leer", "Segundo: aceptar"],
  });
  assert.deepEqual(savedPayload, payload);
});
