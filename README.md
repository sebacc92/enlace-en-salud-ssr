# Enlace en Salud

Sitio institucional construido con Qwik y desplegado en Cloudflare Workers + Workers Static Assets.

## Desarrollo

```shell
pnpm install
pnpm dev
```

`pnpm test` corre los tests del modo mantenimiento sobre una base en memoria.

Las credenciales locales de Workers van en `.dev.vars` (no se versiona). La clave pública de Turnstile se carga desde `.env.local` como `PUBLIC_TURNSTILE_SITE_KEY`.

## Build y deploy

```shell
pnpm build
pnpm deploy:cloudflare
```

La configuración de producción está en [`wrangler.jsonc`](wrangler.jsonc). El Worker usa:

- D1 (`enlace-en-salud-db`) para el contenido y la configuración.
- R2 (`enlace-en-salud-media`) para las imágenes del panel de administración.
- Workers Static Assets para los archivos generados del frontend.

## Migraciones D1

Para aplicar migraciones localmente:

```shell
pnpm exec wrangler d1 migrations apply enlace-en-salud-db --local
```

Para aplicar migraciones en producción:

```shell
pnpm exec wrangler d1 migrations apply enlace-en-salud-db --remote
```

El panel de administración está disponible en `/admin/` y requiere los secretos `ADMIN_USERNAME`, `ADMIN_PASSWORD` y `ADMIN_SESSION_SECRET`, además de `RESEND_API_KEY` y `TURNSTILE_SECRET_KEY`.

## Modo mantenimiento

Desde `/admin/mantenimiento/` se apaga y se enciende el sitio público. Apagado, las páginas, sus formularios y `sitemap.xml` responden 503 con `Retry-After`; el panel, el login, los assets, `/media` y `robots.txt` siguen abiertos, y con sesión del panel se ve el sitio con un aviso.

El control está en la entrada del Worker (`src/lib/maintenance/gate.ts`). Cada instancia guarda la configuración 30 segundos y, si D1 falla, el sitio sigue abierto. Requiere la migración `0004_maintenance_mode.sql` **antes** de publicar.
