"use client";

import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HEX_COLOR } from "../../constants/color.constants";

type ColorHexInputProps = {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
};

const COLORS = [
  ["Negro", "#000000"], ["Blanco", "#FFFFFF"],
  ["Gris", "#808080"], ["Rojo", "#FF0000"],
  ["Azul", "#0000FF"], ["Azul marino", "#000080"],
  ["Verde", "#008000"], ["Amarillo", "#FFFF00"],
  ["Naranja", "#FFA500"], ["Rosado", "#FFC0CB"],
  ["Fucsia", "#FF00FF"], ["Morado", "#800080"],
  ["Lila", "#C8A2C8"], ["Celeste", "#87CEEB"],
  ["Turquesa", "#40E0D0"], ["Café", "#A52A2A"],
  ["Beige", "#F5F5DC"], ["Crema", "#FFFDD0"],
  ["Vino", "#800020"], ["Dorado", "#FFD700"],
  ["Plata", "#C0C0C0"], ["Oro rosa", "#B76E79"],
  ["Bronce", "#CD7F32"], ["Cobre", "#B87333"],
] as const;

export function ColorHexInput({
  value,
  onChange,
  disabled = false,
  ariaLabel = "Color",
  className = "",
}: ColorHexInputProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const pickerValue = HEX_COLOR.test(value.trim())
    ? value.trim()
    : "#000000";
  const normalizedValue = value.trim().toUpperCase();
  const selectedColor = COLORS.find(([, hex]) => hex === normalizedValue);

  useEffect(() => {
    const closeOutside = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };

    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("keydown", closeWithEscape);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("keydown", closeWithEscape);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`relative min-w-0 ${className}`}
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex h-9 w-full min-w-0 items-center gap-2 rounded border border-[#878A92] bg-white px-2 text-left text-xs text-[#202124] outline-none focus:border-brand-primary focus:ring-1 focus:ring-brand-primary disabled:cursor-not-allowed disabled:bg-[#F7F7F8] disabled:opacity-60"
      >
        <span aria-hidden="true" className="size-4 shrink-0 rounded-sm border border-black/15" style={{ backgroundColor: pickerValue }} />
        <span className="min-w-0 flex-1 truncate">{selectedColor?.[0] ?? (normalizedValue ? "Color guardado" : "Seleccionar")}</span>
        <ChevronDown aria-hidden="true" className={`size-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute inset-x-0 top-full z-50 mt-1 max-h-56 min-w-0 overflow-y-auto overscroll-contain rounded-md border border-[#B7BAC2] bg-white p-1 shadow-xl"
        >
          {COLORS.map(([name, hex]) => {
            const selected = normalizedValue === hex;
            return (
              <button
                key={hex}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(hex);
                  setOpen(false);
                }}
                className={`flex min-h-10 w-full min-w-0 items-center gap-2 rounded px-2 py-2 text-left text-sm hover:bg-brand-primary-soft ${selected ? "bg-brand-primary-soft font-semibold text-brand-primary" : "text-[#202124]"}`}
              >
                <span aria-hidden="true" className="size-5 shrink-0 rounded border border-black/15" style={{ backgroundColor: hex }} />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {selected && <Check aria-hidden="true" className="size-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
