import { ArticleFormatError } from "../errors.js";
import { DIGEST_MAX, TITLE_MAX, charLength } from "../limits.js";
import type { DraftArticleInput } from "../draft.js";
import { stripDraftMark } from "./draft-mark.js";

const SECTION = /^【[^】]+】$/u;

const BODY =
  "margin:0 0 14px;font-size:17px;line-height:1.9;color:#3a3a3a;letter-spacing:0.3px;text-align:left;";
const HEAD =
  "margin:28px 0 12px;font-size:17px;line-height:1.7;font-weight:700;color:#1f1f1f;text-align:left;";
const CI_TITLE =
  "margin:4px 0 2px;font-size:17px;line-height:1.7;font-weight:700;color:#1f1f1f;text-align:center;";
const CI_AUTHOR = "margin:0 0 16px;font-size:17px;line-height:1.7;color:#5c5348;text-align:center;";
const POEM_LINE =
  "margin:0;font-size:17px;line-height:2;color:#222;letter-spacing:0.4px;text-align:left;";
const POEM =
  "margin:0 0 10px;font-size:17px;line-height:2;color:#222;letter-spacing:0.4px;text-align:left;";
const POEM_CENTER =
  "margin:0 0 10px;font-size:17px;line-height:2;color:#222;letter-spacing:0.4px;text-align:center;";
const CI_TITLE_LINE = /^《[^》]+》$/u;
const CI_AUTHOR_LINE = /^\[[^\]]+\]\s+\S/u;
const CI_PREFACE_LINE = /^「[^」]*」$/u;
const CI_PREFACE =
  "margin:0 0 14px;font-size:15px;line-height:1.7;color:#6b6258;text-align:center;";

export interface SongciDraftOptions {
  thumbMediaId: string;
  title?: string;
  author?: string;
  digest?: string;
  contentSourceUrl?: string;
}

export interface PreparedDraft {
  article: DraftArticleInput;
  notes: string[];
}

export function articleFromSongciMarkdown(
  markdown: string,
  options: SongciDraftOptions,
): PreparedDraft {
  markdown = stripDraftMark(markdown);
  if (/!\[[^\]]*\]\([^)]+\)/.test(markdown) || /<img[\s>]/i.test(markdown)) {
    throw new ArticleFormatError("正文图片要先上传到公众号，不能直接写外链。");
  }
  const lines = markdown.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const headingIndex = lines.findIndex((line) => line.trim());
  const headingLine = headingIndex >= 0 ? lines[headingIndex] : undefined;
  if (!headingLine?.trim().startsWith("# ")) {
    throw new ArticleFormatError("文章第一行应为 # 标题。");
  }
  const heading = headingLine.trim().replace(/^#\s+/, "");
  const bodyLines = lines.slice(0, headingIndex).concat(lines.slice(headingIndex + 1));
  const blocks = paragraphs(bodyLines);
  if (blocks.length === 0) throw new ArticleFormatError("标题下面还没有正文。");

  const notes: string[] = [];
  const title = fitTitle(heading, options.title, notes);
  const first = blocks[0];
  const intro = first && !first[0]?.startsWith("【") ? first.join("") : "";
  const digest = fitDigest(intro, options.digest, notes);
  const content = render(blocks, isShiHeading(heading));
  return {
    article: {
      title,
      content,
      thumb_media_id: options.thumbMediaId,
      need_open_comment: 1,
      ...(options.author ? { author: options.author } : {}),
      ...(digest ? { digest } : {}),
      ...(options.contentSourceUrl ? { content_source_url: options.contentSourceUrl } : {}),
    },
    notes,
  };
}

