import { config } from "./config.js";

export interface OpenListResponse<T = unknown> {
  code: number;
  message: string;
  data: T;
}

export interface FsEntry {
  name: string;
  size: number;
  is_dir: boolean;
  modified: string;
  created?: string;
  sign?: string;
  thumb?: string;
  type: number;
  hashinfo?: string;
}

export interface FsListData {
  content: FsEntry[] | null;
  total: number;
  readme?: string;
  header?: string;
  write?: boolean;
  provider?: string;
}

export interface FsGetData extends FsEntry {
  raw_url?: string;
  related?: unknown;
  provider?: string;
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

export class OpenListError extends Error {
  status: number;
  code: number;

  constructor(message: string, status = 502, code = -1) {
    super(message);
    this.name = "OpenListError";
    this.status = status;
    this.code = code;
  }
}

export function normalizePath(input: string | undefined | null): string {
  const raw = (input ?? "/").trim().replace(/\\/g, "/");
  if (!raw || raw === "/") return "/";

  const parts = raw.split("/").filter(Boolean);
  for (const part of parts) {
    if (part === "..") {
      throw new OpenListError("Path traversal ('..') is not allowed", 400, 400);
    }
    if (part === ".") {
      throw new OpenListError("Invalid path segment '.'", 400, 400);
    }
  }
  return "/" + parts.join("/");
}

export function joinPath(dir: string, name: string): string {
  const cleanDir = normalizePath(dir);
  const cleanName = name.replace(/^\/+|\/+$/g, "");
  if (!cleanName || cleanName.includes("/") || cleanName === "..") {
    throw new OpenListError(`Invalid entry name: "${name}"`, 400, 400);
  }
  return cleanDir === "/" ? `/${cleanName}` : `${cleanDir}/${cleanName}`;
}

export function parentDir(fullPath: string): string {
  const clean = normalizePath(fullPath);
  if (clean === "/") return "/";
  const idx = clean.lastIndexOf("/");
  return idx <= 0 ? "/" : clean.slice(0, idx);
}

export function baseName(fullPath: string): string {
  const clean = normalizePath(fullPath);
  if (clean === "/") return "";
  const idx = clean.lastIndexOf("/");
  return idx < 0 ? clean : clean.slice(idx + 1);
}

class OpenListClient {
  private token: string | null = config.openlist.staticToken || null;
  private loginPromise: Promise<string> | null = null;
  private loginBlockedUntil = 0;
  private lastLoginError: OpenListError | null = null;

