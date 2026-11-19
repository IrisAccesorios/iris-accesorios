"use client";

import { SearchBar as SharedSearchBar } from "@/components/ui/SearchBar";

export interface SearchBarProps {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}

export function SearchBar({
  value,
  placeholder,
  onChange,
  ariaLabel,
  disabled = false,
  className = "",
}: SearchBarProps) {
  return (
    <SharedSearchBar
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      ariaLabel={ariaLabel ?? placeholder}
      disabled={disabled}
      className={className}
      type="search"
      variant="outlined"
    />
  );
}
