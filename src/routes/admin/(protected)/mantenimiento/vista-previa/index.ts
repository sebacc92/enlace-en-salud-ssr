import type { RequestHandler } from "@builder.io/qwik-city";
import { renderMaintenancePage } from "~/lib/maintenance/page";
import { readMaintenanceConfig } from "~/lib/maintenance/store";
import { getEnv } from "~/lib/platform";

/**
 * Muestra la página de mantenimiento con lo guardado, sin activarla.
 * La sesión la exige el layout del panel.
 */
export const onGet: RequestHandler = async (requestEvent) => {
  const config = await readMaintenanceConfig(getEnv(requestEvent).DB);
  requestEvent.headers.set("Cache-Control", "private, no-store");
  requestEvent.html(200, renderMaintenancePage(config, { preview: true }));
};