  private async login(): Promise<string> {
    if (config.openlist.staticToken) {
      this.token = config.openlist.staticToken;
      return this.token;
    }

    if (Date.now() < this.loginBlockedUntil && this.lastLoginError) {
      throw this.lastLoginError;
    }

    if (this.loginPromise) return this.loginPromise;

    this.loginPromise = (async () => {
      try {
        const res = await fetch(`${config.openlist.url}/api/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: config.openlist.username,
            password: config.openlist.password,
          }),
        });

        const payload = (await res.json()) as OpenListResponse<{ token?: string }>;
        if (!res.ok || payload.code !== 200 || !payload.data?.token) {
          const err = new OpenListError(
            payload.message || `OpenList login failed (HTTP ${res.status})`,
            res.status === 200 ? 401 : res.status,
            payload.code
          );
          // Brief cooldown so parallel UI requests don't trigger OpenList's 429 lockout
          this.lastLoginError = err;
          this.loginBlockedUntil = Date.now() + 15_000;
          throw err;
        }

        this.token = payload.data.token;
        this.lastLoginError = null;
        this.loginBlockedUntil = 0;
        return this.token;
      } finally {
        this.loginPromise = null;
      }
    })();

    return this.loginPromise;
  }

  private async request<T>(
    method: "GET" | "POST",
    endpoint: string,
    body?: Record<string, unknown>,
    retryAuth = true
  ): Promise<T> {
    let token = this.token;
    if (!token && (config.openlist.password || config.openlist.staticToken)) {
      token = await this.login();
    }

    const headers: Record<string, string> = {};
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (token) {
      headers["Authorization"] = token;
    }

    let res: Response;
    try {
      res = await fetch(`${config.openlist.url}${endpoint}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      throw new OpenListError(`Unable to reach OpenList at ${config.openlist.url}: ${msg}`, 503, 503);
    }

    let payload: OpenListResponse<T>;
    try {
      payload = (await res.json()) as OpenListResponse<T>;
    } catch {
      throw new OpenListError(`Invalid JSON response from OpenList (${endpoint})`, 502, 502);
    }

    if (
      (res.status === 401 || payload.code === 401) &&
      retryAuth &&
      !config.openlist.staticToken &&
      config.openlist.password
    ) {
      this.token = null;
      await this.login();
      return this.request<T>(method, endpoint, body, false);
    }

    if (!res.ok || payload.code !== 200) {
      throw new OpenListError(
        payload.message || `OpenList error on ${endpoint}`,
        payload.code >= 400 && payload.code < 600 ? payload.code : res.status >= 400 ? res.status : 400,
        payload.code
      );
    }

    return payload.data;
  }

  async ping(): Promise<{ reachable: boolean; version?: string; error?: string }> {
    try {
      const res = await fetch(`${config.openlist.url}/ping`);
      if (!res.ok) return { reachable: false, error: `HTTP ${res.status}` };
      return { reachable: true };
    } catch (err) {
      return {
        reachable: false,
        error: err instanceof Error ? err.message : "Connection failed",
      };
    }
  }

  async list(
    path: string,
    opts?: { page?: number; perPage?: number; refresh?: boolean; password?: string }
  ): Promise<FsListData> {
    const cleanPath = normalizePath(path);
    return this.request<FsListData>("POST", "/api/fs/list", {
      path: cleanPath,
      password: opts?.password ?? "",
      page: opts?.page ?? 1,
      per_page: opts?.perPage ?? 0,
      refresh: opts?.refresh ?? false,
    });
  }

  async get(path: string, password = ""): Promise<FsGetData> {
    const cleanPath = normalizePath(path);
    return this.request<FsGetData>("POST", "/api/fs/get", {
      path: cleanPath,
      password,
    });
  }

  async mkdir(path: string): Promise<void> {
    const cleanPath = normalizePath(path);
    await this.request("POST", "/api/fs/mkdir", { path: cleanPath });
  }

  async rename(path: string, newName: string): Promise<void> {
    const cleanPath = normalizePath(path);
    const trimmed = newName.trim();
    if (!trimmed || trimmed.includes("/") || trimmed.includes("\\") || trimmed === "." || trimmed === "..") {
      throw new OpenListError("Invalid new name", 400, 400);
    }
    await this.request("POST", "/api/fs/rename", {
      path: cleanPath,
      name: trimmed,
    });
  }

  async move(srcDir: string, dstDir: string, names: string[]): Promise<unknown> {
    return this.request("POST", "/api/fs/move", {
      src_dir: normalizePath(srcDir),
      dst_dir: normalizePath(dstDir),
      names,
    });
  }

  async copy(srcDir: string, dstDir: string, names: string[]): Promise<unknown> {
    return this.request("POST", "/api/fs/copy", {
      src_dir: normalizePath(srcDir),
      dst_dir: normalizePath(dstDir),
      names,
    });
  }

  async remove(dir: string, names: string[]): Promise<void> {
    await this.request("POST", "/api/fs/remove", {
      dir: normalizePath(dir),
      names,
    });
  }

  async listMounts(): Promise<MountInfo[]> {
    try {
      const data = await this.request<{
        content?: Array<{
          mount_path: string;
          driver: string;
          status?: string;
          remark?: string;
          addition?: string;
        }>;
      }>("GET", "/api/admin/storage/list");

      if (data?.content && Array.isArray(data.content)) {
        return data.content.map((s) => {
          let rootFolderPath: string | undefined;
          if (s.addition) {
            try {
              const parsed = JSON.parse(s.addition) as { root_folder_path?: string };
              rootFolderPath = parsed.root_folder_path;
            } catch {
              // ignore non-JSON addition
            }
          }
          return {
            mount_path: s.mount_path,
            driver: s.driver,
            status: s.status,
            remark: s.remark,
            root_folder_path: rootFolderPath,
          };
        });
      }
    } catch {
      // Fallback below if storage admin API is unavailable or restricted
    }

    const root = await this.list("/", { refresh: false });
    return (root.content ?? [])
      .filter((entry) => entry.is_dir)
      .map((entry) => ({
        mount_path: `/${entry.name}`,
        driver: root.provider || "virtual",
        status: "mounted",
      }));
  }

  private async fetchTaskList(
    endpoint: string,
    kind: "copy" | "move",
    done: boolean
  ): Promise<TransferTask[]> {
    try {
      const raw = await this.request<
        Array<{
          id: string;
          name: string;
          state: string | number;
          status?: string;
          progress?: number;
          error?: string;
        }> | null
      >("GET", endpoint);

      if (!Array.isArray(raw)) return [];
      return raw.map((t) => ({
        id: String(t.id),
        name: t.name || `${kind} task`,
        state: t.state ?? (done ? "done" : "running"),
        status: t.status,
        progress: typeof t.progress === "number" ? t.progress : done ? 100 : 0,
        error: t.error || undefined,
        kind,
        done,
      }));
    } catch {
      return [];
    }
  }

  async listTasks(): Promise<TransferTask[]> {
    const [copyUndone, copyDone, moveUndone, moveDone] = await Promise.all([
      this.fetchTaskList("/api/task/copy/undone", "copy", false),
      this.fetchTaskList("/api/task/copy/done", "copy", true),
      this.fetchTaskList("/api/task/move/undone", "move", false),
      this.fetchTaskList("/api/task/move/done", "move", true),
    ]);

    return [...copyUndone, ...moveUndone, ...copyDone, ...moveDone];
  }

  async clearDoneTasks(kind: "copy" | "move"): Promise<void> {
    await this.request("POST", `/api/task/${kind}/clear_done`);
  }
}

export const openlist = new OpenListClient();
