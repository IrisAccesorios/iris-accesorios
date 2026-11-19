"use client";

import { Search } from "lucide-react";
import { SearchBarProps } from "./SearchBar.types";

export function SearchBar({
  value,
  onChange,
  placeholder = "Buscar",
  className = "",
  ariaLabel,
  disabled = false,
  type = "text",
  variant = "default",
}: SearchBarProps) {
  const outlined = variant === "outlined";
  const Container = outlined ? "label" : "div";
  const containerClassName = outlined
    ? `flex h-11 items-center gap-2 rounded-[5px] border border-[#878A92]
         bg-white px-[14px]
          text-shadow-brand-text-oscuro 
         
        
            has-disabled:cursor-not-allowed has-disabled:opacity-50 ${className}`
    : `flex w-full max-w-xs items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 transition-colors focus-within:border-brand-primary focus-within:ring-2 focus-within:ring-indigo-100 ${className}`;

  return (
    <Container className={containerClassName}>
      <Search
        {...(outlined ? { "aria-hidden": true, strokeWidth: 2 } : {})}
        size={outlined ? 20 : 16}
        className={outlined ? "shrink-0" : "shrink-0 text-gray-400"}
      />
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        disabled={disabled}
        className={outlined ? "min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#878A92] disabled:cursor-not-allowed" : "w-full bg-transparent text-sm text-gray-700 placeholder:text-gray-400 focus:outline-none"}
      />
    </Container>
  );
}
