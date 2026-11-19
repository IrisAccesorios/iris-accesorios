import type { ReactNode } from "react";

interface ModuleHeaderProps {
  title: string;
  description?: string;
  children?: ReactNode;
  id?: string;
}

export default function ModuleHeader({ title, description, children, id }: ModuleHeaderProps) {
  return (
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <h1 id={id} className="erp-page-title">{title}</h1>
        {description && <p className="erp-page-description">{description}</p>}
      </div>
      {children}
    </header>
  );
}
