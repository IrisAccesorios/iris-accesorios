import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createBlock,
  createSection,
  hasUnsavedChanges,
  moveSection,
  removeListItem,
  toLegalDocument,
  updateListItem,
  validateLegalDocument,
} from "../src/features/contenido/model/legal-document.ts";

test("sections can be added and reordered without losing their blocks", () => {
  const first = createSection();
  const second = createSection();
  const reordered = moveSection([first, second], 1, 0);
  assert.deepEqual(reordered.map(({ id }) => id), [second.id, first.id]);
  assert.equal(reordered[1].blocks[0].content.type, "paragraph");
});

test("paragraphs and both list types serialize as text data", () => {
  const section = createSection();
  section.title = "Uso del sitio";
  section.blocks = [
    { ...createBlock("paragraph"), content: { type: "paragraph", text: "<script>alert(1)</script>" } },
    { ...createBlock("bulletList"), content: { type: "bulletList", items: ["Uno", "Dos"] } },
    { ...createBlock("numberedList"), content: { type: "numberedList", items: ["Primero"] } },
  ];
  section.blocks[1].content.items = removeListItem(
    updateListItem([...section.blocks[1].content.items, "Tres"], 0, "Editado"), 1,
  );
  const document = { title: "  Términos  ", sections: [section] };
  assert.deepEqual(validateLegalDocument(document), { sections: {} });
  assert.deepEqual(toLegalDocument(document), {
    title: "Términos",
    sections: [{ title: "Uso del sitio", blocks: [
      { type: "paragraph", text: "<script>alert(1)</script>" },
      { type: "bulletList", items: ["Editado", "Tres"] },
      { type: "numberedList", items: ["Primero"] },
    ] }],
  });
  assert.equal(JSON.parse(JSON.stringify(toLegalDocument(document))).sections[0].blocks[0].text, "<script>alert(1)</script>");
  assert.deepEqual(toLegalDocument({ title: "", sections: [section] }).title, undefined);
});

test("validation locates empty section titles and individual invalid blocks", () => {
  const section = createSection();
  section.blocks.push(createBlock("numberedList"));
  const errors = validateLegalDocument({ title: "", sections: [section] });
  assert.equal(errors.sections[section.id].title, "Escribe el título de esta sección.");
  assert.equal(errors.sections[section.id].blockErrors[section.blocks[0].id], "Escribe el texto de este párrafo.");
  assert.equal(errors.sections[section.id].blockErrors[section.blocks[1].id], "Cada elemento de la lista debe tener texto.");
  assert.equal(validateLegalDocument({ title: "", sections: [] }).document, "Agrega al menos una sección.");
  section.blocks = [];
  assert.equal(validateLegalDocument({ title: "", sections: [section] }).sections[section.id].blocks, "Agrega al menos un bloque.");
});

test("validation accepts an empty document title only when every required block is complete", () => {
  const section = createSection();
  const draft = { title: "", sections: [section] };
  assert.ok(validateLegalDocument(draft).sections[section.id].title);

  section.title = "Uso del sitio";
  assert.ok(validateLegalDocument(draft).sections[section.id].blockErrors[section.blocks[0].id]);

  section.blocks[0].content = { type: "paragraph", text: "Contenido" };
  assert.deepEqual(validateLegalDocument(draft), { sections: {} });

  const list = createBlock("bulletList");
  section.blocks.push(list);
  assert.ok(validateLegalDocument(draft).sections[section.id].blockErrors[list.id]);

  list.content.items = ["Primero", "  "];
  assert.ok(validateLegalDocument(draft).sections[section.id].blockErrors[list.id]);

  list.content.items[1] = "Segundo";
  assert.deepEqual(validateLegalDocument(draft), { sections: {} });

  section.blocks = [];
  assert.ok(validateLegalDocument(draft).sections[section.id].blocks);
  draft.sections = [];
  assert.ok(validateLegalDocument(draft).document);
});

test("unsaved changes include text, whitespace, block types and section order", () => {
  const initialSection = createSection();
  initialSection.title = "Primera";
  initialSection.blocks[0].content = { type: "paragraph", text: "Texto" };
  const secondSection = createSection();
  secondSection.title = "Segunda";
  secondSection.blocks[0].content = { type: "bulletList", items: ["Uno"] };
  const initial = { title: "", sections: [initialSection, secondSection] };
  const copy = {
    title: "",
    sections: initial.sections.map((section) => ({
      ...section,
      id: crypto.randomUUID(),
      blocks: section.blocks.map((block) => ({ ...block, id: crypto.randomUUID() })),
    })),
  };

  assert.equal(hasUnsavedChanges(copy, initial), false);
  assert.equal(hasUnsavedChanges({ ...copy, title: " " }, initial), true);
  assert.equal(hasUnsavedChanges({ ...copy, sections: moveSection(copy.sections, 0, 1) }, initial), true);
  const changedBlock = { ...copy.sections[0], blocks: [{
    ...copy.sections[0].blocks[0], content: { type: "numberedList", items: ["Uno"] },
  }] };
  assert.equal(hasUnsavedChanges({ ...copy, sections: [changedBlock, copy.sections[1]] }, initial), true);
});
