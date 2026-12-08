import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { workspaceRoot } from "../root.js";

export interface DraftBoxItem {
  media_id: string;
  update_time: number;
  title: string;
  sourcePath?: string;
}

export interface DraftBoxItemInput {
  media_id: string;
  update_time?: number;
  title?: string;
  sourcePath?: string;
}

export interface DraftBoxSnapshot {
  total_count: number;
  items: DraftBoxItem[];
}

export interface DraftListPage {
  offset: number;
  totalCount: number;
  items: readonly DraftBoxItemInput[];
}

interface DraftWalk {
  totalCount: number;
  pages: Map<number, DraftBoxItem[]>;
}

const ARTICLE_PATH = /^collections\/(?:checked|unchecked)\/[^/]+\/article\/[^/]+\.md$/u;
const MEDIA_ID = /^[A-Za-z0-9_-]{8,256}$/u;
const EMPTY: DraftBoxSnapshot = { total_count: 0, items: [] };

/** 已经排期的三篇唐诗留在快照里，但不拿去更新或删除。 */
const SCHEDULED_TITLES = new Set([
  "唐诗三百首鉴赏｜《杂诗三首·其二》：客中逢故里，一问寄寒梅",
  "唐诗三百首鉴赏｜《无题·相见时难别亦难》：春蚕凝别意，蜡泪寄相思",
  "唐诗三百首鉴赏｜《咏怀古迹·其五》：大名垂宇宙，遗像肃清高",
]);

let writeQueue: Promise<void> = Promise.resolve();
const walks = new Map<string, DraftWalk | null>();

export function isScheduledDraftTitle(title: string | undefined): boolean {
  return SCHEDULED_TITLES.has(title ?? "");
}

export function publishableDraftBoxItems(snapshot: DraftBoxSnapshot): DraftBoxItem[] {
  return snapshot.items.filter((item) => !isScheduledDraftTitle(item.title));
}

/**
 * 把远程草稿箱的一页并进本地快照。
 * 从 offset 0 连续翻完之前只补上这一页；翻完才按远程结果整份替换，删掉本地多出来的编号。
 * 内容没变时 changed 为 false。
 */
export function applyDraftListPage(
  stored: DraftBoxSnapshot,
  walk: DraftWalk | null,
  page: DraftListPage,
): { snapshot: DraftBoxSnapshot; changed: boolean; walk: DraftWalk | null } {
  const items = page.items.flatMap((item) => {
    const normalized = normalizeItem(item);
    return normalized ? [normalized] : [];
  });
  const totalCount = normalizeCount(page.totalCount);
  let nextWalk: DraftWalk | null;
  if (page.offset === 0) {
    nextWalk = { totalCount, pages: new Map([[0, items]]) };
  } else if (walk && walk.totalCount === totalCount) {
    nextWalk = { totalCount, pages: new Map(walk.pages) };
    nextWalk.pages.set(page.offset, items);
  } else {
    nextWalk = null;
  }

  const complete =
    nextWalk !== null &&
    (totalCount === 0
      ? page.offset === 0
      : coveredCount(nextWalk.pages) >= totalCount);
  const snapshot = complete
    ? { total_count: totalCount, items: collectWalk(stored, nextWalk as DraftWalk) }
    : upsertPage(stored, items, totalCount);
  if (complete) nextWalk = null;
  return {
    snapshot: sortSnapshot(snapshot),
    changed: canonical(stored) !== canonical(snapshot),
    walk: nextWalk,
  };
}

export function removeDraftBoxItem(snapshot: DraftBoxSnapshot, mediaId: string): DraftBoxSnapshot {
  const items = snapshot.items.filter((item) => item.media_id !== mediaId);
  if (items.length === snapshot.items.length) return snapshot;
  return sortSnapshot({
    total_count: Math.max(0, snapshot.total_count - 1),
    items,
  });
}

export function upsertDraftBoxItem(
  snapshot: DraftBoxSnapshot,
  item: DraftBoxItemInput,
): DraftBoxSnapshot {
  const normalized = normalizeItem(item);
  if (!normalized) return snapshot;
  const exists = snapshot.items.some((current) => current.media_id === normalized.media_id);
  const items = snapshot.items.map((current) =>
    current.media_id === normalized.media_id ? mergeItem(current, normalized) : current,
  );
  if (!exists) items.push(normalized);
  return sortSnapshot({
    total_count: exists ? snapshot.total_count : snapshot.total_count + 1,
    items,
  });
}

export async function readDraftBox(
  file = boxFile(),
): Promise<{ synced: boolean; snapshot: DraftBoxSnapshot }> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as {
      total_count?: unknown;
      items?: unknown;
    };
    const items = Array.isArray(parsed.items)
      ? parsed.items.flatMap((item) => {
          if (!item || typeof item !== "object") return [];
          const normalized = normalizeItem(item as DraftBoxItemInput);
          return normalized ? [normalized] : [];
        })
      : [];
    const totalCount =
      typeof parsed.total_count === "number" && parsed.total_count >= 0
        ? Math.floor(parsed.total_count)
        : items.length;
    return { synced: true, snapshot: sortSnapshot({ total_count: totalCount, items }) };
  } catch {
    return { synced: false, snapshot: EMPTY };
  }
}

