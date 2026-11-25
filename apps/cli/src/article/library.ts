import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { ArticleFormatError } from "../errors.js";
import { resolveWorkspaceFile, workspaceRoot } from "../root.js";
import { readMarkdownFile } from "./add.js";
import { findPairedCover, indexedArticleName, splitArticleFileName, toWorkspacePath } from "./names.js";
import { readDraftMediaId } from "./draft-mark.js";
import { articleFromSongciMarkdown, publishTitleFromMarkdown } from "./songci.js";

export interface SongciLibraryItem {
  /** collections 下的目录名，例如 songci300。 */
  collection: string;
  index: number;
  author: string;
  title: string;
  written: boolean;
  /** 在篇目表里。表外多出来的成稿为 false。 */
  listed: boolean;
  path?: string;
  /** 写入草稿箱时使用的标题。更新时优先用文稿里的草稿编号，不靠这个标题。 */
  publishTitle?: string;
  /** 公众号草稿的 media_id。只存在文稿注释里，不进入正文。 */
  draftMediaId?: string;
  /** 与成稿同名的封面，例如 collections/songci300/img/001-宴山亭·裁剪冰绡-赵佶.jpg。 */
  coverPath?: string;
  /** 成稿文件创建时间，毫秒。 */
  createdAt?: number;
  /** 成稿文件修改时间，毫秒。 */
  writtenAt?: number;
}

export interface SongciLibrary {
  total: number;
  written: number;
  items: SongciLibraryItem[];
}

export interface SongciPreview {
  path: string;
  title: string;
  digest: string;
  notes: string[];
  html: string;
  coverPath?: string;
}

export async function listSongciLibrary(): Promise<SongciLibrary> {
  const root = workspaceRoot();
  const base = join(root, "collections");
  let names: string[];
  try {
    const entries = await readdir(base, { withFileTypes: true });
    names = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
  } catch {
    throw new ArticleFormatError("找不到 collections 目录。");
  }

  const items: SongciLibraryItem[] = [];
  for (const name of names.toSorted((a, b) => a.localeCompare(b, "zh"))) {
    items.push(...(await readCollection(root, name)));
  }
  if (items.length === 0) throw new ArticleFormatError("collections 里没有篇目表。");

  return {
    total: items.filter((item) => item.listed).length,
    written: items.filter((item) => item.listed && item.written).length,
    items,
  };
}

async function readCollection(root: string, name: string): Promise<SongciLibraryItem[]> {
  let table: string;
  try {
    table = await readFile(join(root, "collections", name, "article-table.md"), "utf8");
  } catch {
    return [];
  }

  const names = new Set<string>();
  try {
    for (const fileName of await readdir(join(root, "collections", name, "article"))) {
      if (fileName.endsWith(".md")) names.add(fileName);
    }
  } catch {
    // 目录还不存在时，篇目表仍然可以列出来。
  }

  const items: SongciLibraryItem[] = [];
  for (const raw of table.split("\n")) {
    const matched = /^(\d+)｜([^｜]+)｜(.+)$/u.exec(raw.trim());
    const indexText = matched?.[1];
    const author = matched?.[2];
    const title = matched?.[3];
    if (!indexText || !author || !title) continue;
    const index = Number(indexText);
    const numbered = indexedArticleName(index, title, author);
    const legacy = `${title}-${author}.md`;
    const fileName = names.has(numbered) ? numbered : names.has(legacy) ? legacy : undefined;
    if (fileName) names.delete(fileName);
    const path = fileName ? articlePath(name, fileName) : undefined;
    const coverPath = path ? await coverForArticle(root, path) : undefined;
    const meta = path ? await articleMeta(root, path) : {};
    const times = path ? await articleTimes(root, path) : {};
    items.push({
      collection: name,
      index,
      author,
      title,
      written: path !== undefined,
      listed: true,
      ...(path ? { path } : {}),
      ...meta,
      ...(coverPath ? { coverPath } : {}),
      ...times,
    });
  }

  for (const fileName of [...names].toSorted((a, b) => a.localeCompare(b, "zh"))) {
    const parsed = splitArticleFileName(fileName);
    const path = articlePath(name, fileName);
    const coverPath = await coverForArticle(root, path);
    const meta = await articleMeta(root, path);
    const times = await articleTimes(root, path);
    items.push({
      collection: name,
      index: 0,
      author: parsed.author,
      title: parsed.title,
      written: true,
      listed: false,
      path,
      ...meta,
      ...(coverPath ? { coverPath } : {}),
      ...times,
    });
  }
  return items;
}

export async function previewSongciArticle(relativePath: string): Promise<SongciPreview> {
  const filePath = resolveWorkspaceFile(relativePath);
  assertArticleMarkdown(filePath);
  const markdown = await readMarkdownFile(filePath);
  const prepared = articleFromSongciMarkdown(markdown, { thumbMediaId: "preview" });
  const cover = await findPairedCover(filePath);
  return {
    path: relativePath,
    title: prepared.article.title,
    digest: prepared.article.digest ?? "",
    notes: prepared.notes,
    html: prepared.article.content,
    ...(cover ? { coverPath: toWorkspacePath(cover) } : {}),
  };
}

async function articleTimes(
  root: string,
  article: string,
): Promise<{ createdAt?: number; writtenAt?: number }> {
  try {
    const info = await stat(join(root, article));
    const createdAt = Math.round(info.birthtimeMs);
    const writtenAt = Math.round(info.mtimeMs);
    return {
      ...(createdAt > 0 ? { createdAt } : {}),
      ...(writtenAt > 0 ? { writtenAt } : {}),
    };
  } catch {
    return {};
  }
}

async function articleMeta(
  root: string,
  article: string,
): Promise<{ publishTitle?: string; draftMediaId?: string }> {
  try {
    const markdown = await readFile(join(root, article), "utf8");
    const publishTitle = publishTitleFromMarkdown(markdown);
    const draftMediaId = readDraftMediaId(markdown);
    return {
      ...(publishTitle ? { publishTitle } : {}),
      ...(draftMediaId ? { draftMediaId } : {}),
    };
  } catch {
    return {};
  }
}

async function coverForArticle(root: string, article: string): Promise<string | undefined> {
  const cover = await findPairedCover(join(root, article));
  return cover ? toWorkspacePath(cover) : undefined;
}

function articlePath(collection: string, fileName: string): string {
  return `collections/${collection}/article/${fileName}`;
}

function assertArticleMarkdown(filePath: string): void {
  const collections = resolve(workspaceRoot(), "collections");
  const rel = relative(collections, filePath);
  const parts = rel.split(/[/\\]/);
  const collection = parts[0];
  const folder = parts[1];
  const fileName = parts[2];
  if (
    parts.length !== 3 ||
    !collection ||
    collection.startsWith("..") ||
    folder !== "article" ||
    !fileName?.endsWith(".md")
  ) {
    throw new ArticleFormatError("只能预览 collections 里某一套的成稿。");
  }
}

