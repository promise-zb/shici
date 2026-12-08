import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { kindOf, parseArticle, parseTableHeader } from "./parse.ts";
import type {
  CollectionDetail,
  CollectionIndex,
  CollectionSummary,
  Piece,
  ReviewState,
} from "./types.ts";

const REVIEW_ORDER: ReviewState[] = ["checked", "unchecked"];

const PREFERRED = [
  "shijing",
  "chuci",
  "hanshi",
  "weijinshi",
  "nanbeishi",
  "songci300",
  "songsi300",
  "yuanci100",
  "yuanshi100",
  "yuanqu300",
  "mingshi100",
  "mingci50",
];

const COVER_EXTENSIONS = [".jpg", ".jpeg", ".png", ".gif", ".webp"];

export async function buildIndex(collectionsRoot: string): Promise<CollectionIndex> {
  try {
    await access(collectionsRoot);
  } catch {
    throw new Error(`找不到文集目录：${collectionsRoot}`);
  }

  const collections: CollectionSummary[] = [];
  for (const review of REVIEW_ORDER) {
    let entries;
    try {
      entries = await readdir(join(collectionsRoot, review), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dir = join(collectionsRoot, review, entry.name);
      let table: string;
      try {
        table = await readFile(join(dir, "article-table.md"), "utf8");
      } catch {
        continue;
      }
      const header = parseTableHeader(table);
      let count = 0;
      try {
        const files = await readdir(join(dir, "article"));
        count = files.filter((name) => name.endsWith(".md")).length;
      } catch {
        count = 0;
      }
      collections.push({
        id: entry.name,
        title: header.title || entry.name,
        blurb: header.blurb,
        count,
        review,
      });
    }
  }

  collections.sort((a, b) => {
    const review = REVIEW_ORDER.indexOf(a.review) - REVIEW_ORDER.indexOf(b.review);
    if (review !== 0) return review;
    const left = orderOf(a.id);
    const right = orderOf(b.id);
    if (left !== right) return left - right;
    return a.title.localeCompare(b.title, "zh");
  });
  return { collections };
}

export async function locateCollection(
  collectionsRoot: string,
  id: string,
): Promise<{ dir: string; review: ReviewState } | undefined> {
  if (!/^[A-Za-z0-9_-]+$/u.test(id)) return undefined;
  for (const review of REVIEW_ORDER) {
    const dir = join(collectionsRoot, review, id);
    try {
      await access(join(dir, "article-table.md"));
      return { dir, review };
    } catch {
      // 换下一个分组。
    }
  }
  return undefined;
}

export async function buildCollection(
  collectionsRoot: string,
  id: string,
): Promise<CollectionDetail | undefined> {
  const located = await locateCollection(collectionsRoot, id);
  if (!located) return undefined;
  const { dir, review } = located;
  let table: string;
  try {
    table = await readFile(join(dir, "article-table.md"), "utf8");
  } catch {
    return undefined;
  }

  const header = parseTableHeader(table);
  let fileNames: string[] = [];
  try {
    fileNames = (await readdir(join(dir, "article"))).filter((name) => name.endsWith(".md"));
  } catch {
    fileNames = [];
  }
  const remaining = new Set(fileNames);
  const used = new Set<string>();
  const pieces: Piece[] = [];

  for (const raw of table.split("\n")) {
    const matched = /^(\d+)｜([^｜]+)｜(.+)$/u.exec(raw.trim());
    const indexText = matched?.[1];
    const author = matched?.[2]?.trim();
    const title = matched?.[3]?.trim();
    if (!indexText || !author || !title) continue;
    const index = Number(indexText);
    const numbered = `${indexText.padStart(3, "0")}-${title}-${author}.md`;
    const legacy = `${title}-${author}.md`;
    const fileName = remaining.has(numbered)
      ? numbered
      : remaining.has(legacy)
        ? legacy
        : undefined;
    if (!fileName) continue;
    remaining.delete(fileName);
    pieces.push(await readPiece(dir, fileName, { index, author, title }, used));
  }

  for (const fileName of [...remaining].toSorted((a, b) => a.localeCompare(b, "zh"))) {
    const parsed = splitFileName(fileName);
    pieces.push(await readPiece(dir, fileName, parsed, used));
  }

  return {
    id,
    title: header.title || id,
    blurb: header.blurb,
    kind: kindOf(header.title, id),
    review,
    pieces,
  };
}

async function readPiece(
  dir: string,
  fileName: string,
  meta: { index: number; author: string; title: string },
  used: Set<string>,
): Promise<Piece> {
  const markdown = await readFile(join(dir, "article", fileName), "utf8");
  const parsed = parseArticle(markdown);
  const stem = fileName.replace(/\.md$/iu, "");
  const numbered = /^(\d{3})-/u.exec(fileName)?.[1];
  const cover = await findCover(dir, stem);
  return {
    id: uniqueId(numbered ?? stem, stem, used),
    index: meta.index,
    author: meta.author,
    title: meta.title,
    heading: parsed.heading || meta.title,
    intro: parsed.intro,
    body: parsed.body,
    ...(cover ? { cover } : {}),
  };
}

function uniqueId(preferred: string, stem: string, used: Set<string>): string {
  let id = used.has(preferred) ? stem : preferred;
  let suffix = 2;
  while (used.has(id)) {
    id = `${stem}-${suffix}`;
    suffix += 1;
  }
  used.add(id);
  return id;
}

function splitFileName(fileName: string): { index: number; title: string; author: string } {
  const base = fileName.replace(/\.md$/iu, "");
  const numbered = /^(\d{3})-/u.exec(base);
  const index = numbered?.[1] ? Number(numbered[1]) : 0;
  const rest = numbered ? base.slice(4) : base;
  const dash = rest.lastIndexOf("-");
  if (dash <= 0 || dash === rest.length - 1) return { index, title: rest, author: "" };
  return { index, title: rest.slice(0, dash), author: rest.slice(dash + 1) };
}

async function findCover(dir: string, stem: string): Promise<string | undefined> {
  for (const ext of COVER_EXTENSIONS) {
    const name = `${stem}${ext}`;
    try {
      await access(join(dir, "img", name));
      return name;
    } catch {
      // 换下一个扩展名。
    }
  }
  return undefined;
}

function orderOf(id: string): number {
  const index = PREFERRED.indexOf(id);
  return index === -1 ? PREFERRED.length : index;
}
