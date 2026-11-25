import { readFile } from "node:fs/promises";
import { articleFromSongciMarkdown } from "./songci.js";
import { ArticleFormatError, WechatApiError } from "../errors.js";
import type { WechatAccount } from "../account.js";

export interface AddSongciInput {
  markdown: string;
  coverMediaId?: string;
  title?: string;
  author?: string;
  digest?: string;
  contentSourceUrl?: string;
}

export async function readMarkdownFile(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, "utf8");
  } catch {
    throw new ArticleFormatError(`找不到文件：${filePath}`);
  }
}

export async function addSongciDraft(account: WechatAccount, input: AddSongciInput) {
  if (!input.coverMediaId) {
    throw new ArticleFormatError("缺少封面。请把这一篇的封面放到 img 目录，文件名与成稿相同。");
  }
  const prepared = articleFromSongciMarkdown(input.markdown, {
    thumbMediaId: input.coverMediaId,
    ...(input.title !== undefined ? { title: input.title } : {}),
    ...(input.author ? { author: input.author } : {}),
    ...(input.digest !== undefined ? { digest: input.digest } : {}),
    ...(input.contentSourceUrl ? { contentSourceUrl: input.contentSourceUrl } : {}),
  });
  const result = await account.draft.add([prepared.article]);
  if (!result.media_id) {
    throw new WechatApiError(-1, "没有返回 media_id", "/cgi-bin/draft/add");
  }
  return {
    media_id: result.media_id,
    title: prepared.article.title,
    digest: prepared.article.digest ?? "",
    notes: prepared.notes,
  };
}
