import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ArticleFormatError } from "../errors.js";
import { resolveWorkspaceFile, workspaceRoot } from "../root.js";
import { writeDraftMediaId } from "./draft-mark.js";
import { listSongciLibrary } from "./library.js";

export interface DraftLinkRecord {
  path: string;
  mediaIds: string[];
}

export interface DraftLinkInput {
  mediaId: string;
  title: string;
}

export interface ArticleLinkInput {
  path: string;
  publishTitle?: string;
  /** 文稿里记下的草稿编号。有它就按编号对上，不再看标题。 */
  draftMediaId?: string;
}

const ARTICLE_PATH = /^collections\/(?:checked|unchecked)\/[^/]+\/article\/[^/]+\.md$/u;
const LINK_TTL_MS = 10_000;

let libraryCache: { at: number; articles: ArticleLinkInput[] } | null = null;
let writeQueue: Promise<void> = Promise.resolve();

/** 用文件路径记住草稿。标题只在第一次对上时使用，之后改标题仍写回同一篇。 */
export function assignDraftLinks(
  stored: readonly DraftLinkRecord[],
  drafts: readonly DraftLinkInput[],
  articles: readonly ArticleLinkInput[],
): { links: DraftLinkRecord[]; sourcePath: Map<string, string> } {
  const articlePaths = new Set(articles.map((article) => article.path));
  const byPath = new Map<string, string[]>();
  const sourcePath = new Map<string, string>();

  for (const record of stored) {
    if (!articlePaths.has(record.path)) continue;
    const mediaIds: string[] = [];
    for (const mediaId of record.mediaIds) {
      if (!mediaId || sourcePath.has(mediaId)) continue;
      sourcePath.set(mediaId, record.path);
      mediaIds.push(mediaId);
    }
    if (mediaIds.length > 0) byPath.set(record.path, mediaIds);
  }

  const idToPath = new Map<string, string>();
  const titleToPaths = new Map<string, string[]>();
  for (const article of articles) {
    if (article.draftMediaId) idToPath.set(article.draftMediaId, article.path);
    if (article.draftMediaId) continue;
    const title = article.publishTitle?.trim();
    if (!title) continue;
    const paths = titleToPaths.get(title) ?? [];
    paths.push(article.path);
    titleToPaths.set(title, paths);
  }

  for (const draft of drafts) {
    if (!draft.mediaId || sourcePath.has(draft.mediaId)) continue;
    const markedPath = idToPath.get(draft.mediaId);
    if (markedPath && articlePaths.has(markedPath)) {
      const mediaIds = byPath.get(markedPath) ?? [];
      mediaIds.push(draft.mediaId);
      byPath.set(markedPath, mediaIds);
      sourcePath.set(draft.mediaId, markedPath);
      continue;
    }
    const paths = titleToPaths.get(draft.title.trim());
    if (!paths || paths.length !== 1) continue;
    const path = paths[0];
    if (!path) continue;
    const mediaIds = byPath.get(path) ?? [];
    mediaIds.push(draft.mediaId);
    byPath.set(path, mediaIds);
    sourcePath.set(draft.mediaId, path);
  }

  // 标题副题改短、或前缀补回之后，正文里的《词牌·起句》仍能对上已经发出的草稿。
  const bookToPaths = new Map<string, string[]>();
  for (const article of articles) {
    if (article.draftMediaId || byPath.has(article.path)) continue;
    const book = bookTitle(article.publishTitle);
    if (!book) continue;
    const paths = bookToPaths.get(book) ?? [];
    paths.push(article.path);
    bookToPaths.set(book, paths);
  }
  const bookToDrafts = new Map<string, DraftLinkInput[]>();
  for (const draft of drafts) {
    if (!draft.mediaId || sourcePath.has(draft.mediaId)) continue;
    const book = bookTitle(draft.title);
    if (!book) continue;
    const group = bookToDrafts.get(book) ?? [];
    group.push(draft);
    bookToDrafts.set(book, group);
  }
  for (const [book, group] of bookToDrafts) {
    const paths = bookToPaths.get(book);
    const draft = group[0];
    const path = paths?.[0];
    if (!draft?.mediaId || !path || paths?.length !== 1 || group.length !== 1) continue;
    const mediaIds = byPath.get(path) ?? [];
    mediaIds.push(draft.mediaId);
    byPath.set(path, mediaIds);
    sourcePath.set(draft.mediaId, path);
  }

  const links = [...byPath.entries()]
    .toSorted(([left], [right]) => left.localeCompare(right, "zh"))
    .map(([path, mediaIds]) => ({ path, mediaIds }));
  return { links, sourcePath };
}

export async function annotateDraftItems<
  T extends { media_id: string; content?: { news_item?: { title?: string }[] } },
