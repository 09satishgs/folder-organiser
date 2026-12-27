import pg from "pg";
import { config } from "./config.js";

const { Pool } = pg;

export const pool = new Pool({
  connectionString: config.databaseUrl,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

export async function initDatabase(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS operation_batches (
      id SERIAL PRIMARY KEY,
      source VARCHAR(20) NOT NULL DEFAULT 'manual',
      summary TEXT,
      prompt TEXT,
      base_path TEXT NOT NULL DEFAULT '/',
      status VARCHAR(20) NOT NULL DEFAULT 'completed',
      undone_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS operation_items (
      id SERIAL PRIMARY KEY,
      batch_id INTEGER NOT NULL REFERENCES operation_batches(id) ON DELETE CASCADE,
      action VARCHAR(20) NOT NULL,
      src_path TEXT NOT NULL,
      dst_path TEXT,
      status VARCHAR(20) NOT NULL DEFAULT 'completed',
      error TEXT,
      undo_payload JSONB,
      executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_operation_batches_created_at
      ON operation_batches (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_operation_items_batch_id
      ON operation_items (batch_id);
  `);
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
