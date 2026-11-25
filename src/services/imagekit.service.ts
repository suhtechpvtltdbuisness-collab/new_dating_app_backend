import { env } from "../config/env";

const UPLOAD_API = "https://upload.imagekit.io/api/v1/files/upload";
const FILES_API = "https://api.imagekit.io/v1/files";

export interface ImageKitUpload {
  url: string;
  fileId: string;
  filePath: string;
}

export function isImageKitConfigured(): boolean {
  return Boolean(
    env.imagekit.privateKey && env.imagekit.urlEndpoint && env.imagekit.publicKey,
  );
}

function authHeader(): string {
  return `Basic ${Buffer.from(`${env.imagekit.privateKey}:`).toString("base64")}`;
}

/** True for URLs served from this account's ImageKit endpoint. */
export function isImageKitUrl(value: string): boolean {
  const endpoint = env.imagekit.urlEndpoint;
  if (!endpoint) return /^https?:\/\/ik\.imagekit\.io\//i.test(value);
  return value.startsWith(`${endpoint}/`);
}

/** `https://ik.imagekit.io/<id>/profiles/u1/a.jpg?tr=w-200` -> `profiles/u1/a.jpg` */
export function imageKitPathname(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.hostname !== "ik.imagekit.io") return null;
    const parts = url.pathname.replace(/^\/+/, "").split("/");
    parts.shift(); // the account id
    const pathname = decodeURIComponent(parts.join("/"));
    return pathname || null;
  } catch {
    return null;
  }
}

export async function uploadToImageKit(input: {
  buffer: Buffer;
  fileName: string;
  folder: string;
  mimeType?: string;
}): Promise<ImageKitUpload> {
  const form = new FormData();
  form.append(
    "file",
    new Blob([new Uint8Array(input.buffer)], {
      type: input.mimeType || "application/octet-stream",
    }),
    input.fileName,
  );
  form.append("fileName", input.fileName);
  form.append("folder", `/${input.folder.replace(/^\/+|\/+$/g, "")}`);
  form.append("useUniqueFileName", "false");

  const response = await fetch(UPLOAD_API, {
    method: "POST",
    headers: { Authorization: authHeader() },
    body: form,
  });
  const body = (await response.json().catch(() => ({}))) as {
    url?: string;
    fileId?: string;
    filePath?: string;
    message?: string;
  };
  if (!response.ok || !body.url || !body.fileId) {
    throw new Error(
      `ImageKit upload failed (${response.status}): ${body.message ?? "no url returned"}`,
    );
  }
  return { url: body.url, fileId: body.fileId, filePath: body.filePath ?? "" };
}

/** Best effort: finds the file by its path and deletes it. Never throws. */
export async function deleteFromImageKit(urlOrPath: string): Promise<void> {
  try {
    const pathname = isImageKitUrl(urlOrPath)
      ? imageKitPathname(urlOrPath)
      : urlOrPath.replace(/^\/+/, "");
    if (!pathname) return;

    const slash = pathname.lastIndexOf("/");
    const folder = `/${slash >= 0 ? pathname.slice(0, slash) : ""}`;
    const name = slash >= 0 ? pathname.slice(slash + 1) : pathname;

    const search = new URLSearchParams({
      path: folder,
      searchQuery: `name = "${name.replace(/"/g, "")}"`,
    });
    const list = await fetch(`${FILES_API}?${search}`, {
      headers: { Authorization: authHeader() },
    });
    if (!list.ok) {
      console.warn("ImageKit lookup failed", list.status, pathname);
      return;
    }
    const files = (await list.json()) as { fileId?: string; filePath?: string }[];
    for (const file of files) {
      if (!file.fileId || file.filePath !== `/${pathname}`) continue;
      await fetch(`${FILES_API}/${file.fileId}`, {
        method: "DELETE",
        headers: { Authorization: authHeader() },
      });
    }
  } catch (error) {
    console.warn("ImageKit delete failed", urlOrPath, error);
  }
}
