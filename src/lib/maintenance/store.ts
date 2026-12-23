import {
  DEFAULT_CONFIG,
  type MaintenanceConfig,
  type MaintenanceContent,
} from "./config.ts";

const CACHE_TTL_MS = 30_000;
const FAILURE_TTL_MS = 5_000;
const READ_TIMEOUT_MS = 2_000;

type Row = Omit<MaintenanceConfig, "enabled"> & { enabled: number };

/** Lee de la base, sin caché. Lanza si la lectura falla. */
export async function readMaintenanceConfig(
  db: D1Database,
): Promise<MaintenanceConfig> {
  const row = await db
    .prepare(
      "SELECT enabled, title, message, cta_label AS ctaLabel, cta_url AS ctaUrl, " +
        "return_at AS returnAt, updated_at AS updatedAt FROM maintenance_mode WHERE id = 1",
    )
    .first<Row>();
  return row ? { ...row, enabled: row.enabled === 1 } : DEFAULT_CONFIG;
}

let cached: { config: MaintenanceConfig; expiresAt: number } | null = null;

async function update(
  db: D1Database,
  assignments: string,
  values: (string | number | null)[],
): Promise<void> {
  const result = await db
    .prepare(
      `UPDATE maintenance_mode SET ${assignments}, updated_at = datetime('now') WHERE id = 1`,
    )
    .bind(...values)
    .run();
  if (!result.meta.changes) {
    throw new Error("maintenance_mode no tiene su registro");
  }
  // Sólo vale para esta instancia del Worker; las demás esperan a que venza la suya.
  cached = null;
}

/** Los textos y el interruptor se guardan por separado para que no se pisen. */
export const saveMaintenanceContent = (
  db: D1Database,
  content: MaintenanceContent,
) =>
  update(
    db,
    "title = ?, message = ?, cta_label = ?, cta_url = ?, return_at = ?",
    [
      content.title,
      content.message,
      content.ctaLabel,
      content.ctaUrl,
      content.returnAt,
    ],
  );

export const setMaintenanceEnabled = (db: D1Database, enabled: boolean) =>
  update(db, "enabled = ?", [enabled ? 1 : 0]);

async function readWithTimeout(db: D1Database): Promise<MaintenanceConfig> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      readMaintenanceConfig(db),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("la base no respondió a tiempo")),
          READ_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Para cada visita: caché corta y, si la base falla, el sitio sigue abierto. */
export async function getCachedMaintenanceConfig(
  db: D1Database,
  now: number = Date.now(),
): Promise<MaintenanceConfig> {
  if (cached && cached.expiresAt > now) return cached.config;
  try {
    const config = await readWithTimeout(db);
    cached = { config, expiresAt: now + CACHE_TTL_MS };
    return config;
  } catch (error) {
    console.error(
      "[mantenimiento] no se pudo leer la configuración, el sitio sigue abierto:",
      error,
    );
    cached = { config: DEFAULT_CONFIG, expiresAt: now + FAILURE_TTL_MS };
    return DEFAULT_CONFIG;
  }
}
