import type { CatalogFilter, DraftListItem, LibraryItem } from "./types";

export type DraftCopy = {
  mediaIds: string[];
  updatedAt: number;
};

const STALE_GAP_MS = 2000;

export function draftCopies(records: readonly DraftListItem[]): Map<string, DraftCopy> {
  const copies = new Map<string, DraftCopy>();
  for (const record of records) {
    const path = record.sourcePath?.trim();
    if (!path) continue;
    const updatedAt = draftTime(record.update_time);
    const current = copies.get(path);
    if (!current) {
      copies.set(path, { mediaIds: [record.media_id], updatedAt });
      continue;
    }
    current.mediaIds.push(record.media_id);
    if (updatedAt > current.updatedAt) current.updatedAt = updatedAt;
  }
  return copies;
}

export function matchingDraft(
  item: LibraryItem,
  drafts: ReadonlyMap<string, DraftCopy>,
): DraftCopy | undefined {
  if (item.draftMediaId) {
    for (const copy of drafts.values()) {
      if (!copy.mediaIds.includes(item.draftMediaId)) continue;
      return { mediaIds: [item.draftMediaId], updatedAt: copy.updatedAt };
    }
  }
  if (!item.path) return undefined;
  return drafts.get(item.path);
}

export function isDraftStale(item: LibraryItem, copy: DraftCopy | undefined): boolean {
  if (!copy || !item.writtenAt) return false;
  // 只有本机编号、还没拿到公众号更新时间时，按待更新处理，方便直接写回原草稿。
  if (!copy.updatedAt) return true;
  return item.writtenAt > copy.updatedAt + STALE_GAP_MS;
}

export function articleStatus(
  item: LibraryItem,
  drafts: ReadonlyMap<string, DraftCopy>,
): CatalogFilter {
  const copy = matchingDraft(item, drafts);
  if (copy && !isDraftStale(item, copy)) return "drafted";
  return item.written ? "written" : "pending";
}

export function statusMark(
  item: LibraryItem,
  drafts: ReadonlyMap<string, DraftCopy>,
): { label: string; color: string } {
  const copy = matchingDraft(item, drafts);
  if (copy && isDraftStale(item, copy)) return { label: "待更新", color: "warning" };
  if (copy) return { label: "已入草稿", color: "processing" };
  if (item.written) return { label: "已成稿", color: "success" };
  return { label: "未成稿", color: "default" };
}

function draftTime(value: number | undefined): number {
  if (!value) return 0;
  return value < 1_000_000_000_000 ? value * 1000 : value;
}
