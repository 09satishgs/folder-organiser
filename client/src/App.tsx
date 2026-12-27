import {
  Activity,
  ArrowLeftRight,
  ChevronRight,
  Copy,
  File,
  Folder,
  FolderInput,
  FolderPlus,
  HardDrive,
  History,
  Home,
  Pencil,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  formatBytes,
  formatDate,
  joinPath,
  type FsEntry,
  type HistoryBatch,
  type MountInfo,
  type TransferTask,
} from "./api.ts";
import { HistoryDrawer, TransfersDrawer } from "./components/Drawers.tsx";
import { FolderPickerModal } from "./components/FolderPickerModal.tsx";

type SortKey = "name" | "size" | "modified";

export default function App() {
  const [mounts, setMounts] = useState<MountInfo[]>([]);
  const [currentPath, setCurrentPath] = useState("/");
  const [entries, setEntries] = useState<FsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortAsc, setSortAsc] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Modals
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renameTarget, setRenameTarget] = useState<FsEntry | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [transferModal, setTransferModal] = useState<{
    mode: "move" | "copy";
    names: string[];
  } | null>(null);
  const [deleteNames, setDeleteNames] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);

  // Drawers
  const [showTransfers, setShowTransfers] = useState(false);
  const [tasks, setTasks] = useState<TransferTask[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<HistoryBatch[]>([]);
  const [undoingId, setUndoingId] = useState<number | null>(null);

  // Floating AI overlay prompt trigger (ready for Phase 5 wiring)
  const [showAiOverlay, setShowAiOverlay] = useState(false);
  const [aiPrompt, setAiPrompt] = useState("");
  const [aiNotice, setAiNotice] = useState<string | null>(null);

  const loadMounts = useCallback(async () => {
    try {
      const res = await api.getMounts();
      setMounts(res.mounts);
    } catch {
      // Mount list is secondary; directory load surfaces the primary error.
    }
  }, []);

  const loadDir = useCallback(async (path: string, refresh = false) => {
    setLoading(true);
    setError(null);
    setSelected(new Set());
    try {
      const res = await api.listDir(path, refresh);
      setEntries(res.content);
      setCurrentPath(res.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load directory");
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTasks = useCallback(async () => {
    try {
      const res = await api.getTasks();
      setTasks(res.tasks);
    } catch {
      // ignore background polling error
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const res = await api.getHistory();
      setHistory(res.batches);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load history");
    }
  }, []);

  useEffect(() => {
    loadMounts();
    loadDir("/");
    loadTasks();
  }, [loadMounts, loadDir, loadTasks]);

  // Poll tasks automatically when drawer is open or active tasks exist
  const activeTaskCount = tasks.filter((t) => !t.done).length;
  const prevActiveTaskCountRef = useRef(0);
  useEffect(() => {
    if (prevActiveTaskCountRef.current === 0 && activeTaskCount > 0) {
      setShowTransfers(true);
    }
    prevActiveTaskCountRef.current = activeTaskCount;
  }, [activeTaskCount]);

  useEffect(() => {
    if (!showTransfers && activeTaskCount === 0) return;
    const timer = window.setInterval(loadTasks, 2500);
    return () => window.clearInterval(timer);
  }, [showTransfers, activeTaskCount, loadTasks]);

  const breadcrumbs = useMemo(() => {
    if (currentPath === "/") return [];
    const parts = currentPath.split("/").filter(Boolean);
    return parts.map((label, idx) => ({
      label,
      path: "/" + parts.slice(0, idx + 1).join("/"),
    }));
  }, [currentPath]);

  const visibleEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? entries.filter((e) => e.name.toLowerCase().includes(q))
      : entries;

    return [...filtered].sort((a, b) => {
      if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;
      let cmp = 0;
      if (sortKey === "name") {
        cmp = a.name.localeCompare(b.name, undefined, { numeric: true });
      } else if (sortKey === "size") {
        cmp = (a.size || 0) - (b.size || 0);
      } else {
        cmp = new Date(a.modified || 0).getTime() - new Date(b.modified || 0).getTime();
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [entries, search, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const toggleSelect = (name: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const allSelected =
    visibleEntries.length > 0 && visibleEntries.every((e) => selected.has(e.name));

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(visibleEntries.map((e) => e.name)));
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setBusy(true);
    try {
      await api.mkdir(currentPath, trimmed);
      setShowNewFolder(false);
      setNewFolderName("");
      await loadDir(currentPath, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create folder");
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    setBusy(true);
    try {
      await api.rename(joinPath(currentPath, renameTarget.name), renameValue.trim());
      setRenameTarget(null);
      setRenameValue("");
      await loadDir(currentPath, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename item");
    } finally {
      setBusy(false);
    }
  };

  const handleTransferConfirm = async (dstDir: string) => {
    if (!transferModal) return;
    setBusy(true);
    try {
      if (transferModal.mode === "move") {
        await api.move(currentPath, dstDir, transferModal.names);
      } else {
        await api.copy(currentPath, dstDir, transferModal.names);
      }
      setTransferModal(null);
      await Promise.all([loadDir(currentPath, true), loadTasks()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${transferModal.mode}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteNames || deleteNames.length === 0) return;
    setBusy(true);
    try {
      await api.remove(currentPath, deleteNames);
      setDeleteNames(null);
      await loadDir(currentPath, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete item(s)");
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async (batchId: number) => {
    setUndoingId(batchId);
    try {
      const res = await api.undoBatch(batchId);
      if (res.errors.length > 0) {
        setError(res.errors.join("; "));
      }
      await Promise.all([loadHistory(), loadDir(currentPath, true)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to undo batch");
    } finally {
      setUndoingId(null);
    }
  };

  const handleAiSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiPrompt.trim()) return;
    setAiNotice(
      `Captured prompt for "${currentPath}". MCP server & Mac Mini LLM agent wiring comes in Phase 4–5.`
    );
  };

  return (
    <div className="app-shell">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <HardDrive size={20} className="brand-icon" />
          <span>Folder Organiser</span>
        </div>

        <div>
          <div className="sidebar-section-label">Mounts & Drives</div>
          <nav className="mount-list">
            <button
              className={`mount-item ${currentPath === "/" ? "active" : ""}`}
              onClick={() => loadDir("/")}
            >
              <Home size={16} />
              <div className="mount-meta">
                <span className="mount-name">All Mounts (/)</span>
                <span className="mount-driver">OpenList root</span>
              </div>
            </button>
            {mounts.map((m) => (
              <button
                key={m.mount_path}
                className={`mount-item ${currentPath === m.mount_path ? "active" : ""}`}
                onClick={() => loadDir(m.mount_path)}
              >
                <HardDrive size={16} />
                <div className="mount-meta">
                  <span className="mount-name">{m.mount_path}</span>
                  <span className="mount-driver">{m.driver}</span>
                </div>
              </button>
            ))}
          </nav>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main">
        <header className="topbar">
          <div className="breadcrumbs" aria-label="Breadcrumb">
            <button
              className={`crumb ${currentPath === "/" ? "current" : ""}`}
              onClick={() => loadDir("/")}
            >
              <Home size={14} />
              <span>/</span>
            </button>
            {breadcrumbs.map((crumb, idx) => (
              <span key={crumb.path} style={{ display: "inline-flex", alignItems: "center" }}>
                <ChevronRight size={14} className="crumb-sep" />
                <button
                  className={`crumb ${idx === breadcrumbs.length - 1 ? "current" : ""}`}
                  onClick={() => loadDir(crumb.path)}
                >
                  {crumb.label}
                </button>
              </span>
            ))}
          </div>

          <div className="topbar-actions">
            <div className="search-box">
              <Search size={14} color="#929bb0" />
              <input
                placeholder="Filter current folder…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button className="btn" onClick={() => setShowNewFolder(true)}>
              <FolderPlus size={15} />
              <span className="hide-sm">New Folder</span>
            </button>
            <button
              className="btn"
              onClick={() => {
                loadTasks();
                setShowTransfers(true);
              }}
            >
              <Activity size={15} />
              <span className="hide-sm">Transfers</span>
              {activeTaskCount > 0 && <span className="badge">{activeTaskCount}</span>}
            </button>
            <button
              className="btn"
              onClick={() => {
                loadHistory();
                setShowHistory(true);
              }}
            >
              <History size={15} />
              <span className="hide-sm">History</span>
            </button>
            <button
              className="btn-ghost"
              onClick={() => {
                loadMounts();
                loadDir(currentPath, true);
              }}
              title="Refresh"
              aria-label="Refresh"
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </header>

        {selected.size > 0 && (
          <div className="selection-bar">
            <span>
              <strong>{selected.size}</strong> selected
            </span>
            <div className="selection-actions">
              <button
                className="btn"
                onClick={() => setTransferModal({ mode: "move", names: Array.from(selected) })}
              >
                <FolderInput size={14} /> Move
              </button>
              <button
                className="btn"
                onClick={() => setTransferModal({ mode: "copy", names: Array.from(selected) })}
              >
                <Copy size={14} /> Copy
              </button>
              <button
                className="btn btn-danger"
                onClick={() => setDeleteNames(Array.from(selected))}
              >
                <Trash2 size={14} /> Delete
              </button>
              <button className="btn-ghost" onClick={() => setSelected(new Set())}>
                Clear
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="banner error">
            <span>{error}</span>
            <button className="btn-ghost" onClick={() => setError(null)} aria-label="Dismiss">
              <X size={15} />
            </button>
          </div>
        )}

        <div className="content-area">
          {loading ? (
            <div className="empty-state">Loading directory…</div>
          ) : visibleEntries.length === 0 ? (
            <div className="empty-state">
              {search ? "No items match your filter." : "This folder is empty."}
            </div>
          ) : (
            <table className="file-table">
              <thead>
                <tr>
                  <th style={{ width: 34 }}>
                    <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
                  </th>
                  <th className="sortable" onClick={() => toggleSort("name")}>
                    Name {sortKey === "name" ? (sortAsc ? "▲" : "▼") : ""}
                  </th>
                  <th className="sortable hide-sm" style={{ width: 120 }} onClick={() => toggleSort("size")}>
                    Size {sortKey === "size" ? (sortAsc ? "▲" : "▼") : ""}
                  </th>
                  <th
                    className="sortable hide-sm"
                    style={{ width: 185 }}
                    onClick={() => toggleSort("modified")}
                  >
                    Modified {sortKey === "modified" ? (sortAsc ? "▲" : "▼") : ""}
                  </th>
                  <th style={{ width: 132, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleEntries.map((entry) => {
                  const isSelected = selected.has(entry.name);
                  return (
                    <tr
                      key={entry.name}
                      className={`file-row ${isSelected ? "selected" : ""}`}
                    >
                      <td>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(entry.name)}
                        />
                      </td>
                      <td>
                        <div className="name-cell">
                          {entry.is_dir ? (
                            <Folder size={17} color="#5b8cff" style={{ flexShrink: 0 }} />
                          ) : (
                            <File size={17} color="#929bb0" style={{ flexShrink: 0 }} />
                          )}
                          <button
                            className={`name-btn ${entry.is_dir ? "is-dir" : ""}`}
                            onClick={() => {
                              if (entry.is_dir) loadDir(joinPath(currentPath, entry.name));
                            }}
                          >
                            {entry.name}
                          </button>
                        </div>
                      </td>
                      <td className="hide-sm" style={{ color: "#929bb0" }}>
                        {entry.is_dir ? "Folder" : formatBytes(entry.size)}
                      </td>
                      <td className="hide-sm" style={{ color: "#929bb0" }}>
                        {formatDate(entry.modified)}
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            className="btn-ghost"
                            title="Rename"
                            onClick={() => {
                              setRenameTarget(entry);
                              setRenameValue(entry.name);
                            }}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            className="btn-ghost"
                            title="Move"
                            onClick={() =>
                              setTransferModal({ mode: "move", names: [entry.name] })
                            }
                          >
                            <FolderInput size={15} />
                          </button>
                          <button
                            className="btn-ghost"
                            title="Copy"
                            onClick={() =>
                              setTransferModal({ mode: "copy", names: [entry.name] })
                            }
                          >
                            <Copy size={15} />
                          </button>
                          <button
                            className="btn-ghost"
                            title="Delete"
                            onClick={() => setDeleteNames([entry.name])}
                          >
                            <Trash2 size={15} color="#ff8080" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </main>

      {/* New Folder Modal */}
      {showNewFolder && (
        <div className="modal-backdrop" onClick={() => setShowNewFolder(false)}>
          <form
            className="modal"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateFolder}
          >
            <h3>New Folder</h3>
            <p>Create inside <code>{currentPath}</code></p>
            <input
              autoFocus
              className="modal-input"
              placeholder="Folder name"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
            />
            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setShowNewFolder(false)}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !newFolderName.trim()}
              >
                {busy ? "Creating…" : "Create"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div className="modal-backdrop" onClick={() => setRenameTarget(null)}>
          <form className="modal" onClick={(e) => e.stopPropagation()} onSubmit={handleRename}>
            <h3>Rename</h3>
            <input
              autoFocus
              className="modal-input"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
            />
            <div className="modal-footer">
              <button type="button" className="btn" onClick={() => setRenameTarget(null)}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !renameValue.trim()}
              >
                {busy ? "Renaming…" : "Rename"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Move / Copy Cross-Drive Folder Picker */}
      {transferModal && (
        <FolderPickerModal
          title={
            transferModal.mode === "move"
              ? `Move ${transferModal.names.length} item(s) to…`
              : `Copy ${transferModal.names.length} item(s) to…`
          }
          confirmLabel={transferModal.mode === "move" ? "Move Here" : "Copy Here"}
          initialPath={currentPath}
          mounts={mounts}
          onCancel={() => setTransferModal(null)}
          onConfirm={handleTransferConfirm}
          busy={busy}
        />
      )}

      {/* Delete Confirm Modal */}
      {deleteNames && (
        <div className="modal-backdrop" onClick={() => setDeleteNames(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Delete {deleteNames.length} item(s)?</h3>
            <p>
              This permanently removes{" "}
              <strong>{deleteNames.slice(0, 3).join(", ")}</strong>
              {deleteNames.length > 3 ? ` and ${deleteNames.length - 3} more` : ""} from{" "}
              <code>{currentPath}</code>. Delete operations cannot be undone.
            </p>
            <div className="modal-footer">
              <button className="btn" onClick={() => setDeleteNames(null)} disabled={busy}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={handleDeleteConfirm} disabled={busy}>
                {busy ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Drawers */}
      {showTransfers && (
        <TransfersDrawer
          tasks={tasks}
          onClose={() => setShowTransfers(false)}
          onClearDone={async () => {
            await api.clearDoneTasks();
            await loadTasks();
          }}
        />
      )}

      {showHistory && (
        <HistoryDrawer
          batches={history}
          onClose={() => setShowHistory(false)}
          onUndo={handleUndo}
          undoingId={undoingId}
        />
      )}

      {/* Subtle Floating AI Overlay Trigger (Phase 5 ready) */}
      {showAiOverlay && (
        <form className="ai-popover" onSubmit={handleAiSubmit}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Sparkles size={15} color="#7c9eff" /> AI Organise
            </strong>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setShowAiOverlay(false);
                setAiNotice(null);
              }}
              aria-label="Close AI overlay"
            >
              <X size={16} />
            </button>
          </div>
          <div style={{ marginTop: 8 }}>
            <span className="path-pill">Context: {currentPath}</span>
          </div>
          <textarea
            placeholder="e.g. Clean up movie filenames and group by year..."
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
          />
          {aiNotice && (
            <div style={{ fontSize: 12, color: "#929bb0", marginBottom: 10 }}>{aiNotice}</div>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
            <button type="submit" className="btn btn-primary" disabled={!aiPrompt.trim()}>
              Preview Plan
            </button>
          </div>
        </form>
      )}

      <button
        className="ai-fab"
        onClick={() => setShowAiOverlay((v) => !v)}
        title="Open AI Organiser overlay"
      >
        <Sparkles size={16} />
        <span>AI</span>
      </button>

      <a
        className="dashboard-switch-fab"
        href={`${window.location.protocol}//${window.location.hostname}/`}
        title="Switch App (Dashboard)"
        aria-label="Switch App (Dashboard)"
      >
        <ArrowLeftRight size={22} />
      </a>
    </div>
  );
}
