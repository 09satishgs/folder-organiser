import { Router, type NextFunction, type Request, type Response } from "express";
import { listBatches, recordBatch, undoBatch } from "../history.js";
import {
  baseName,
  joinPath,
  normalizePath,
  openlist,
  OpenListError,
  parentDir,
} from "../openlist.js";

export const apiRouter = Router();

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

apiRouter.get(
  "/mounts",
  asyncHandler(async (_req, res) => {
    const mounts = await openlist.listMounts();
    res.json({ mounts });
  })
);

apiRouter.get(
  "/fs/list",
  asyncHandler(async (req, res) => {
    const path = normalizePath(String(req.query.path || "/"));
    const refresh = req.query.refresh === "true" || req.query.refresh === "1";
    const page = Number(req.query.page) || 1;
    const perPage = Number(req.query.perPage) || 0;

    const data = await openlist.list(path, { refresh, page, perPage });
    res.json({
      path,
      content: data.content ?? [],
      total: data.total ?? (data.content?.length ?? 0),
      write: data.write ?? true,
      provider: data.provider ?? "local",
    });
  })
);

apiRouter.get(
  "/fs/get",
  asyncHandler(async (req, res) => {
    const path = normalizePath(String(req.query.path || "/"));
    const data = await openlist.get(path);
    res.json({ path, entry: data });
  })
);

apiRouter.post(
  "/fs/mkdir",
  asyncHandler(async (req, res) => {
    const rawPath = typeof req.body?.path === "string" ? req.body.path : "";
    const parent = typeof req.body?.parent === "string" ? req.body.parent : undefined;
    const name = typeof req.body?.name === "string" ? req.body.name : undefined;

    const targetPath =
      parent !== undefined && name !== undefined
        ? joinPath(parent, name)
        : normalizePath(rawPath);

    if (targetPath === "/") {
      throw new OpenListError("Cannot create root directory '/'", 400, 400);
    }

    await openlist.mkdir(targetPath);

    const batchId = await recordBatch({
      source: "manual",
      summary: `Created folder "${baseName(targetPath)}"`,
      basePath: parentDir(targetPath),
      items: [
        {
          action: "mkdir",
          srcPath: targetPath,
          dstPath: targetPath,
          status: "completed",
          undoPayload: {
            type: "remove_dir",
            dir: parentDir(targetPath),
            names: [baseName(targetPath)],
          },
        },
      ],
    });

    res.status(201).json({ ok: true, path: targetPath, batchId });
  })
);

apiRouter.post(
  "/fs/rename",
  asyncHandler(async (req, res) => {
    const path = normalizePath(String(req.body?.path || ""));
    const newName = String(req.body?.newName || "").trim();

    if (path === "/") {
      throw new OpenListError("Cannot rename root directory '/'", 400, 400);
    }
    if (!newName) {
      throw new OpenListError("newName is required", 400, 400);
    }

    const oldName = baseName(path);
    const dir = parentDir(path);
    const dstPath = joinPath(dir, newName);

    await openlist.rename(path, newName);

    const batchId = await recordBatch({
      source: "manual",
      summary: `Renamed "${oldName}" → "${newName}"`,
      basePath: dir,
      items: [
        {
          action: "rename",
          srcPath: path,
          dstPath,
          status: "completed",
          undoPayload: {
            type: "rename",
            path: dstPath,
            newName: oldName,
          },
        },
      ],
    });

    res.json({ ok: true, srcPath: path, dstPath, batchId });
  })
);

