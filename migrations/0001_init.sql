-- The site's backend tables. Applied with
-- npx wrangler d1 migrations apply DB --env preview --remote and --env production.

CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  email TEXT,
  stripe_customer_id TEXT,
  created_at TEXT,
  expires_at TEXT
);

CREATE TABLE IF NOT EXISTS shipsite_auth_identities (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  provider TEXT,
  provider_id TEXT,
  email TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS shipsite_orders (
  id TEXT PRIMARY KEY,
  session_id TEXT,
  user_id TEXT,
  project_id TEXT,
  tier_id TEXT,
  period TEXT,
  amount_usd REAL,
  currency TEXT,
  status TEXT,
  merchant_reference TEXT,
  provider_order_id TEXT,
  created_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  event_id TEXT,
  provider TEXT,
  kind TEXT,
  order_id TEXT,
  tier_id TEXT,
  amount_usd REAL,
  payload TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  email TEXT,
  topic TEXT,
  message TEXT,
  status TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS shipsite_reviews (
  id TEXT PRIMARY KEY,
  text TEXT,
  status TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS shipsite_seen_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dedupe_key TEXT UNIQUE,
  event_id TEXT,
  created_at TEXT
);
