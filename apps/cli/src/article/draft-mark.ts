import { readdir, readFile, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ArticleFormatError } from "../errors.js";
import { workspaceRoot } from "../root.js";

const DRAFT_MARK = /^<!--\s*wechat-draft:([A-Za-z0-9_-]+)\s*-->$/u;
const MEDIA_ID = /^[A-Za-z0-9_-]{8,256}$/u;

/** 文末注释里的草稿编号。发布前会去掉，不会出现在公众号正文里。 */
export function readDraftMediaId(markdown: string): string | undefined {
  for (const line of markdown.split(/\r?\n/u)) {
    const matched = DRAFT_MARK.exec(line.trim());
    if (matched?.[1]) return matched[1];
  }
  return undefined;
}

export function stripDraftMark(markdown: string): string {
  const kept = markdown
    .split(/\r?\n/u)
    .filter((line) => !DRAFT_MARK.test(line.trim()));
  const body = kept.join("\n").replace(/\n+$/u, "");
  return body.length > 0 ? `${body}\n` : "";
}

export function withDraftMediaId(markdown: string, mediaId: string): string {
  assertMediaId(mediaId);
  const body = stripDraftMark(markdown).replace(/\n+$/u, "");
  return `${body}\n\n<!-- wechat-draft:${mediaId} -->\n`;
}

/** set 覆盖已有编号；fill 只在文稿还没有编号时写入。改文件时间会还原，避免被当成正文更新。 */
export async function writeDraftMediaId(
  filePath: string,
  mediaId: string,
  mode: "set" | "fill" = "set",
): Promise<void> {
  assertMediaId(mediaId);
  const markdown = await readFile(filePath, "utf8");
  const current = readDraftMediaId(markdown);
  if (current === mediaId) return;
  if (mode === "fill" && current) return;
  const info = await stat(filePath);
  await writeFile(filePath, withDraftMediaId(markdown, mediaId));
  await utimes(filePath, info.atime, info.mtime);
}

export async function clearDraftMediaIdInArticles(mediaId: string): Promise<void> {
  if (!MEDIA_ID.test(mediaId)) return;
  const collections = join(workspaceRoot(), "collections");
  let names: string[];
  try {
    names = await readdir(collections);
  } catch {
    return;
  }
  for (const name of names) {
    let files: string[];
    try {
      files = await readdir(join(collections, name, "article"));
    } catch {
      continue;
    }
    for (const fileName of files) {
      if (!fileName.endsWith(".md")) continue;
      const filePath = join(collections, name, "article", fileName);
      let markdown: string;
      try {
        markdown = await readFile(filePath, "utf8");
      } catch {
        continue;
      }
      if (readDraftMediaId(markdown) !== mediaId) continue;
      const info = await stat(filePath);
      await writeFile(filePath, stripDraftMark(markdown));
      await utimes(filePath, info.atime, info.mtime);
    }
  }
}

function assertMediaId(mediaId: string): void {
  if (!MEDIA_ID.test(mediaId)) throw new ArticleFormatError("草稿编号无效。");
}
