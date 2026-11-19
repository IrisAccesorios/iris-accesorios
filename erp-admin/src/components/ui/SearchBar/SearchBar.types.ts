export interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  disabled?: boolean;
  type?: "text" | "search";
  /** Existing default styling or the outlined field presentation. */
  variant?: "default" | "outlined";
}