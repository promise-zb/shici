import { readFile, stat } from "node:fs/promises";
import { basename, extname } from "node:path";
import type { WechatRequest } from "./client.js";
import { ArticleFormatError } from "./errors.js";

const COVER_MAX = 10 * 1024 * 1024;
const CONTENT_IMAGE_MAX = 1024 * 1024;

const MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
};

export function createMedia(request: WechatRequest) {
  return {
    async uploadCover(filePath: string) {
      const bytes = await readImage(filePath, COVER_MAX);
      return request<{ media_id: string; url: string }>("/cgi-bin/material/add_material", {
        query: { type: "image" },
        form: () => imageForm(filePath, bytes),
      });
    },
    async uploadContentImage(filePath: string) {
      const bytes = await readImage(filePath, CONTENT_IMAGE_MAX);
      return request<{ url: string }>("/cgi-bin/media/uploadimg", {
        form: () => imageForm(filePath, bytes),
      });
    },
  };
}

async function readImage(filePath: string, maxBytes: number): Promise<Buffer> {
  const ext = extname(filePath).toLowerCase();
  if (!MIME[ext]) throw new ArticleFormatError("图片只支持 jpg、png、gif。");
  let size = 0;
  try {
    size = (await stat(filePath)).size;
  } catch {
    throw new ArticleFormatError(`找不到文件：${filePath}`);
  }
  if (size <= 0) throw new ArticleFormatError("图片是空文件。");
  if (size > maxBytes)
    throw new ArticleFormatError(`图片超过 ${Math.floor(maxBytes / 1024 / 1024)}MB。`);
  return readFile(filePath);
}

function imageForm(filePath: string, bytes: Buffer): FormData {
  const ext = extname(filePath).toLowerCase();
  const form = new FormData();
  form.append(
    "media",
    new Blob([new Uint8Array(bytes)], { type: MIME[ext] ?? "application/octet-stream" }),
    basename(filePath),
  );
  return form;
}