>(items: readonly T[]): Promise<Array<T & { sourcePath?: string }>> {
  return enqueue(async () => {
    const stored = await readDraftLinks();
    const articles = await articleIndex();
    const assigned = assignDraftLinks(
      stored,
      items.map((item) => ({
        mediaId: item.media_id,
        title: item.content?.news_item?.[0]?.title ?? "",
      })),
      articles,
    );
    if (!sameLinks(stored, assigned.links)) await writeDraftLinks(assigned.links);
    for (const link of assigned.links) {
      const known = articles.find((article) => article.path === link.path);
      const mediaId = link.mediaIds[0];
      if (known?.draftMediaId || !mediaId) continue;
      await writeDraftMediaId(resolveWorkspaceFile(link.path), mediaId, "fill");
      libraryCache = null;
    }
    return items.map((item) => {
      const sourcePath = assigned.sourcePath.get(item.media_id);
      return sourcePath ? { ...item, sourcePath } : { ...item };
    });
  });
}

export async function rememberDraftLink(markdownPath: string, mediaId: string): Promise<void> {
  const path = articlePath(markdownPath);
  await enqueue(async () => {
    const stored = await readDraftLinks();
    const links = stored
      .map((record) => ({
        path: record.path,
        mediaIds: record.mediaIds.filter((id) => id !== mediaId),
      }))
      .filter((record) => record.mediaIds.length > 0);
    const current = links.find((record) => record.path === path);
    if (current) current.mediaIds.push(mediaId);
    else links.push({ path, mediaIds: [mediaId] });
    links.sort((left, right) => left.path.localeCompare(right.path, "zh"));
    await writeDraftLinks(links);
  });
}

export async function storedDraftLinks(): Promise<DraftLinkRecord[]> {
  return readDraftLinks();
}

export async function storedDraftMediaIds(): Promise<string[]> {
  const stored = await storedDraftLinks();
  return [...new Set(stored.flatMap((record) => record.mediaIds))];
}

export async function forgetDraftLink(mediaId: string): Promise<void> {
  await enqueue(async () => {
    const stored = await readDraftLinks();
    const links = stored
      .map((record) => ({
        path: record.path,
        mediaIds: record.mediaIds.filter((id) => id !== mediaId),
      }))
      .filter((record) => record.mediaIds.length > 0);
    if (!sameLinks(stored, links)) await writeDraftLinks(links);
  });
}

async function articleIndex(): Promise<ArticleLinkInput[]> {
  if (libraryCache && Date.now() - libraryCache.at < LINK_TTL_MS) return libraryCache.articles;
  const library = await listSongciLibrary();
  const articles = library.items.flatMap((item) =>
    item.path
      ? [
          {
            path: item.path,
            ...(item.publishTitle ? { publishTitle: item.publishTitle } : {}),
            ...(item.draftMediaId ? { draftMediaId: item.draftMediaId } : {}),
          },
        ]
      : [],
  );
  libraryCache = { at: Date.now(), articles };
  return articles;
}

async function readDraftLinks(): Promise<DraftLinkRecord[]> {
  try {
    const parsed = JSON.parse(await readFile(linkFile(), "utf8")) as { links?: unknown };
    if (!Array.isArray(parsed.links)) return [];
    return parsed.links.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const record = item as { path?: unknown; mediaIds?: unknown };
      if (typeof record.path !== "string" || !ARTICLE_PATH.test(record.path)) return [];
      if (!Array.isArray(record.mediaIds)) return [];
      const mediaIds = record.mediaIds.filter((id): id is string => typeof id === "string" && id !== "");
      return mediaIds.length > 0 ? [{ path: record.path, mediaIds }] : [];
    });
  } catch {
    return [];
  }
}

async function writeDraftLinks(links: readonly DraftLinkRecord[]): Promise<void> {
  const dir = join(workspaceRoot(), "data");
  await mkdir(dir, { recursive: true });
  const file = linkFile();
  const temporary = `${file}.tmp`;
  await writeFile(temporary, `${JSON.stringify({ links }, null, 2)}\n`);
  await rename(temporary, file);
}

function linkFile(): string {
  return join(workspaceRoot(), "data", "draft-links.json");
}

function articlePath(input: string): string {
  const path = input.replace(/\\/gu, "/").replace(/^\.\//u, "");
  if (!ARTICLE_PATH.test(path)) throw new ArticleFormatError("草稿只能关联 collections 里的成稿。");
  return path;
}

function bookTitle(title: string | undefined): string | undefined {
  if (!title) return undefined;
  return /《[^》]+》/u.exec(title)?.[0];
}

function sameLinks(left: readonly DraftLinkRecord[], right: readonly DraftLinkRecord[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
