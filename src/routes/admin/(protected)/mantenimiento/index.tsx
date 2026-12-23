import { component$, useSignal } from "@builder.io/qwik";
import {
  Form,
  routeAction$,
  routeLoader$,
  type DocumentHead,
} from "@builder.io/qwik-city";
import {
  LIMITS,
  toLocalDateTime,
  validateContent,
  type MaintenanceField,
} from "~/lib/maintenance/config";
import {
  readMaintenanceConfig,
  saveMaintenanceContent,
  setMaintenanceEnabled,
} from "~/lib/maintenance/store";
import { getEnv } from "~/lib/platform";

// La sesión la exige el layout del panel, también para las acciones.
export const useMaintenance = routeLoader$(async (requestEvent) => {
  const config = await readMaintenanceConfig(getEnv(requestEvent).DB);
  return { ...config, returnAtLocal: toLocalDateTime(config.returnAt) };
});

export const useSetEnabled = routeAction$(async (data, requestEvent) => {
  if (data.enabled !== "on" && data.enabled !== "off") {
    return requestEvent.fail(400, { message: "Estado inválido." });
  }
  await setMaintenanceEnabled(getEnv(requestEvent).DB, data.enabled === "on");
  return { success: true };
});

export const useSaveContent = routeAction$(async (data, requestEvent) => {
  const result = validateContent(data);
  if (!result.ok) return requestEvent.fail(400, { errors: result.errors });
  await saveMaintenanceContent(getEnv(requestEvent).DB, result.content);
  return { success: true };
});

const INPUT =
  "w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2";
const LABEL = "block text-sm font-medium mb-1";
const CARD = "bg-white dark:bg-slate-900 rounded-2xl shadow-sm p-6";

