import type { RequestHandler } from "msw";


import {
  customersHandlers,
} from "@/features/clientes/mocks/customers.handlers";

import {
  notificationsHandlers,
} from "@/features/notificaciones/mocks/notifications.handlers";

import { puntoVentaHandlers } from "@/features/punto-venta/mocks/punto-venta.handlers";
import { dashboardHandlers } from "@/features/dashboard/mocks/dashboard.handlers";

const mockEnabled = (value: string | undefined): boolean =>
  value?.toLowerCase() === "enabled";

export const handlers: RequestHandler[] = [
  ...(mockEnabled(process.env.MOCK_CUSTOMERS) ? customersHandlers : []),
  ...(mockEnabled(process.env.MOCK_NOTIFICATIONS) ? notificationsHandlers : []),
  ...(mockEnabled(process.env.MOCK_PUNTO_VENTA) ? puntoVentaHandlers : []),
  ...(mockEnabled(process.env.MOCK_DASHBOARD) ? dashboardHandlers : []),
];
