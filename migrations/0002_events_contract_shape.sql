-- shipsite_events becomes the contract's shape (id TEXT, name, path, props
-- JSON text, occurred_at ISO, sid). The provider-shaped analytics table the
-- payment webhook wrote keeps its rows untouched, under its old shape, as
-- shipsite_events_legacy; nothing is copied or retagged.
ALTER TABLE shipsite_events RENAME TO shipsite_events_legacy;
CREATE TABLE shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT,
  props TEXT,
  occurred_at TEXT,
  sid TEXT
);
CREATE INDEX shipsite_events_name_idx ON shipsite_events (name, occurred_at);
