import { pool } from "./db.js";
import { baseName, openlist, parentDir } from "./openlist.js";

export type OperationAction = "mkdir" | "rename" | "move" | "copy" | "delete";

export interface UndoPayload {
  type: "rename" | "move" | "remove_copy" | "remove_dir";
  path?: string;
  newName?: string;
  srcDir?: string;
  dstDir?: string;
  names?: string[];
  dir?: string;
}

export interface RecordedOperation {
  action: OperationAction;
  srcPath: string;
  dstPath?: string | null;
  status: "completed" | "failed";
  error?: string | null;
  undoPayload?: UndoPayload | null;
}

export interface OperationBatchRow {
  id: number;
  source: "manual" | "ai";
  summary: string | null;
  prompt: string | null;
  base_path: string;
  status: string;
  undone_at: string | null;
  created_at: string;
  items: Array<{
    id: number;
    action: OperationAction;
    src_path: string;
    dst_path: string | null;
    status: string;
    error: string | null;
    can_undo: boolean;
    executed_at: string;
  }>;
}

export async function recordBatch(params: {
  source: "manual" | "ai";
  summary: string;
  basePath: string;
  prompt?: string;
  items: RecordedOperation[];
}): Promise<number | null> {
  try {
    const hasFailure = params.items.some((i) => i.status === "failed");
    const allFailed = params.items.length > 0 && params.items.every((i) => i.status === "failed");
    const status = allFailed ? "failed" : hasFailure ? "partial" : "completed";

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const batchRes = await client.query<{ id: number }>(
        `INSERT INTO operation_batches (source, summary, prompt, base_path, status)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [params.source, params.summary, params.prompt ?? null, params.basePath, status]
      );
      const batchId = batchRes.rows[0].id;

      for (const item of params.items) {
        await client.query(
          `INSERT INTO operation_items (batch_id, action, src_path, dst_path, status, error, undo_payload)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            batchId,
            item.action,
            item.srcPath,
            item.dstPath ?? null,
            item.status,
            item.error ?? null,
            item.undoPayload ? JSON.stringify(item.undoPayload) : null,
          ]
        );
      }

      await client.query("COMMIT");
      return batchId;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error("Failed to record operation batch:", err);
    return null;
  }
}

export async function listBatches(limit = 50): Promise<OperationBatchRow[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  const batchesRes = await pool.query<{
    id: number;
    source: "manual" | "ai";
    summary: string | null;
    prompt: string | null;
    base_path: string;
    status: string;
    undone_at: string | null;
    created_at: string;
  }>(
    `SELECT id, source, summary, prompt, base_path, status, undone_at, created_at
     FROM operation_batches
     ORDER BY created_at DESC
     LIMIT $1`,
    [safeLimit]
  );

  if (batchesRes.rows.length === 0) return [];

  const batchIds = batchesRes.rows.map((b) => b.id);
  const itemsRes = await pool.query<{
    id: number;
    batch_id: number;
    action: OperationAction;
    src_path: string;
    dst_path: string | null;
    status: string;
    error: string | null;
    undo_payload: UndoPayload | null;
    executed_at: string;
  }>(
    `SELECT id, batch_id, action, src_path, dst_path, status, error, undo_payload, executed_at
     FROM operation_items
     WHERE batch_id = ANY($1::int[])
     ORDER BY id ASC`,
    [batchIds]
  );

  const byBatch = new Map<number, OperationBatchRow["items"]>();
  for (const item of itemsRes.rows) {
    const arr = byBatch.get(item.batch_id) ?? [];
    arr.push({
      id: item.id,
      action: item.action,
      src_path: item.src_path,
      dst_path: item.dst_path,
      status: item.status,
      error: item.error,
      can_undo: item.status === "completed" && item.undo_payload !== null,
      executed_at: item.executed_at,
    });
    byBatch.set(item.batch_id, arr);
  }

  return batchesRes.rows.map((b) => ({
    ...b,
    items: byBatch.get(b.id) ?? [],
  }));
}

export async function undoBatch(batchId: number): Promise<{
  ok: boolean;
  reverted: number;
  errors: string[];
}> {
  const batchRes = await pool.query<{ id: number; undone_at: string | null }>(
    `SELECT id, undone_at FROM operation_batches WHERE id = $1`,
    [batchId]
  );
  if (batchRes.rows.length === 0) {
    throw new Error("Batch not found");
  }
  if (batchRes.rows[0].undone_at) {
    throw new Error("Batch has already been undone");
  }

  const itemsRes = await pool.query<{
    id: number;
    action: OperationAction;
    src_path: string;
    dst_path: string | null;
    status: string;
    undo_payload: UndoPayload | null;
  }>(
    `SELECT id, action, src_path, dst_path, status, undo_payload
     FROM operation_items
     WHERE batch_id = $1 AND status = 'completed'
     ORDER BY id DESC`,
    [batchId]
  );

  let reverted = 0;
  const errors: string[] = [];

  for (const item of itemsRes.rows) {
    const payload = item.undo_payload;
    if (!payload) continue;

    try {
      switch (payload.type) {
        case "rename": {
          if (payload.path && payload.newName) {
            await openlist.rename(payload.path, payload.newName);
            reverted++;
          } else if (item.dst_path) {
            await openlist.rename(item.dst_path, baseName(item.src_path));
            reverted++;
          }
          break;
        }
        case "move": {
          if (payload.srcDir && payload.dstDir && payload.names?.length) {
            await openlist.move(payload.srcDir, payload.dstDir, payload.names);
            reverted++;
          }
          break;
        }
        case "remove_copy":
        case "remove_dir": {
          if (payload.dir && payload.names?.length) {
            await openlist.remove(payload.dir, payload.names);
            reverted++;
          } else if (item.dst_path) {
            await openlist.remove(parentDir(item.dst_path), [baseName(item.dst_path)]);
            reverted++;
          }
          break;
        }
      }
    } catch (err) {
      errors.push(
        `Failed to undo ${item.action} on ${item.src_path}: ${
          err instanceof Error ? err.message : "Unknown error"
        }`
      );
    }
  }

  if (reverted > 0 || errors.length === 0) {
    await pool.query(
      `UPDATE operation_batches SET status = $2, undone_at = NOW() WHERE id = $1`,
      [batchId, errors.length > 0 ? "partial_undo" : "undone"]
    );
  }

  return { ok: errors.length === 0, reverted, errors };
}