export default component$(() => {
  const saved = useMaintenance();
  const setEnabled = useSetEnabled();
  const save = useSaveContent();
  const confirming = useSignal(false);

  const enabled = saved.value.enabled;
  const errors = save.value?.failed ? save.value.errors : undefined;
  /** Si el servidor rechazó el formulario, se conserva lo escrito. */
  const fieldValue = (
    field: MaintenanceField,
    current: string | null,
  ): string =>
    save.value?.failed
      ? String(save.formData?.get(field) ?? "")
      : (current ?? "");
  const describe = (field: MaintenanceField) =>
    errors?.[field]
      ? { "aria-invalid": true, "aria-describedby": `${field}-error` }
      : {};
  const errorOf = (field: MaintenanceField) =>
    errors?.[field] && (
      <p id={`${field}-error`} class="mt-2 text-sm font-medium text-red-700">
        {errors[field]}
      </p>
    );

  return (
    <div class="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 class="text-foreground text-2xl font-bold">Mantenimiento</h1>
        <p class="text-muted-foreground mt-1 text-sm">
          Apagá el sitio mientras hacés cambios. El panel sigue funcionando.
        </p>
      </div>

      {enabled && (
        <p
          role="status"
          class="rounded-xl bg-amber-100 px-5 py-4 text-sm font-medium text-amber-900 ring-1 ring-amber-300"
        >
          El sitio está en mantenimiento: los visitantes no lo ven. Con tu
          sesión iniciada lo seguís viendo normal, con un aviso arriba.
        </p>
      )}

      <section class={CARD}>
        <div class="flex items-center justify-between gap-6">
          <div>
            <h2 id="site-status" class="text-foreground text-lg font-bold">
              {enabled ? "En mantenimiento" : "Sitio activo"}
            </h2>
            <p class="text-muted-foreground mt-1 text-sm">
              {enabled
                ? "Volvé a encenderlo cuando termines."
                : "Todos pueden ver el sitio."}{" "}
              Un cambio puede tardar hasta 30 segundos en verse.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={!enabled}
            aria-labelledby="site-status"
            disabled={setEnabled.isRunning}
            onClick$={async () => {
              if (saved.value.enabled) {
                await setEnabled.submit({ enabled: "off" });
              } else {
                confirming.value = true;
              }
            }}
            class={[
              "focus-visible:ring-secondary relative h-10 w-[4.5rem] shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50",
              enabled ? "bg-amber-500" : "bg-green-600",
            ]}
          >
            <span
              class={[
                "absolute top-1 left-1 h-8 w-8 rounded-full bg-white shadow transition-transform",
                enabled ? "translate-x-0" : "translate-x-8",
              ]}
            />
          </button>
        </div>

        {setEnabled.value?.failed && (
          <p class="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {setEnabled.value.message}
          </p>
        )}

        {confirming.value && !enabled && (
          <div
            role="alertdialog"
            aria-labelledby="confirm-title"
            aria-describedby="confirm-text"
            class="mt-6 rounded-lg bg-amber-50 p-5 ring-1 ring-amber-200"
          >
            <h3 id="confirm-title" class="font-semibold text-amber-900">
              ¿Poner el sitio en mantenimiento?
            </h3>
            <p id="confirm-text" class="mt-1 text-sm text-amber-900">
              El sitio público va a dejar de verse.
            </p>
            <div class="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={setEnabled.isRunning}
                onClick$={async () => {
                  await setEnabled.submit({ enabled: "on" });
                  confirming.value = false;
                }}
                class="rounded-lg bg-amber-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                {setEnabled.isRunning
                  ? "Activando..."
                  : "Sí, poner en mantenimiento"}
              </button>
              <button
                type="button"
                onClick$={() => {
                  confirming.value = false;
                }}
                class="rounded-lg bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 ring-1 ring-slate-300 hover:bg-slate-50"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </section>

      <section class={CARD}>
        <h2 class="text-foreground text-lg font-bold">
          Qué ven los visitantes
        </h2>
        <p class="text-muted-foreground mt-1 text-sm">
          Guardar estos textos no activa el mantenimiento.
        </p>

        <Form action={save} class="mt-5 space-y-5">
          <div>
            <label for="title" class={LABEL}>
              Título
            </label>
            <input
              id="title"
              name="title"
              type="text"
              required
              maxLength={LIMITS.title}
              value={fieldValue("title", saved.value.title)}
              class={INPUT}
              {...describe("title")}
            />
            {errorOf("title")}
          </div>

          <div>
            <label for="message" class={LABEL}>
              Mensaje
            </label>
            <textarea
              id="message"
              name="message"
              rows={4}
              required
              maxLength={LIMITS.message}
              value={fieldValue("message", saved.value.message)}
              class={INPUT}
              {...describe("message")}
            />
            {errorOf("message")}
          </div>

          <div class="grid gap-5 sm:grid-cols-2">
            <div>
              <label for="ctaLabel" class={LABEL}>
                Texto del botón (opcional)
              </label>
              <input
                id="ctaLabel"
                name="ctaLabel"
                type="text"
                maxLength={LIMITS.ctaLabel}
                placeholder="Escribinos por WhatsApp"
                value={fieldValue("ctaLabel", saved.value.ctaLabel)}
                class={INPUT}
                {...describe("ctaLabel")}
              />
              {errorOf("ctaLabel")}
            </div>
            <div>
              <label for="ctaUrl" class={LABEL}>
                Enlace del botón (opcional)
              </label>
              <input
                id="ctaUrl"
                name="ctaUrl"
                type="text"
                inputMode="url"
                maxLength={LIMITS.ctaUrl}
                placeholder="https://, mailto: o wa.me/"
                value={fieldValue("ctaUrl", saved.value.ctaUrl)}
                class={INPUT}
                {...describe("ctaUrl")}
              />
              {errorOf("ctaUrl")}
            </div>
          </div>

          <div class="sm:max-w-xs">
            <label for="returnAt" class={LABEL}>
              Fecha de regreso (opcional, hora de Argentina)
            </label>
            <input
              id="returnAt"
              name="returnAt"
              type="datetime-local"
              value={fieldValue("returnAt", saved.value.returnAtLocal)}
              class={INPUT}
              {...describe("returnAt")}
            />
            {errorOf("returnAt")}
            <p class="text-muted-foreground mt-1 text-xs">
              Es solo informativa: el sitio no se enciende solo.
            </p>
          </div>

          <div aria-live="polite">
            {save.value?.success && !save.isRunning && (
              <p class="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                Cambios guardados.
              </p>
            )}
            {errors && (
              <p class="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                No se guardó. Revisá los campos marcados.
              </p>
            )}
          </div>

          <div class="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={save.isRunning}
              class="bg-primary text-primary-foreground rounded-lg px-5 py-2 font-semibold transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {save.isRunning ? "Guardando..." : "Guardar"}
            </button>
            <a
              href="/admin/mantenimiento/vista-previa/"
              target="_blank"
              rel="noopener noreferrer"
              class="text-foreground rounded-lg px-5 py-2 font-semibold ring-1 ring-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Vista previa
            </a>
            <span class="text-muted-foreground text-xs">
              La vista previa muestra lo último guardado.
            </span>
          </div>
        </Form>
      </section>
    </div>
  );
});

export const head: DocumentHead = {
  title: "Mantenimiento | Enlace en Salud",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
};
