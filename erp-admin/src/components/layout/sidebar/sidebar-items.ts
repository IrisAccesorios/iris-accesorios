import {
  LayoutDashboard,
  Box,
  ShoppingCart,
  Monitor,
  Boxes,
  UsersRound,
  Network,
  Truck,
  ReceiptText,
  Star,
} from "lucide-react";

import type { SidebarItemType } from "./Sidebar.types";

export const sidebarItems: SidebarItemType[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    href: "/dashboard",
    icon: LayoutDashboard,
  },
  {
    id: "Provedor",
    label: "Proveedores",
    href: "/Provedor",
    icon: Truck,
  },
  {
    id: "compras",
    label: "Compras",
    href: "/compras",
    icon: ShoppingCart,
  },
  {
    id: "productos",
    label: "Productos",
    href: "/productos",
    icon: Box,
  },
  {
    id: "inventario",
    label: "Inventario",
    href: "/inventario",
    icon: Boxes,
  },
  {
    id: "clientes",
    label: "Clientes",
    href: "/clientes",
    icon: UsersRound,
  },
  {
    id: "punto-venta",
    label: "Punto de venta",
    href: "/punto-venta",
    icon: Monitor,
  },
  {
    id: "pedidos",
    label: "Ventas",
    href: "/pedidos",
    icon: ReceiptText,
  },
  {
    id: "equipo",
    label: "Equipo",
    href: "/equipo",
    icon: Network,
  },
  {
    id: "contenido",
    label: "Gestión de contenido",
    href: "/contenido",
    icon: Star,
  },
];
