import type { LucideIcon } from "lucide-react";

export interface SidebarItemType {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
}

export interface SidebarItemProps extends SidebarItemType {
  active: boolean;
}
