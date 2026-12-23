/** Datos y validación del modo mantenimiento. Sin dependencias de Qwik ni de la base. */

export interface MaintenanceContent {
  title: string;
  message: string;
  ctaLabel: string | null;
  ctaUrl: string | null;
  /** Fecha ISO (UTC). */
  returnAt: string | null;
}

export interface MaintenanceConfig extends MaintenanceContent {
  enabled: boolean;
  /** Último cambio de los textos o del interruptor. Fecha ISO (UTC). */
  updatedAt: string | null;
}

export const DEFAULT_CONTENT: MaintenanceContent = {
  title: "Sitio en mantenimiento",
  message: "Estamos haciendo mejoras. Volvemos pronto.",
  ctaLabel: null,
  ctaUrl: null,
  returnAt: null,
};

export const DEFAULT_CONFIG: MaintenanceConfig = {
  ...DEFAULT_CONTENT,
  enabled: false,
  updatedAt: null,
};

export const LIMITS = { title: 120, message: 1000, ctaLabel: 60, ctaUrl: 500 };

export type MaintenanceField = keyof MaintenanceContent;
export type FieldErrors = Partial<Record<MaintenanceField, string>>;
export type ValidationResult =
  | { ok: true; content: MaintenanceContent }
  | { ok: false; errors: FieldErrors };

/** Argentina no tiene horario de verano: siempre es UTC-3. */
const ARGENTINA_OFFSET_MS = 3 * 60 * 60 * 1000;
const DEFAULT_RETRY_AFTER_SECONDS = 3600;

const text = (value: unknown): string =>
  typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";

/** Acepta http(s), mailto: y wa.me (con o sin https). Null si no es válida. */
export function normalizeCtaUrl(raw: string): string | null {
  const candidate = /^wa\.me\//i.test(raw) ? `https://${raw}` : raw;
  if (!/^(https?:\/\/|mailto:)/i.test(candidate)) return null;
  try {
    const url = new URL(candidate);
    if (url.protocol === "mailto:") {
      return /^[^\s@]+@[^\s@]+$/.test(url.pathname) ? url.href : null;
    }
    return url.href;
  } catch {
    return null;
  }
}

/** "2026-12-30T10:00" (hora de Argentina) → ISO en UTC. Null si no existe esa fecha. */
export function parseLocalDateTime(raw: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return null;
  const asUtc = Date.parse(`${raw}:00.000Z`);
  // Date.parse puede correr el 31/02 a marzo: se exige que vuelva a dar lo mismo.
  if (Number.isNaN(asUtc) || !new Date(asUtc).toISOString().startsWith(raw)) {
    return null;
  }
  return new Date(asUtc + ARGENTINA_OFFSET_MS).toISOString();
}

/** El inverso, para el valor del campo datetime-local. */
export function toLocalDateTime(iso: string | null): string {
  if (!iso) return "";
  return new Date(Date.parse(iso) - ARGENTINA_OFFSET_MS)
    .toISOString()
    .slice(0, 16);
}

export function validateContent(
  data: Record<string, unknown>,
  now: number = Date.now(),
): ValidationResult {
  const errors: FieldErrors = {};
  const title = text(data.title);
  const message = text(data.message);
  const ctaLabel = text(data.ctaLabel);
  const rawUrl = text(data.ctaUrl);
  const rawReturnAt = text(data.returnAt);

  if (!title) errors.title = "Ingresá un título.";
  else if (title.length > LIMITS.title)
    errors.title = `Máximo ${LIMITS.title} caracteres.`;

  if (!message) errors.message = "Ingresá un mensaje.";
  else if (message.length > LIMITS.message)
    errors.message = `Máximo ${LIMITS.message} caracteres.`;

  if (rawUrl && !ctaLabel) errors.ctaLabel = "Falta el texto del botón.";
  else if (ctaLabel.length > LIMITS.ctaLabel)
    errors.ctaLabel = `Máximo ${LIMITS.ctaLabel} caracteres.`;

  const ctaUrl = rawUrl ? normalizeCtaUrl(rawUrl) : null;
  if (ctaLabel && !rawUrl) errors.ctaUrl = "Falta el enlace del botón.";
  else if (rawUrl.length > LIMITS.ctaUrl)
    errors.ctaUrl = `Máximo ${LIMITS.ctaUrl} caracteres.`;
  else if (rawUrl && !ctaUrl)
    errors.ctaUrl = "Usá un enlace https://, mailto: o wa.me/.";

  const returnAt = rawReturnAt ? parseLocalDateTime(rawReturnAt) : null;
  if (rawReturnAt && !returnAt) errors.returnAt = "La fecha no es válida.";
  else if (returnAt && Date.parse(returnAt) <= now)
    errors.returnAt = "La fecha tiene que ser futura.";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    content: { title, message, ctaLabel: ctaLabel || null, ctaUrl, returnAt },
  };
}

/** La fecha de regreso, solo si todavía no pasó. */
export function upcomingReturn(
  content: Pick<MaintenanceContent, "returnAt">,
  now: number,
): number | null {
  const time = content.returnAt ? Date.parse(content.returnAt) : NaN;
  return time > now ? time : null;
}

export function retryAfterSeconds(
  content: Pick<MaintenanceContent, "returnAt">,
  now: number,
): number {
  const time = upcomingReturn(content, now);
  return time === null
    ? DEFAULT_RETRY_AFTER_SECONDS
    : Math.ceil((time - now) / 1000);
}
