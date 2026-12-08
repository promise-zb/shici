import { ArticleFormatError } from "../errors.js";
import { AUTHOR_MAX, DIGEST_MAX, assertMaxChars } from "../limits.js";

export type BrushScope = "one" | "some" | "all" | "scheduled";

export interface BrushField {
  key: string;
  label: string;
  kind: "switch" | "text";
  group: "开关" | "填写";
  on?: string;
  off?: string;
  placeholder?: string;
  max?: number;
  defaultValue?: 0 | 1 | string;
}

export const brushFields: readonly BrushField[] = [
  {
    key: "need_open_comment",
    label: "留言",
    kind: "switch",
    group: "开关",
    on: "开启",
    off: "关闭",
    defaultValue: 1,
  },
  {
    key: "only_fans_can_comment",
    label: "谁可以留言",
    kind: "switch",
    group: "开关",
    on: "仅粉丝",
    off: "所有人",
    defaultValue: 0,
  },
  {
    key: "author",
    label: "作者",
    kind: "text",
    group: "填写",
    placeholder: "留空会把作者清掉",
    max: AUTHOR_MAX,
    defaultValue: "",
  },
  {
    key: "digest",
    label: "摘要",
    kind: "text",
    group: "填写",
    placeholder: "留空会把摘要清掉",
    max: DIGEST_MAX,
    defaultValue: "",
  },
  {
    key: "content_source_url",
    label: "阅读原文",
    kind: "text",
    group: "填写",
    placeholder: "https://",
    defaultValue: "",
  },
];

export const brushScopes: readonly { id: BrushScope; label: string; detail: string }[] = [
  { id: "one", label: "某一篇", detail: "只改选中的这一篇草稿" },
  { id: "some", label: "选中的几篇", detail: "只改下面勾选的草稿" },
  { id: "all", label: "全部草稿", detail: "草稿箱里目前能读到的每一篇" },
  { id: "scheduled", label: "定时发布", detail: "上次处理时微信标明正在定时发布的稿" },
];

export interface DraftPatch {
  need_open_comment?: 0 | 1;
  only_fans_can_comment?: 0 | 1;
  author?: string;
  digest?: string;
  content_source_url?: string;
}

export interface RemoteNewsItem {
  title?: string;
  author?: string;
  digest?: string;
  content?: string;
  content_source_url?: string;
  thumb_media_id?: string;
  show_cover_pic?: number;
  need_open_comment?: number;
  only_fans_can_comment?: number;
  article_type?: string;
  cover_info?: unknown;
  image_info?: unknown;
  product_info?: unknown;
}

const SWITCH_KEYS = new Set(["need_open_comment", "only_fans_can_comment"]);
const TEXT_KEYS = new Set(["author", "digest", "content_source_url"]);

export function readDraftPatch(body: Record<string, unknown>): DraftPatch {
  const patch: DraftPatch = {};
  if ("need_open_comment" in body) patch.need_open_comment = readBit(body.need_open_comment, "留言");
  if ("only_fans_can_comment" in body) {
    patch.only_fans_can_comment = readBit(body.only_fans_can_comment, "谁可以留言");
  }
  if ("author" in body) patch.author = readText(body.author, "作者", AUTHOR_MAX);
  if ("digest" in body) patch.digest = readText(body.digest, "摘要", DIGEST_MAX);
  if ("content_source_url" in body) {
    patch.content_source_url = readText(body.content_source_url, "阅读原文");
    if (patch.content_source_url && Buffer.byteLength(patch.content_source_url) > 1024) {
      throw new ArticleFormatError("阅读原文超过 1KB。");
    }
  }
  for (const key of Object.keys(body)) {
    if (key === "index") continue;
    if (!SWITCH_KEYS.has(key) && !TEXT_KEYS.has(key)) {
      throw new ArticleFormatError(`还不支持修改「${key}」。`);
    }
  }
  if (Object.keys(patch).length === 0) {
    throw new ArticleFormatError("先勾选要修改的项。");
  }
  return patch;
}

/** 用原稿拼出更新正文，只覆盖这次勾选的字段。封面裁剪和正文原样带回。 */
export function applyDraftPatch(item: RemoteNewsItem, patch: DraftPatch): Record<string, unknown> {
  const title = item.title?.trim() ?? "";
  const content = item.content ?? "";
  if (!title || !content) throw new ArticleFormatError("草稿缺少标题或正文，不能改。");
  const article: Record<string, unknown> = {
    title,
    author: patch.author !== undefined ? patch.author : (item.author ?? ""),
    digest: patch.digest !== undefined ? patch.digest : (item.digest ?? ""),
    content,
    content_source_url:
      patch.content_source_url !== undefined
        ? patch.content_source_url
        : (item.content_source_url ?? ""),
    need_open_comment:
      patch.need_open_comment !== undefined ? patch.need_open_comment : bit(item.need_open_comment),
    only_fans_can_comment:
      patch.only_fans_can_comment !== undefined
        ? patch.only_fans_can_comment
        : bit(item.only_fans_can_comment),
  };
  const thumb = item.thumb_media_id?.trim() ?? "";
  if (thumb) article.thumb_media_id = thumb;
  if (typeof item.show_cover_pic === "number") article.show_cover_pic = item.show_cover_pic;
  if (item.article_type) article.article_type = item.article_type;
  if (item.cover_info) article.cover_info = item.cover_info;
  if (item.image_info) article.image_info = item.image_info;
  if (item.product_info) article.product_info = item.product_info;
  return article;
}

function readBit(value: unknown, label: string): 0 | 1 {
  if (value === 0 || value === 1) return value;
  throw new ArticleFormatError(`${label}只能是开或关。`);
}

function readText(value: unknown, label: string, max?: number): string {
  if (typeof value !== "string") throw new ArticleFormatError(`${label}要是一段文字。`);
  const text = value.trim();
  if (max !== undefined) assertMaxChars(label, text, max);
  return text;
}

function bit(value: number | undefined): 0 | 1 {
  return value === 1 ? 1 : 0;
}
