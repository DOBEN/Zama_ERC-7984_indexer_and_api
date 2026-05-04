import postgres from "postgres";
import { config } from "./config.js";

let _sql: postgres.Sql | null = null;

export function getDb(url?: string): postgres.Sql {
  if (!_sql) {
    _sql = postgres(url ?? config.DATABASE_URL, {
      max: 10,
      idle_timeout: 30,
      connect_timeout: 10,
      onnotice: () => {}, // suppress IF NOT EXISTS notices during migrate()
    });
  }
  return _sql;
}

export async function closeDb(): Promise<void> {
  if (_sql) {
    await _sql.end();
    _sql = null;
  }
}

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS transfers (
  id             BIGSERIAL PRIMARY KEY,
  tx_hash        TEXT        NOT NULL,
  log_index      INT         NOT NULL,
  block_number   BIGINT      NOT NULL,
  event_type     TEXT        NOT NULL,
  from_address   TEXT,
  to_address     TEXT,
  encrypted_handle TEXT,
  cleartext_amount NUMERIC,
  decrypt_status TEXT        NOT NULL DEFAULT 'pending',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tx_hash, log_index)
);

CREATE INDEX IF NOT EXISTS idx_transfers_from    ON transfers (from_address);
CREATE INDEX IF NOT EXISTS idx_transfers_to      ON transfers (to_address);
CREATE INDEX IF NOT EXISTS idx_transfers_block   ON transfers (block_number);
CREATE INDEX IF NOT EXISTS idx_transfers_pending ON transfers (encrypted_handle)
  WHERE decrypt_status = 'pending';

CREATE TABLE IF NOT EXISTS indexer_state (
  singleton_key      INT  PRIMARY KEY DEFAULT 1,
  last_indexed_block BIGINT NOT NULL  DEFAULT 0,
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO indexer_state (singleton_key, last_indexed_block)
VALUES (1, 0)
ON CONFLICT DO NOTHING;
`;

export async function migrate(url?: string): Promise<void> {
  const sql = getDb(url);
  await sql.unsafe(SCHEMA);
}
