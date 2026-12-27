export interface FsEntry {
  name: string;
  size: number;
  is_dir: boolean;
  modified: string;
  created?: string;
  type: number;
}

export interface MountInfo {
  mount_path: string;
  driver: string;
  status?: string;
  remark?: string;
  root_folder_path?: string;
}

export interface TransferTask {
  id: string;
  name: string;
  state: string | number;
  status?: string;
  progress: number;
  error?: string;
  kind: "copy" | "move";
  done: boolean;
}

export interface HistoryBatch {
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
    action: string;
    src_path: string;
    dst_path: string | null;
    status: string;
    error: string | null;
    can_undo: boolean;
  }>;
}

function getApiBase(): string {
  const path = window.location.pathname;
  if (path.startsWith("/api/organiser")) {
    return "/api/organiser/api";
  }
  return "/api";
}

const API_BASE = getApiBase();

async function request<T>(endpoint: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getMounts: () => request<{ mounts: MountInfo[] }>("/mounts"),

  listDir: (path: string, refresh = false) =>
    request<{ path: string; content: FsEntry[]; total: number; provider: string }>(
      `/fs/list?path=${encodeURIComponent(path)}&refresh=${refresh ? "true" : "false"}`
    ),

  mkdir: (parent: string, name: string) =>
    request<{ ok: boolean; path: string }>("/fs/mkdir", {
      method: "POST",
      body: JSON.stringify({ parent, name }),
    }),

  rename: (path: string, newName: string) =>
    request<{ ok: boolean; srcPath: string; dstPath: string }>("/fs/rename", {
      method: "POST",
      body: JSON.stringify({ path, newName }),
    }),

  move: (srcDir: string, dstDir: string, names: string[]) =>
    request<{ ok: boolean }>("/fs/move", {
      method: "POST",
      body: JSON.stringify({ srcDir, dstDir, names }),
    }),

  copy: (srcDir: string, dstDir: string, names: string[]) =>
    request<{ ok: boolean }>("/fs/copy", {
      method: "POST",
      body: JSON.stringify({ srcDir, dstDir, names }),
    }),

  remove: (dir: string, names: string[]) =>
    request<{ ok: boolean }>("/fs/delete", {
      method: "POST",
      body: JSON.stringify({ dir, names }),
    }),

  getTasks: () => request<{ tasks: TransferTask[] }>("/tasks"),

  clearDoneTasks: () =>
    request<{ ok: boolean }>("/tasks/clear", {
      method: "POST",
      body: JSON.stringify({ kind: "all" }),
    }),

  getHistory: () => request<{ batches: HistoryBatch[] }>("/history"),

  undoBatch: (id: number) =>
    request<{ ok: boolean; reverted: number; errors: string[] }>(`/history/${id}/undo`, {
      method: "POST",
    }),
};

export function joinPath(dir: string, name: string): string {
  const cleanDir = dir === "/" ? "" : dir.replace(/\/+$/, "");
  return `${cleanDir}/${name.replace(/^\/+/, "")}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

export function formatDate(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
