import express, { Router } from "express";
import { existsSync, statSync } from "fs";
import path from "path";
import { Readable } from "stream";
import { AuthError } from "../errors/AuthError";
import { env } from "../config/env";
import { readMedia, readPrivateBlob } from "../services/media.service";

const mediaRouter = Router();

mediaRouter.use((_req, res, next) => {
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.setHeader("Access-Control-Allow-Origin", "*");
  next();
});

mediaRouter.get("/view", async (req, res, next) => {
  try {
    const pathname = String(req.query.pathname ?? "").trim();
    if (!pathname) {
      throw new AuthError("Missing pathname", 400);
    }

    const result = await readPrivateBlob(pathname);
    const contentType =
      ("blob" in result && result.blob?.contentType) ||
      "application/octet-stream";

    res.setHeader("Content-Type", contentType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, max-age=3600");

    if ("fromVolume" in result && result.fromVolume) {
      (result.stream as NodeJS.ReadableStream).pipe(res);
      return;
    }

    const nodeStream = Readable.fromWeb(
      result.stream as import("stream/web").ReadableStream,
    );
    nodeStream.pipe(res);
  } catch (error) {
    next(error);
  }
});

/**
 * Serve files stored on the Railway volume or the local uploads folder.
 *
 * Older blog covers were saved as `<root>/uploads/blogs/<file>` and are linked as
 * `/media/file/uploads/blogs/<file>`; newer ones are saved as `<root>/blogs/<file>`.
 * Both URL shapes are resolved against every storage root so old links keep working.
 */
const staticUploadDirs = [
  env.uploadDir,
  path.resolve(process.cwd(), "uploads"),
  path.resolve(process.cwd(), "uploads/uploads"),
]
  .filter(Boolean)
  .map((dir) => path.resolve(dir as string))
  .filter((dir, index, all) => all.indexOf(dir) === index);

function candidateRelativePaths(requested: string): string[] {
  const clean = requested.replace(/^\/+/, "");
  const withoutPrefix = clean.replace(/^uploads\//, "");
  return [...new Set([clean, withoutPrefix, `uploads/${withoutPrefix}`])];
}

mediaRouter.get(/^\/file\/(.+)$/, (req, res, next) => {
  let requested = "";
  try {
    requested = decodeURIComponent(req.params[0] ?? "");
  } catch {
    next(new AuthError("Invalid media path", 400));
    return;
  }
  if (!requested || requested.includes("..") || requested.includes("\0")) {
    next(new AuthError("Invalid media path", 400));
    return;
  }

  const matches: string[] = [];
  for (const dir of staticUploadDirs) {
    for (const relative of candidateRelativePaths(requested)) {
      const absolute = path.resolve(dir, relative);
      if (absolute.startsWith(dir + path.sep) && existsSync(absolute)) {
        matches.push(absolute);
      }
    }
  }

  const found = matches.find((file) => statSync(file).isFile());
  if (!found) {
    next(new AuthError("Media file not found", 404));
    return;
  }

  res.sendFile(
    found,
    {
      maxAge: "1d",
      headers: { "X-Content-Type-Options": "nosniff" },
    },
    (error) => {
      if (error && !res.headersSent) next(error);
    },
  );
});

mediaRouter.get("/:mediaId", async (req, res, next) => {
  try {
    const media = await readMedia(req.params.mediaId ?? "");
    const bytes = Buffer.isBuffer(media.data)
      ? media.data
      : Buffer.from((media.data as { buffer: Uint8Array }).buffer);

    res.setHeader("Content-Type", media.contentType);
    res.setHeader("Content-Length", String(bytes.length));
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.end(bytes);
  } catch (error) {
    next(error);
  }
});

export default mediaRouter;
