import { RotateCcw, Trash2, X } from "lucide-react";
import { formatDate, type HistoryBatch, type TransferTask } from "../api.ts";

interface TransfersDrawerProps {
  tasks: TransferTask[];
  onClose: () => void;
  onClearDone: () => void;
}

export function TransfersDrawer({ tasks, onClose, onClearDone }: TransfersDrawerProps) {
  const hasDone = tasks.some((t) => t.done);

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <h3>Transfers & Cross-Drive Tasks</h3>
          <div style={{ display: "flex", gap: 6 }}>
            {hasDone && (
              <button className="btn" style={{ padding: "4px 8px", fontSize: 12 }} onClick={onClearDone}>
                <Trash2 size={13} /> Clear done
              </button>
            )}
            <button className="btn-ghost" onClick={onClose} aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>
        <div className="drawer-body">
          {tasks.length === 0 ? (
            <div className="empty-state" style={{ padding: "32px 10px" }}>
              No active or recent background transfers.
            </div>
          ) : (
            tasks.map((task) => (
              <div key={`${task.kind}-${task.id}`} className="card">
                <div className="card-top">
                  <div className="card-title">{task.name}</div>
                  <span className="badge" style={{ background: task.done ? "#3fb97a" : "#5b8cff" }}>
                    {task.kind}
                  </span>
                </div>
                <div className="card-sub">
                  {task.done ? "Completed" : task.status || String(task.state)} •{" "}
                  {Math.round(task.progress)}%
                </div>
                {task.error && (
                  <div className="card-sub" style={{ color: "#ff8080" }}>
                    {task.error}
                  </div>
                )}
                {!task.done && (
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${Math.min(100, Math.max(0, task.progress))}%` }}
                    />
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

interface HistoryDrawerProps {
  batches: HistoryBatch[];
  onClose: () => void;
  onUndo: (batchId: number) => void;
  undoingId: number | null;
}

export function HistoryDrawer({ batches, onClose, onUndo, undoingId }: HistoryDrawerProps) {
  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <h3>Operation History</h3>
          <button className="btn-ghost" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="drawer-body">
          {batches.length === 0 ? (
            <div className="empty-state" style={{ padding: "32px 10px" }}>
              No operations recorded yet.
            </div>
          ) : (
            batches.map((batch) => {
              const canUndo =
                !batch.undone_at && batch.items.some((item) => item.can_undo);
              return (
                <div key={batch.id} className="card">
                  <div className="card-top">
                    <div>
                      <div className="card-title">{batch.summary || `Batch #${batch.id}`}</div>
                      <div className="card-sub">
                        {formatDate(batch.created_at)} • {batch.base_path}
                      </div>
                    </div>
                    {canUndo && (
                      <button
                        className="btn"
                        style={{ padding: "4px 8px", fontSize: 12 }}
                        onClick={() => onUndo(batch.id)}
                        disabled={undoingId === batch.id}
                      >
                        <RotateCcw size={13} />
                        {undoingId === batch.id ? "Undoing…" : "Undo"}
                      </button>
                    )}
                    {batch.undone_at && (
                      <span style={{ fontSize: 11, color: "#929bb0" }}>Undone</span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
