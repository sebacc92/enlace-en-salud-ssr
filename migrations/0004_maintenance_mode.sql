-- Migration number: 0004

CREATE TABLE IF NOT EXISTS maintenance_mode (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  title TEXT NOT NULL DEFAULT 'Sitio en mantenimiento',
  message TEXT NOT NULL DEFAULT 'Estamos haciendo mejoras. Volvemos pronto.',
  cta_label TEXT,
  cta_url TEXT,
  return_at TEXT, -- ISO en UTC
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((cta_label IS NULL) = (cta_url IS NULL))
);

INSERT OR IGNORE INTO maintenance_mode (id) VALUES (1);
