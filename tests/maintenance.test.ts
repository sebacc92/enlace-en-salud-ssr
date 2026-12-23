import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, mock, test } from "node:test";
import { SESSION_COOKIE, createSessionToken } from "../src/lib/admin-auth.ts";
import {
  retryAfterSeconds,
  toLocalDateTime,
  validateContent,
} from "../src/lib/maintenance/config.ts";
import { withMaintenanceGate } from "../src/lib/maintenance/gate.ts";
import { renderMaintenancePage } from "../src/lib/maintenance/page.ts";
import {
  getCachedMaintenanceConfig,
  readMaintenanceConfig,
  saveMaintenanceContent,
  setMaintenanceEnabled,
} from "../src/lib/maintenance/store.ts";

const NOW = Date.parse("2026-12-20T12:00:00.000Z");
const sqlite = new DatabaseSync(":memory:");
sqlite.exec(
  readFileSync(
    new URL("../migrations/0004_maintenance_mode.sql", import.meta.url),
    "utf8",
  ),
);

/** Lo que usa el store de la API de D1, sobre SQLite en memoria. */
const db = {
  prepare(sql: string) {
    let values: (string | number | null)[] = [];
    const statement = {
      bind(...args: (string | number | null)[]) {
        values = args;
        return statement;
      },
      first: async () => {
        const row = sqlite.prepare(sql).get(...values);
        return row ? { ...row } : null;
      },
      run: async () => ({
        meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) },
      }),
    };
    return statement;
  },
} as unknown as D1Database;

const env = {
  DB: db,
  ADMIN_SESSION_SECRET: "secreto-sintetico-solo-para-los-tests",
};
const content = {
  title: "Obras",
  message: "Volvemos pronto",
  ctaLabel: null,
  ctaUrl: null,
  returnAt: null,
};
const session = await createSessionToken(env.ADMIN_SESSION_SECRET);

const visit = (pathname: string, cookie?: string, method = "GET") =>
  withMaintenanceGate(
    new Request(`https://test.invalid${pathname}`, {
      method,
      headers: cookie ? { Cookie: `otra=1; ${SESSION_COOKIE}=${cookie}` } : {},
    }),
    env,
    () =>
      new Response("<html><body><p>sitio</p></body></html>", {
        headers: {
          "Content-Type": "text/html",
          "Cache-Control": "public, max-age=5",
        },
      }),
  );

beforeEach(async () => {
  sqlite.exec(
    "DELETE FROM maintenance_mode; INSERT INTO maintenance_mode (id) VALUES (1)",
  );
  await setMaintenanceEnabled(db, true);
});

test("la validación acepta lo mínimo y normaliza los opcionales", () => {
  assert.equal(validateContent(content, NOW).ok, true);
  const result = validateContent(
    {
      title: "  Obras ",
      message: "uno\r\ndos",
      ctaLabel: "WhatsApp",
      ctaUrl: "wa.me/5490000000000",
      returnAt: "2026-12-30T10:00",
    },
    NOW,
  );
  assert.ok(result.ok);
  assert.deepEqual(result.content, {
    title: "Obras",
    message: "uno\ndos",
    ctaLabel: "WhatsApp",
    ctaUrl: "https://wa.me/5490000000000",
    returnAt: "2026-12-30T13:00:00.000Z",
  });
  assert.equal(toLocalDateTime(result.content.returnAt), "2026-12-30T10:00");
});

test("la validación rechaza cada campo inválido", () => {
  const cases: [Record<string, unknown>, string[]][] = [
    [{ title: "  " }, ["title"]],
    [{ title: "x".repeat(121) }, ["title"]],
    [{ message: undefined }, ["message"]],
    [{ ctaLabel: "Ver" }, ["ctaUrl"]],
    [{ ctaUrl: "https://test.invalid" }, ["ctaLabel"]],
    [{ ctaLabel: "Ver", ctaUrl: "javascript:alert(1)" }, ["ctaUrl"]],
    [{ ctaLabel: "Ver", ctaUrl: "/admin" }, ["ctaUrl"]],
    [{ ctaLabel: "Ver", ctaUrl: "mailto:" }, ["ctaUrl"]],
    [{ returnAt: "mañana" }, ["returnAt"]],
    [{ returnAt: "2027-02-31T10:00" }, ["returnAt"]],
    [{ returnAt: "2026-12-20T08:59" }, ["returnAt"]],
  ];
  for (const [data, expected] of cases) {
    const result = validateContent({ ...content, ...data }, NOW);
    assert.ok(!result.ok, JSON.stringify(data));
    assert.deepEqual(Object.keys(result.errors), expected);
  }
});

test("Retry-After sigue la fecha de regreso; si no hay o ya pasó, una hora", () => {
  const seconds = (returnAt: string | null) =>
    retryAfterSeconds({ returnAt }, NOW);
  assert.equal(seconds("2026-12-20T12:10:00.000Z"), 600);
  assert.equal(seconds("2026-12-20T11:00:00.000Z"), 3600);
  assert.equal(seconds(null), 3600);
});

