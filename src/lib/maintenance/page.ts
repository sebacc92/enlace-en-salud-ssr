import {
  retryAfterSeconds,
  upcomingReturn,
  type MaintenanceContent,
} from "./config.ts";

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => ESCAPES[char]);

function formatReturn(time: number): string {
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("es-AR", {
      ...options,
      timeZone: "America/Argentina/Buenos_Aires",
    }).format(time);
  const day = format({ weekday: "long", day: "numeric", month: "long" });
  const hour = format({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${day} a las ${hour}`;
}

const STYLES = `
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100svh;display:flex;flex-direction:column;background:radial-gradient(60rem 40rem at 50% -10%,rgba(20,220,255,.28),transparent),linear-gradient(160deg,#eef8ff,#dfeaff);color:#000;font-family:Montserrat,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;line-height:1.6}
.preview{padding:.6rem 1rem;background:#fde047;color:#422006;font-size:.875rem;font-weight:700;text-align:center}
main{flex:1;display:flex;align-items:center;justify-content:center;padding:2rem 1rem}
.card{width:100%;max-width:36rem;padding:clamp(1.75rem,6vw,3rem);background:#fff;border-radius:1.25rem;box-shadow:0 24px 48px -24px rgba(30,70,140,.4);text-align:center}
.logo{display:block;width:auto;height:56px;max-width:100%;margin:0 auto;object-fit:contain}
h1{margin:1.75rem 0 .75rem;font-size:clamp(1.6rem,6vw,2.2rem);font-weight:800;line-height:1.2;overflow-wrap:anywhere}
.message{margin:0;color:#475569;font-size:1.0625rem;white-space:pre-line;overflow-wrap:anywhere}
.return{display:inline-block;margin:1.5rem 0 0;padding:.5rem 1rem;border-radius:1.25rem;background:#e6f0ff;color:#1e3a8a;font-weight:600}
.cta{display:inline-block;margin-top:1.75rem;padding:.8rem 1.75rem;border-radius:1.6rem;background:linear-gradient(to right,#14dcff,#508cff);color:#000;font-weight:700;text-decoration:none;overflow-wrap:anywhere}
.cta:hover{filter:brightness(.94)}
.cta:focus-visible{outline:3px solid #1e3a8a;outline-offset:3px}`;

/** Página autónoma: no depende de Qwik ni de la base para poder mostrarse. */
export function renderMaintenancePage(
  content: MaintenanceContent,
  { now = Date.now(), preview = false } = {},
): string {
  const returnTime = upcomingReturn(content, now);
  const parts = [
    `<img class="logo" src="/img/logo-enlace-en-salud.webp" alt="Enlace en Salud" height="56">`,
    `<h1>${escapeHtml(content.title)}</h1>`,
    `<p class="message">${escapeHtml(content.message)}</p>`,
  ];
  if (returnTime !== null) {
    parts.push(
      `<p class="return">Volvemos el ${escapeHtml(formatReturn(returnTime))}</p>`,
    );
  }
  if (content.ctaLabel && content.ctaUrl) {
    parts.push(
      `<div><a class="cta" href="${escapeHtml(content.ctaUrl)}" rel="noopener noreferrer">${escapeHtml(content.ctaLabel)}</a></div>`,
    );
  }
  const banner = preview
    ? `<div class="preview" role="note">Vista previa: esta página no cambia el estado del sitio.</div>\n`
    : "";

  return `<!DOCTYPE html>
<html lang="es-AR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#14dcff">
<title>${escapeHtml(content.title)} | Enlace en Salud</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${STYLES}
</style>
</head>
<body>
${banner}<main>
<div class="card">
${parts.join("\n")}
</div>
</main>
</body>
</html>`;
}

/** El 503 para visitantes: JSON en /api, la página en el resto. */
export function maintenanceResponse(
  content: MaintenanceContent,
  request: Request,
  now: number,
): Response {
  const isApi = new URL(request.url).pathname.startsWith("/api/");
  const body = isApi
    ? JSON.stringify({ error: "El sitio está en mantenimiento." })
    : renderMaintenancePage(content, { now });
  return new Response(request.method === "HEAD" ? null : body, {
    status: 503,
    headers: {
      "Content-Type": isApi
        ? "application/json; charset=utf-8"
        : "text/html; charset=utf-8",
      "Retry-After": String(retryAfterSeconds(content, now)),
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
