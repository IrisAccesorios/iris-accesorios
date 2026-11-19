"use client";

import { Plus, Trash2 } from "lucide-react";
import type { ComponentType, ReactNode, TextareaHTMLAttributes } from "react";
import { createBlock, removeListItem, updateListItem, type EditableBlock, type LegalBlock } from "../model/legal-document";
import { fieldClass, focusClass, iconButton, toolbarButton } from "./legal-document-editor.styles";

interface LegalBlockEditorProps {
  block: EditableBlock;
  blockLabel: string;
  error?: string;
  TextField: ComponentType<TextareaHTMLAttributes<HTMLTextAreaElement>>;
  onChange: (content: LegalBlock) => void;
  onRemove: () => void;
  children?: ReactNode;
}

export function LegalBlockEditor({ block, blockLabel, error, TextField, onChange, onRemove, children }: LegalBlockEditorProps) {
  const blockId = `block-${block.id}`;
  const content = block.content;

  return (
    <div key={block.id}>
      <div className="flex items-center gap-1">
        <select
          aria-label={`Tipo del ${blockLabel}`}
          className={`h-8 max-w-full rounded border-0 bg-transparent px-1 text-xs text-[#727272] hover:bg-brand-secondary ${focusClass}`}
          value={content.type}
          onChange={(event) => onChange(createBlock(event.target.value as LegalBlock["type"]).content)}
        >
          <option value="paragraph">Párrafo</option>
          <option value="bulletList">Lista con viñetas</option>
          <option value="numberedList">Lista numerada</option>
        </select>
        <button
          type="button"
          className={iconButton}
          aria-label={`Eliminar ${blockLabel}`}
          title="Eliminar bloque"
          onClick={() => onRemove()}
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>
      {content.type === "paragraph" ? (
        <TextField
          aria-label={`Texto del ${blockLabel}`}
          className={fieldClass}
          value={content.text}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${blockId}-error` : undefined}
          onChange={(event) => onChange({ type: "paragraph", text: event.target.value })}
          placeholder="Escribe el contenido del párrafo"
        />
      ) : (
        <div role="group" aria-label={`Elementos del ${blockLabel}`}>
          {content.items.map((item, itemIndex) => (
            <div key={`${block.id}-${itemIndex}`} className="flex items-start gap-1">
              <span aria-hidden="true" className="w-6 shrink-0 py-0.5 text-center text-[#606060]">
                {content.type === "numberedList" ? `${itemIndex + 1}.` : "•"}
              </span>
              <TextField
                className={fieldClass}
                value={item}
                placeholder="Texto del elemento"
                aria-label={`Elemento ${itemIndex + 1} del ${blockLabel}`}
                aria-invalid={Boolean(error) && !item.trim()}
                aria-describedby={error && !item.trim() ? `${blockId}-error` : undefined}
                onChange={(event) => onChange({ type: content.type, items: updateListItem(content.items, itemIndex, event.target.value) })}
              />
              <button
                type="button"
                className={iconButton}
                aria-label={`Eliminar elemento ${itemIndex + 1} del ${blockLabel}`}
                title="Eliminar elemento"
                onClick={() => onChange({ type: content.type, items: removeListItem(content.items, itemIndex) })}
              >
                <Trash2 size={14} aria-hidden="true" />
              </button>
            </div>
          ))}
          <button
            type="button"
            className={toolbarButton}
            aria-label={`Agregar elemento al ${blockLabel}`}
            onClick={() => onChange({ type: content.type, items: [...content.items, ""] })}
          >
            <Plus size={14} aria-hidden="true" /> Elemento
          </button>
        </div>
      )}
      {children}
    </div>
  );
}