test("la página escapa los textos y oculta una fecha que ya pasó", () => {
  const unsafe = {
    title: "<script>x</script>",
    message: 'a "b" & <i>',
    ctaLabel: "<u>Ver</u>",
    ctaUrl: "https://test.invalid/?a=1&b='2'",
    returnAt: "2026-12-30T13:00:00.000Z",
  };
  const html = renderMaintenancePage(unsafe, { now: NOW });
  assert.doesNotMatch(html, /<script|<i>|<u>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /Volvemos el miércoles, 30 de diciembre a las 10:00/);
  const later = Date.parse("2027-01-01T00:00:00.000Z");
  assert.doesNotMatch(
    renderMaintenancePage(unsafe, { now: later }),
    /Volvemos el/,
  );
});

test("recién aplicada la migración, el modo está apagado", async () => {
  sqlite.exec(
    "DELETE FROM maintenance_mode; INSERT INTO maintenance_mode (id) VALUES (1)",
  );
  const config = await readMaintenanceConfig(db);
  assert.equal(config.enabled, false);
  assert.equal(config.title, "Sitio en mantenimiento");
});

test("los textos y el interruptor se guardan sin pisarse", async () => {
  await saveMaintenanceContent(db, content);
  await setMaintenanceEnabled(db, false);
  const off = await readMaintenanceConfig(db);
  assert.equal(off.enabled, false);
  assert.equal(off.title, "Obras");
  await setMaintenanceEnabled(db, true);
  await saveMaintenanceContent(db, { ...content, title: "Otro" });
  const on = await readMaintenanceConfig(db);
  assert.equal(on.enabled, true);
  assert.equal(on.title, "Otro");
  assert.ok(on.updatedAt);
});

test("las rutas públicas responden 503 con el modo activo", async () => {
  await saveMaintenanceContent(db, content);
  for (const pathname of [
    "/",
    "/q-data.json",
    "/area-cardioasistida/",
    "/sitemap.xml",
    "/no-existe/",
  ]) {
    const response = await visit(pathname);
    assert.equal(response.status, 503, pathname);
    assert.equal(response.headers.get("Retry-After"), "3600", pathname);
    assert.equal(response.headers.get("Cache-Control"), "no-store", pathname);
    assert.match(await response.text(), /<h1>Obras<\/h1>/);
  }
  assert.equal((await visit("/", undefined, "POST")).status, 503);
  assert.equal(await (await visit("/", undefined, "HEAD")).text(), "");
});

test("el panel, el login, los assets y robots.txt nunca se bloquean", async () => {
  for (const pathname of [
    "/admin",
    "/admin/",
    "/admin/login/",
    "/admin/login/q-data.json",
    "/build/q-abc.js",
    "/assets/abc.css",
    "/media/logo.png",
    "/img/logo-enlace-en-salud.webp",
    "/~partytown/partytown.js",
    "/robots.txt",
    "/favicon.svg",
    "/manifest.json",
  ]) {
    assert.equal((await visit(pathname)).status, 200, pathname);
  }
});

test("solo una sesión válida ve el sitio, con el aviso", async () => {
  const response = await visit("/", session);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.match(await response.text(), /Modo mantenimiento activo/);

  const [expires, signature] = session.split(".");
  for (const forged of [
    "1",
    `${Number(expires) + 1}.${signature}`,
    `1.${signature}`,
    `${expires}.${signature.slice(0, -4)}AAAA`,
  ]) {
    assert.equal((await visit("/", forged)).status, 503, forged);
  }
});

test("con el modo apagado la respuesta no cambia", async () => {
  await setMaintenanceEnabled(db, false);
  const response = await visit("/", session);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "public, max-age=5");
  assert.doesNotMatch(await response.text(), /Modo mantenimiento activo/);
});

test("si la lectura falla, el sitio sigue abierto y queda en el log", async () => {
  const log = mock.method(console, "error", () => undefined);
  sqlite.exec("ALTER TABLE maintenance_mode RENAME TO fuera");
  try {
    assert.equal((await visit("/")).status, 200);
    assert.equal(log.mock.callCount(), 1);
    assert.match(
      String(log.mock.calls[0].arguments[0]),
      /el sitio sigue abierto/,
    );
  } finally {
    log.mock.restore();
    sqlite.exec("ALTER TABLE fuera RENAME TO maintenance_mode");
  }
});

test("la configuración se guarda 30 segundos en memoria", async () => {
  const enabledAt = async (now: number) =>
    (await getCachedMaintenanceConfig(db, now)).enabled;
  assert.equal(await enabledAt(NOW), true);
  // Otra instancia del Worker apaga el modo: se escribe sin pasar por el store.
  sqlite.exec("UPDATE maintenance_mode SET enabled = 0");
  assert.equal(await enabledAt(NOW + 29_999), true);
  assert.equal(await enabledAt(NOW + 30_000), false);
});
