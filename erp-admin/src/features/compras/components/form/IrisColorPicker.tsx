import { ChevronDown } from "lucide-react";
import { findIrisColor, IRIS_COLORS, splitIrisDetails } from "../../utils/iris-colors";

type Props = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  multiple: boolean;
  disabled: boolean;
  errorId?: string;
};

export function IrisColorPicker({ id, value, onChange, multiple, disabled, errorId }: Props) {
  const parts = multiple ? splitIrisDetails(value) : [value];
  const selected = parts.map((part) => findIrisColor(part)?.value ?? part);

  return (
    <details className="relative min-w-0 flex-1">
      <summary
        id={id}
        aria-labelledby={`${id}-label`}
        aria-describedby={errorId}
        aria-disabled={disabled}
        onClick={(event) => { if (disabled) event.preventDefault(); }}
        className="flex min-h-8 cursor-pointer list-none items-center gap-2 rounded border border-[#878A92] bg-white px-2 text-sm focus-visible:outline-2 focus-visible:outline-brand-primary [&::-webkit-details-marker]:hidden"
      >
        {parts.map((part, index) => {
          const color = findIrisColor(part);
          return color && <span key={index} aria-hidden="true" className="size-3 shrink-0 rounded-full border border-black/20" style={{ backgroundColor: color.hex }} />;
        })}
        <span className="min-w-0 flex-1 truncate">{parts.filter(Boolean).map((part) => findIrisColor(part)?.label ?? part).join(" y ") || "Seleccionar color"}</span>
        <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
      </summary>
      <div className="relative z-10 mt-1 max-h-52 overflow-y-auto rounded-md border border-gray-200 bg-white p-1 shadow-md">
        {multiple && value && (
          <button type="button" disabled={disabled} onClick={() => onChange("")} className="min-h-9 w-full px-2 text-left text-sm text-brand-primary">
            Quitar colores de detalle
          </button>
        )}
        {IRIS_COLORS.map((color) => {
          const checked = selected.includes(color.value);
          const next = checked
            ? parts.filter((_, index) => selected[index] !== color.value)
            : [...parts, color.value];
          const nextValue = multiple ? next.join(" y ") : color.value;
          return (
            <button
              key={color.value}
              type="button"
              aria-pressed={checked}
              disabled={disabled || (!checked && nextValue.length > 50)}
              onClick={(event) => {
                onChange(nextValue);
                if (!multiple) {
                  const details = event.currentTarget.closest("details");
                  if (details) details.open = false;
                  details?.querySelector("summary")?.focus();
                }
              }}
              className="flex min-h-9 w-full items-center gap-2 rounded px-2 text-left text-sm hover:bg-brand-background aria-pressed:bg-brand-background aria-pressed:font-semibold disabled:opacity-50"
            >
              <span aria-hidden="true" className="size-4 shrink-0 rounded-full border border-black/20" style={{ backgroundColor: color.hex }} />
              {color.label}
            </button>
          );
        })}
      </div>
    </details>
  );
}