apiRouter.post(
  "/fs/move",
  asyncHandler(async (req, res) => {
    const srcDir = normalizePath(String(req.body?.srcDir || "/"));
    const dstDir = normalizePath(String(req.body?.dstDir || "/"));
    const names = Array.isArray(req.body?.names)
      ? req.body.names.map((n: unknown) => String(n).trim()).filter(Boolean)
      : [];

    if (names.length === 0) {
      throw new OpenListError("At least one item name is required", 400, 400);
    }
    if (srcDir === dstDir) {
      throw new OpenListError("Source and destination directories are the same", 400, 400);
    }

    const result = await openlist.move(srcDir, dstDir, names);

    const batchId = await recordBatch({
      source: "manual",
      summary: `Moved ${names.length} item(s) to ${dstDir}`,
      basePath: srcDir,
      items: names.map((name: string) => ({
        action: "move" as const,
        srcPath: joinPath(srcDir, name),
        dstPath: joinPath(dstDir, name),
        status: "completed" as const,
        undoPayload: {
          type: "move" as const,
          srcDir: dstDir,
          dstDir: srcDir,
          names: [name],
        },
      })),
    });

    res.json({ ok: true, srcDir, dstDir, names, result, batchId });
  })
);

apiRouter.post(
  "/fs/copy",
  asyncHandler(async (req, res) => {
    const srcDir = normalizePath(String(req.body?.srcDir || "/"));
    const dstDir = normalizePath(String(req.body?.dstDir || "/"));
    const names = Array.isArray(req.body?.names)
      ? req.body.names.map((n: unknown) => String(n).trim()).filter(Boolean)
      : [];

    if (names.length === 0) {
      throw new OpenListError("At least one item name is required", 400, 400);
    }

    const result = await openlist.copy(srcDir, dstDir, names);

    const batchId = await recordBatch({
      source: "manual",
      summary: `Copied ${names.length} item(s) to ${dstDir}`,
      basePath: srcDir,
      items: names.map((name: string) => ({
        action: "copy" as const,
        srcPath: joinPath(srcDir, name),
        dstPath: joinPath(dstDir, name),
        status: "completed" as const,
        undoPayload: {
          type: "remove_copy" as const,
          dir: dstDir,
          names: [name],
        },
      })),
    });

    res.json({ ok: true, srcDir, dstDir, names, result, batchId });
  })
);

apiRouter.post(
  "/fs/delete",
  asyncHandler(async (req, res) => {
    const dir = normalizePath(String(req.body?.dir || "/"));
    const names = Array.isArray(req.body?.names)
      ? req.body.names.map((n: unknown) => String(n).trim()).filter(Boolean)
      : [];

    if (names.length === 0) {
      throw new OpenListError("At least one item name is required", 400, 400);
    }

    await openlist.remove(dir, names);

    const batchId = await recordBatch({
      source: "manual",
      summary: `Deleted ${names.length} item(s) from ${dir}`,
      basePath: dir,
      items: names.map((name: string) => ({
        action: "delete" as const,
        srcPath: joinPath(dir, name),
        dstPath: null,
        status: "completed" as const,
        undoPayload: null,
      })),
    });

    res.json({ ok: true, dir, names, batchId });
  })
);

apiRouter.get(
  "/tasks",
  asyncHandler(async (_req, res) => {
    const tasks = await openlist.listTasks();
    res.json({ tasks });
  })
);

apiRouter.post(
  "/tasks/clear",
  asyncHandler(async (req, res) => {
    const kind = String(req.body?.kind || "all");
    if (kind === "copy" || kind === "all") {
      await openlist.clearDoneTasks("copy").catch(() => {});
    }
    if (kind === "move" || kind === "all") {
      await openlist.clearDoneTasks("move").catch(() => {});
    }
    res.json({ ok: true });
  })
);

apiRouter.get(
  "/history",
  asyncHandler(async (req, res) => {
    const limit = Number(req.query.limit) || 50;
    const batches = await listBatches(limit);
    res.json({ batches });
  })
);

apiRouter.post(
  "/history/:id/undo",
  asyncHandler(async (req, res) => {
    const batchId = Number(req.params.id);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      throw new OpenListError("Invalid batch ID", 400, 400);
    }

    const result = await undoBatch(batchId);
    res.json(result);
  })
);