export function publishTitleFromMarkdown(markdown: string): string | undefined {
  const line = stripDraftMark(markdown)
    .replace(/^\uFEFF/u, "")
    .split(/\r?\n/u)
    .find((item) => item.trim());
  if (!line?.trim().startsWith("# ")) return undefined;
  const heading = line.trim().replace(/^#\s+/u, "");
  try {
    return fitTitle(heading, undefined, []);
  } catch {
    return undefined;
  }
}

function fitTitle(heading: string, override: string | undefined, notes: string[]): string {
  if (override !== undefined) {
    const title = override.trim();
    if (!title) throw new ArticleFormatError("标题不能为空。");
    if (charLength(title) > TITLE_MAX) {
      throw new ArticleFormatError(
        `标题有 ${charLength(title)} 个字，公众号上限是 ${TITLE_MAX} 个字。`,
      );
    }
    return title;
  }
  const full = heading.trim();
  if (charLength(full) <= TITLE_MAX) return full;
  throw new ArticleFormatError(
    `标题有 ${charLength(full)} 个字，公众号上限是 ${TITLE_MAX} 个字。请缩短冒号后面的副题，保留前面的「宋词三百首鉴赏｜」「宋诗三百首鉴赏｜」「元诗一百首鉴赏｜」「元词一百首鉴赏｜」「元曲三百首鉴赏｜」「明诗一百首鉴赏｜」或「明词五十首鉴赏｜」。`,
  );
}

function fitDigest(intro: string, override: string | undefined, notes: string[]): string {
  const source = (override ?? intro).replace(/\s+/g, " ").trim();
  if (!source) return "";
  if (charLength(source) <= DIGEST_MAX) return source;
  if (override !== undefined) {
    throw new ArticleFormatError(
      `摘要有 ${charLength(source)} 个字，公众号上限是 ${DIGEST_MAX} 个字。`,
    );
  }
  const cut = Array.from(source).slice(0, DIGEST_MAX).join("");
  notes.push(`摘要已按 ${DIGEST_MAX} 个字截断。`);
  return cut;
}

function isShiHeading(heading: string): boolean {
  return (
    heading.startsWith("宋诗三百首鉴赏") ||
    heading.startsWith("元诗一百首鉴赏") ||
    heading.startsWith("明诗一百首鉴赏")
  );
}

function paragraphs(lines: string[]): string[][] {
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const raw of lines) {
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

function render(blocks: string[][], shi: boolean): string {
  const html = blocks.flatMap((block) => renderBlock(block, shi)).join("");
  return `<section style="padding:0 2px;">${html}</section>`;
}

function renderBlock(lines: string[], shi: boolean): string[] {
  let poem = false;
  let centerPoem = false;
  const html: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (line === "【宋诗原文】" || line === "【宋词原文】") {
      poem = true;
      centerPoem = shi || line === "【宋诗原文】";
      continue;
    }
    if (CI_TITLE_LINE.test(line) && CI_AUTHOR_LINE.test(lines[i + 1] ?? "")) {
      poem = true;
      centerPoem = shi;
    }
    if (SECTION.test(line)) {
      poem = false;
      centerPoem = false;
      html.push(paragraph(line, HEAD));
      continue;
    }
    if (poem && CI_TITLE_LINE.test(line)) {
      const author = lines[i + 1];
      const parts = [centeredParagraph(line, CI_TITLE)];
      if (author && CI_AUTHOR_LINE.test(author)) {
        parts.push(centeredParagraph(author, CI_AUTHOR));
        i += 1;
      }
      html.push(`<section style="text-align:center;">${parts.join("")}</section>`);
      continue;
    }
    if (poem && CI_AUTHOR_LINE.test(line)) {
      html.push(
        `<section style="text-align:center;">${centeredParagraph(line, CI_AUTHOR)}</section>`,
      );
      continue;
    }
    if (poem && CI_PREFACE_LINE.test(line)) {
      html.push(
        `<section style="text-align:center;">${centeredParagraph(line, CI_PREFACE)}</section>`,
      );
      continue;
    }
    if (poem && !centerPoem) {
      const clauses = splitCiClauses(line).map(escapeHtml);
      const linesHtml = clauses.map((clause, index) =>
        leftParagraph(clause, index === clauses.length - 1 ? POEM : POEM_LINE),
      );
      html.push(`<section style="text-align:left;">${linesHtml.join("")}</section>`);
      continue;
    }
    html.push(
      centerPoem ? centeredParagraph(line, POEM_CENTER) : paragraph(line, poem ? POEM : BODY),
    );
  }
  return html;
}

const CI_CLAUSE = /[。！？]/u;

/** 只在句末换行。逗号、顿号留在同一句里，例如「裁剪冰绡，轻叠数重，淡著燕脂匀注。」 */
function splitCiClauses(line: string): string[] {
  const clauses: string[] = [];
  let current = "";
  for (const char of line) {
    current += char;
    if (!CI_CLAUSE.test(char)) continue;
    const clause = current.trim();
    if (clause) clauses.push(clause);
    current = "";
  }
  const rest = current.trim();
  if (rest) clauses.push(rest);
  return clauses.length > 0 ? clauses : [line];
}

function paragraph(text: string, style: string): string {
  return leftParagraph(escapeHtml(text), style);
}

function leftParagraph(html: string, style: string): string {
  return `<p align="left" style="${style}">${html}</p>`;
}

function centeredParagraph(text: string, style: string): string {
  return `<p align="center" style="${style}">${escapeHtml(text)}</p>`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
