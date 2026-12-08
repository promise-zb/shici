import {
  applyDraftPatch,
  readDraftPatch,
  type DraftPatch,
  type RemoteNewsItem,
} from "./article/draft-patch.js";
import type { WechatRequest } from "./client.js";
import { ArticleFormatError, WechatApiError } from "./errors.js";
import {
  AUTHOR_MAX,
  CONTENT_MAX,
  CONTENT_MAX_BYTES,
  DIGEST_MAX,
  TITLE_MAX,
  assertMaxChars,
} from "./limits.js";

export interface DraftArticleInput {
  title: string;
  content: string;
  thumb_media_id: string;
  author?: string;
  digest?: string;
  content_source_url?: string;
  need_open_comment?: 0 | 1;
  only_fans_can_comment?: 0 | 1;
}

export interface DraftNewsItem {
  title?: string;
  author?: string;
  digest?: string;
  content?: string;
  content_source_url?: string;
  thumb_media_id?: string;
  url?: string;
}

export interface DraftDetail {
  news_item: DraftNewsItem[];
}

export interface DraftListItem {
  media_id: string;
  update_time: number;
  content?: { news_item?: DraftNewsItem[] };
}

export interface DraftList {
  total_count: number;
  item_count: number;
  item?: DraftListItem[];
}

export interface DraftPatchOutcome {
  ok: boolean;
  title: string;
  errcode?: number;
  error?: string;
}

export function createDraft(request: WechatRequest) {
  return {
    add(articles: DraftArticleInput[]) {
      validateArticles(articles);
      return request<{ media_id: string }>("/cgi-bin/draft/add", {
        json: { articles: articles.map(compactArticle) },
      });
    },
    get(mediaId: string) {
      return request<DraftDetail>("/cgi-bin/draft/get", { json: { media_id: mediaId } });
    },
    update(mediaId: string, article: DraftArticleInput, index = 0) {
      validateArticles([article]);
      // 微信这个接口的 articles 是单个对象，不是数组。
      return request<{ errcode: number; errmsg: string }>("/cgi-bin/draft/update", {
        json: { media_id: mediaId, index, articles: compactArticle(article) },
      });
    },
    delete(mediaId: string) {
      return request<{ errcode: number; errmsg: string }>("/cgi-bin/draft/delete", {
        json: { media_id: mediaId },
      });
    },
    list(offset: number, count: number, noContent = true) {
      if (count < 1 || count > 20) throw new ArticleFormatError("列表数量要在 1 到 20 之间。");
      return request<DraftList>("/cgi-bin/draft/batchget", {
        json: { offset, count, no_content: noContent ? 1 : 0 },
      });
    },
    count() {
      return request<{ total_count: number }>("/cgi-bin/draft/count", { method: "GET" });
    },
    async patch(mediaId: string, patch: DraftPatch, index = 0): Promise<DraftPatchOutcome> {
      readDraftPatch({ ...patch });
      let title = "";
      try {
        const detail = await request<{ news_item?: RemoteNewsItem[] }>("/cgi-bin/draft/get", {
          json: { media_id: mediaId },
        });
        const item = detail.news_item?.[index];
        if (!item) throw new ArticleFormatError("这篇草稿里没有这一条图文。");
        title = item.title?.trim() ?? "";
        const articles = applyDraftPatch(item, patch);
        await request("/cgi-bin/draft/update", {
          json: { media_id: mediaId, index, articles },
        });
        return { ok: true, title };
      } catch (error) {
        if (error instanceof ArticleFormatError) throw error;
        if (error instanceof WechatApiError) {
          return { ok: false, title, errcode: error.errcode, error: error.message };
        }
        throw error;
      }
    },
  };
}

function validateArticles(articles: DraftArticleInput[]): void {
  if (articles.length < 1 || articles.length > 8) {
    throw new ArticleFormatError("一篇草稿里要有 1 到 8 篇图文。");
  }
  for (const article of articles) {
    assertMaxChars("标题", article.title, TITLE_MAX);
    if (article.author) assertMaxChars("作者", article.author, AUTHOR_MAX);
    if (article.digest) assertMaxChars("摘要", article.digest, DIGEST_MAX);
    assertMaxChars("正文", article.content, CONTENT_MAX);
    if (Buffer.byteLength(article.content) >= CONTENT_MAX_BYTES) {
      throw new ArticleFormatError("正文超过 1MB。");
    }
    if (!article.thumb_media_id) {
      throw new ArticleFormatError(
        "图文草稿需要封面。请先上传永久图片素材，把 media_id 传给封面。",
      );
    }
    if (article.content_source_url && Buffer.byteLength(article.content_source_url) > 1024) {
      throw new ArticleFormatError("原文链接超过 1KB。");
    }
  }
}

function compactArticle(article: DraftArticleInput): DraftArticleInput {
  return {
    title: article.title,
    content: article.content,
    thumb_media_id: article.thumb_media_id,
    ...(article.author ? { author: article.author } : {}),
    ...(article.digest ? { digest: article.digest } : {}),
    ...(article.content_source_url ? { content_source_url: article.content_source_url } : {}),
    ...(article.need_open_comment !== undefined
      ? { need_open_comment: article.need_open_comment }
      : {}),
    ...(article.only_fans_can_comment !== undefined
      ? { only_fans_can_comment: article.only_fans_can_comment }
      : {}),
  };
}
