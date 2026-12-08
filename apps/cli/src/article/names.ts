import { access } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { ArticleFormatError } from "../errors.js";
import { resolveWorkspaceFile, workspaceRoot } from "../root.js";

const COVER_EXTENSIONS = [".jpg", ".jpeg", ".png", ".gif"] as const;

/** 只允许读某一套文稿的封面，避免把文章或其他文件当成图片。 */
const COVER_PATH = /^collections\/(?:checked|unchecked)\/[^/]+\/img\/[^/]+\.(jpg|jpeg|png|gif)$/iu;

export function indexedArticleName(index: number, title: string, author: string): string {
  return `${String(index).padStart(3, "0")}-${title}-${author}.md`;
}

export function splitArticleFileName(fileName: string): { title: string; author: string } {
  const base = fileName.replace(/\.md$/iu, "").replace(/^\d{3}-/u, "");
  const dash = base.lastIndexOf("-");
  if (dash <= 0 || dash === base.length - 1) return { title: base, author: "" };
  return { title: base.slice(0, dash), author: base.slice(dash + 1) };
}

/** 成稿 `article/001-词牌·起句-作者.md` 对应 `img/001-词牌·起句-作者.jpg`。 */
export async function findPairedCover(articleFile: string): Promise<string | undefined> {
  if (basename(dirname(articleFile)) !== "article") return undefined;
  const stem = basename(articleFile).replace(/\.md$/iu, "");
  const imgDir = join(dirname(dirname(articleFile)), "img");
  for (const ext of COVER_EXTENSIONS) {
    const candidate = join(imgDir, `${stem}${ext}`);
    try {
      await access(candidate);
      return candidate;
    } catch {
      // 换下一个扩展名。
    }
  }
  return undefined;
}

export function toWorkspacePath(file: string): string {
  return relative(workspaceRoot(), file).split("\\").join("/");
}

export function resolveCoverFile(input: string): string {
  const file = resolveWorkspaceFile(input);
  const rel = toWorkspacePath(file);
  if (!COVER_PATH.test(rel)) {
    throw new ArticleFormatError("只能读取 collections 里某一套的封面。");
  }
  return file;
}