/** 远程 list 成功后调用。和本地文件比对，有变化才写。 */
export async function recordDraftListPage(page: DraftListPage, file = boxFile()): Promise<boolean> {
  return enqueue(async () => {
    const current = await readDraftBox(file);
    const applied = applyDraftListPage(current.snapshot, walks.get(file) ?? null, page);
    walks.set(file, applied.walk);
    if (!applied.changed && current.synced) return false;
    await writeDraftBox(file, applied.snapshot);
    return true;
  });
}

export async function forgetDraftBoxItem(mediaId: string, file = boxFile()): Promise<void> {
  await enqueue(async () => {
    const current = await readDraftBox(file);
    if (!current.synced) return;
    walks.set(file, null);
    const next = removeDraftBoxItem(current.snapshot, mediaId);
    if (canonical(next) === canonical(current.snapshot)) return;
    await writeDraftBox(file, next);
  });
}

export async function rememberDraftBoxItem(
  item: DraftBoxItemInput,
  file = boxFile(),
): Promise<void> {
  await enqueue(async () => {
    const current = await readDraftBox(file);
    walks.set(file, null);
    const next = upsertDraftBoxItem(current.snapshot, item);
    if (canonical(next) === canonical(current.snapshot)) return;
    await writeDraftBox(file, next);
  });
}

function upsertPage(
  stored: DraftBoxSnapshot,
  items: readonly DraftBoxItem[],
  totalCount: number,
): DraftBoxSnapshot {
  const byId = new Map(stored.items.map((item) => [item.media_id, item]));
  for (const item of items) byId.set(item.media_id, mergeItem(byId.get(item.media_id), item));
  return { total_count: totalCount, items: [...byId.values()] };
}

function collectWalk(stored: DraftBoxSnapshot, walk: DraftWalk): DraftBoxItem[] {
  const previous = new Map(stored.items.map((item) => [item.media_id, item]));
  const byId = new Map<string, DraftBoxItem>();
  const offsets = [...walk.pages.keys()].sort((left, right) => left - right);
  for (const offset of offsets) {
    for (const item of walk.pages.get(offset) ?? []) {
      byId.set(item.media_id, mergeItem(previous.get(item.media_id) ?? byId.get(item.media_id), item));
    }
  }
  return [...byId.values()];
}

function coveredCount(pages: ReadonlyMap<number, readonly DraftBoxItem[]>): number {
  const offsets = [...pages.keys()].sort((left, right) => left - right);
  let expect = 0;
  let count = 0;
  for (const offset of offsets) {
    if (offset !== expect) break;
    const size = pages.get(offset)?.length ?? 0;
    if (size === 0) break;
    count += size;
    expect += size;
  }
  return count;
}

function mergeItem(previous: DraftBoxItem | undefined, incoming: DraftBoxItem): DraftBoxItem {
  const sourcePath = incoming.sourcePath || previous?.sourcePath;
  return {
    media_id: incoming.media_id,
    update_time: incoming.update_time || previous?.update_time || 0,
    title: incoming.title || previous?.title || "",
    ...(sourcePath ? { sourcePath } : {}),
  };
}

function normalizeItem(input: DraftBoxItemInput): DraftBoxItem | undefined {
  const mediaId = input.media_id?.trim() ?? "";
  if (!MEDIA_ID.test(mediaId)) return undefined;
  const sourcePath = input.sourcePath?.replace(/\\/gu, "/").replace(/^\.\//u, "");
  const updateTime = input.update_time;
  return {
    media_id: mediaId,
    update_time:
      typeof updateTime === "number" && Number.isFinite(updateTime) ? Math.max(0, Math.floor(updateTime)) : 0,
    title: input.title?.trim() ?? "",
    ...(sourcePath && ARTICLE_PATH.test(sourcePath) ? { sourcePath } : {}),
  };
}

function normalizeCount(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

function sortSnapshot(snapshot: DraftBoxSnapshot): DraftBoxSnapshot {
  return {
    total_count: snapshot.total_count,
    items: snapshot.items
      .map((item) => mergeItem(undefined, item))
      .sort((left, right) => left.media_id.localeCompare(right.media_id)),
  };
}

function canonical(snapshot: DraftBoxSnapshot): string {
  return JSON.stringify(sortSnapshot(snapshot));
}

async function writeDraftBox(file: string, snapshot: DraftBoxSnapshot): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  await writeFile(temporary, `${JSON.stringify(sortSnapshot(snapshot), null, 2)}\n`);
  await rename(temporary, file);
}

function boxFile(): string {
  return join(workspaceRoot(), "data", "draft-box.json");
}

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(task, task);
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
