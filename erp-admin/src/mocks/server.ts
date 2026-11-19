import { setupServer } from "msw/node";

import { handlers } from "./handlers";

/**
 * Servidor MSW exclusivo para las solicitudes del dashboard.
 */
export const server = setupServer(...handlers);
