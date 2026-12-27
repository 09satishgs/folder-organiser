import { ArrowUp, Folder, HardDrive, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api, joinPath, type FsEntry, type MountInfo } from "../api.ts";

interface Props {
  title: string;
  confirmLabel: string;
  initialPath: string;
  mounts: MountInfo[];
  onCancel: () => void;
  onConfirm: (dstDir: string) => void;
  busy?: boolean;
}

export function FolderPickerModal({
  title,
  confirmLabel,
  initialPath,
  mounts,
  onCancel,
  onConfirm,
  busy = false,
}: Props) {
  const [browsePath, setBrowsePath] = useState(initialPath);
  const [folders, setFolders] = useState<FsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .listDir(browsePath)
      .then((res) => {
        if (cancelled) return;
        setFolders(res.content.filter((e) => e.is_dir));
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Failed to load folder");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [browsePath]);

  const goUp = () => {
    if (browsePath === "/") return;
    const idx = browsePath.lastIndexOf("/");
    setBrowsePath(idx <= 0 ? "/" : browsePath.slice(0, idx));
  };

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3>{title}</h3>
          <button className="btn-ghost" onClick={onCancel} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="picker-path">{browsePath}</div>

        {mounts.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
            <button
              className="btn"
              style={{ padding: "4px 8px", fontSize: 12 }}
              onClick={() => setBrowsePath("/")}
            >
              <HardDrive size={12} /> /
            </button>
            {mounts.map((m) => (
              <button
                key={m.mount_path}
                className="btn"
                style={{ padding: "4px 8px", fontSize: 12 }}
                onClick={() => setBrowsePath(m.mount_path)}
              >
                <HardDrive size={12} /> {m.mount_path}
              </button>
            ))}
          </div>
        )}

        <div className="picker-list">
          {browsePath !== "/" && (
            <button className="picker-row" onClick={goUp}>
              <ArrowUp size={15} color="#929bb0" />
              <span>.. (Parent folder)</span>
            </button>
          )}
          {loading ? (
            <div style={{ padding: 16, color: "#929bb0", textAlign: "center" }}>Loading…</div>
          ) : error ? (
            <div style={{ padding: 16, color: "#ff8080", textAlign: "center" }}>{error}</div>
          ) : folders.length === 0 ? (
            <div style={{ padding: 16, color: "#929bb0", textAlign: "center" }}>
              No subfolders here
            </div>
          ) : (
            folders.map((folder) => (
              <button
                key={folder.name}
                className="picker-row"
                onClick={() => setBrowsePath(joinPath(browsePath, folder.name))}
              >
                <Folder size={15} color="#5b8cff" />
                <span>{folder.name}</span>
              </button>
            ))
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={() => onConfirm(browsePath)} disabled={busy}>
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
