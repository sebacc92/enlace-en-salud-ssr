import { SESSION_COOKIE, verifySessionToken } from "../admin-auth.ts";
import { maintenanceResponse } from "./page.ts";
import { getCachedMaintenanceConfig } from "./store.ts";

type GateEnv = { DB: D1Database; ADMIN_SESSION_SECRET?: string };

const OPEN_PREFIXES = [
  "/admin",
  "/assets",
  "/build",
  "/img",
  "/media",
  "/~partytown",
];
/** Archivos de public/ (robots.txt, favicon, manifest). El sitemap no: es contenido. */
const ROOT_FILE =
  /^\/(?:robots\.txt|[\w.-]+\.(?:js|json|css|png|jpe?g|webp|avif|svg|ico|woff2?|webmanifest))$/i;

export function isAlwaysOpen(pathname: string): boolean {
  if (pathname === "/q-data.json") return false; // Los datos de la portada, no un archivo.
  return (
    ROOT_FILE.test(pathname) ||
    OPEN_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  );
}

async function isAdmin(request: Request, env: GateEnv): Promise<boolean> {
  const secret = env.ADMIN_SESSION_SECRET;
  const token = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`).exec(
    request.headers.get("Cookie") ?? "",
  )?.[1];
  return secret && token ? verifySessionToken(token, secret) : false;
}

const BAR_HEIGHT = "2.5rem";
const ADMIN_BAR = `<style>body{padding-top:${BAR_HEIGHT}}nav.fixed{top:${BAR_HEIGHT}!important}</style><div role="status" style="position:fixed;inset:0 0 auto;z-index:60;height:${BAR_HEIGHT};display:flex;align-items:center;justify-content:center;gap:.75rem;padding:0 1rem;background:#b45309;color:#fff;font:600 .875rem system-ui,sans-serif"><span>Modo mantenimiento activo</span><a href="/admin/mantenimiento/" style="color:#fff;text-decoration:underline">Administrar</a></div>`;

/**
 * Se agrega sobre la respuesta ya armada: así la barra nunca queda en la
 * caché pública de Qwik y también aparece en las páginas que salen de ahí.
 */
async function withAdminBar(response: Response): Promise<Response> {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  const init = { status: response.status, headers };
  if (!response.body || !headers.get("Content-Type")?.includes("text/html")) {
    return new Response(response.body, init);
  }
  const html = await response.text();
  const end = html.lastIndexOf("</body>");
  headers.delete("Content-Length");
  return new Response(
    end === -1 ? html : html.slice(0, end) + ADMIN_BAR + html.slice(end),
    init,
  );
}

/**
 * Corre en la entrada del Worker y no en un plugin de Qwik: su adaptador puede
 * responder desde la Cache API antes de llegar a los plugins, y esas páginas
 * (como el sitemap) se seguirían viendo.
 */
export async function withMaintenanceGate(
  request: Request,
  env: GateEnv,
  next: () => Response | Promise<Response>,
): Promise<Response> {
  if (isAlwaysOpen(new URL(request.url).pathname)) return next();
  const config = await getCachedMaintenanceConfig(env.DB);
  if (!config.enabled) return next();
  if (await isAdmin(request, env)) return withAdminBar(await next());
  return maintenanceResponse(config, request, Date.now());
}
