import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { workspaceRoot } from "../root.js";

export interface ScheduledDraft {
  media_id: string;
  title: string;
  seen_at: number;
}

const MEDIA_ID = /^[A-Za-z0-9_-]{8,256}$/u;

let writeQueue: Promise<void> = Promise.resolve();

export function scheduledDraftsPath(env: NodeJS.ProcessEnv = process.env): string {
  const custom = env.WECHAT_SCHEDULED_PATH?.trim();
  if (custom) return custom;
  return join(workspaceRoot(), "data", "scheduled-drafts.json");
}

export async function readScheduledDrafts(file: string): Promise<ScheduledDraft[]> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8")) as { items?: unknown };
    if (!Array.isArray(parsed.items)) return [];
    return parsed.items.flatMap((item) => {
      const normalized = normalize(item);
      return normalized ? [normalized] : [];
    });
  } catch {
    return [];
  }
}

export function rememberScheduledDraft(file: string, item: ScheduledDraft): Promise<void> {
  return enqueue(file, async (items) => {
    const next = items.filter((entry) => entry.media_id !== item.media_id);
    const normalized = normalize(item);
    if (normalized) next.push(normalized);
    return next;
  });
}

export function forgetScheduledDraft(file: string, mediaId: string): Promise<void> {
  return enqueue(file, async (items) => items.filter((entry) => entry.media_id !== mediaId));
}

function enqueue(
  file: string,
  change: (items: ScheduledDraft[]) => Promise<ScheduledDraft[]>,
): Promise<void> {
  const run = writeQueue.then(async () => {
    const current = await readScheduledDrafts(file);
    const next = (await change(current)).sort((left, right) =>
      left.media_id.localeCompare(right.media_id),
    );
    if (JSON.stringify(current) === JSON.stringify(next)) return;
    await mkdir(dirname(file), { recursive: true });
    const temporary = `${file}.${process.pid}.tmp`;
    await writeFile(temporary, `${JSON.stringify({ items: next }, null, 2)}\n`);
    await rename(temporary, file);
  });
  writeQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function normalize(value: unknown): ScheduledDraft | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as { media_id?: unknown; title?: unknown; seen_at?: unknown };
  const mediaId = typeof record.media_id === "string" ? record.media_id.trim() : "";
  if (!MEDIA_ID.test(mediaId)) return undefined;
  const seenAt = typeof record.seen_at === "number" && Number.isFinite(record.seen_at) ? record.seen_at : 0;
  return {
    media_id: mediaId,
    title: typeof record.title === "string" ? record.title.trim() : "",
    seen_at: Math.max(0, Math.floor(seenAt)),
  };
}
