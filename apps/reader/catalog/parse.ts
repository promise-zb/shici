import type { PieceKind } from "./types.ts";

const SECTION = /^【[^】]+】$/u;

export function kindOf(title: string, id: string): PieceKind {
  if (title.includes("曲") || id.includes("qu")) return "qu";
  if (title.includes("诗") || title.includes("辞") || id.includes("shi") || id === "chuci") return "shi";
  return "ci";
}

export function parseTableHeader(table: string): { title: string; blurb: string } {
  const lines = table.replace(/^\uFEFF/u, "").split(/\r?\n/u);
  let title = "";
  const blurb: string[] = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      if (blurb.length > 0) break;
      continue;
    }
    if (!title && line.startsWith("# ")) {
      title = line.replace(/^#\s+/u, "").trim();
      continue;
    }
    if (line.startsWith(">") || line.startsWith("---") || /^\d+｜/u.test(line)) break;
    if (title) blurb.push(line);
  }
  return { title, blurb: blurb.join("") };
}

export interface ParsedArticle {
  heading: string;
  intro: string;
  body: string;
}

/** 去掉公众号草稿标记，拆出标题、导语和其余正文。 */
export function parseArticle(markdown: string): ParsedArticle {
  const cleaned = markdown
    .replace(/^\uFEFF/u, "")
    .replace(/<!--[\s\S]*?-->/gu, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  const lines = cleaned.split("\n");
  let start = 0;
  while (start < lines.length && !lines[start]?.trim()) start += 1;
  const first = lines[start]?.trim() ?? "";
  let heading = "";
  let rest = lines.slice(start);
  if (first.startsWith("# ")) {
    heading = first.replace(/^#\s+/u, "").trim();
    rest = lines.slice(start + 1);
  }

  let index = 0;
  while (index < rest.length && !rest[index]?.trim()) index += 1;
  const paragraph: string[] = [];
  while (index < rest.length && rest[index]?.trim()) {
    paragraph.push(rest[index]?.trim() ?? "");
    index += 1;
  }
  const opening = paragraph[0] ?? "";
  const isPoem = /^《[^》]+》$/u.test(opening) || /^【[^】]+】$/u.test(opening);
  const intro = isPoem ? "" : paragraph.join("");
  const body = (isPoem ? rest : rest.slice(index)).join("\n").trim();
  return { heading, intro, body };
}

export function paragraphBlocks(markdown: string): string[][] {
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const raw of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) {
      if (current.length > 0) blocks.push(current);
      current = [];
      continue;
    }
    current.push(line);
  }
  if (current.length > 0) blocks.push(current);
  return blocks;
}

export function dynastyOf(markdown: string): string {
  return /^\[([^\]]+)\]\s+\S/mu.exec(markdown)?.[1] ?? "";
}

export function isSectionHeading(line: string): boolean {
  return SECTION.test(line);
}
