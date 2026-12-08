import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createWechatAccount } from "../account.js";
import { ArticleFormatError } from "../errors.js";
import { startServer } from "../server.js";
import { applyDraftPatch, readDraftPatch, type RemoteNewsItem } from "./draft-patch.js";
import { readScheduledDrafts } from "./scheduled-drafts.js";

const source: RemoteNewsItem = {
  title: "宋词三百首鉴赏｜《关雎》",
  author: "笺边",
  digest: "原来的摘要",
  content: "<p>正文</p>",
  content_source_url: "https://example.com/a",
  thumb_media_id: "COVER",
  show_cover_pic: 0,
  need_open_comment: 0,
  only_fans_can_comment: 0,
  article_type: "news",
  cover_info: { crop_percent_list: [{ ratio: "2.35_1", x1: "0", y1: "0.12", x2: "1", y2: "0.88" }] },
};

describe("草稿局部更新", () => {
  it("只改勾选的开关，封面裁剪和其余字段原样带回", () => {
    const article = applyDraftPatch(source, { need_open_comment: 1 });
    assert.equal(article.need_open_comment, 1);
    assert.equal(article.only_fans_can_comment, 0);
    assert.equal(article.author, "笺边");
    assert.equal(article.digest, "原来的摘要");
    assert.equal(article.content, "<p>正文</p>");
    assert.equal(article.thumb_media_id, "COVER");
    assert.equal(article.show_cover_pic, 0);
    assert.deepEqual(article.cover_info, source.cover_info);
  });

  it("封面编号是空的时候不传空值", () => {
    const article = applyDraftPatch({ ...source, thumb_media_id: "" }, { need_open_comment: 1 });
    assert.equal("thumb_media_id" in article, false);
  });

  it("没勾选任何项时拒绝", () => {
    assert.throws(() => readDraftPatch({}), ArticleFormatError);
  });

  it("接口按原稿更新，并记住定时发布的稿", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wechat-scheduled-"));
    const scheduledFile = join(dir, "scheduled.json");
    const fetchImpl: typeof fetch = async (url, init) => {
      const href = String(url);
      if (href.includes("stable_token")) {
        return json({ access_token: "tok", expires_in: 7200 });
      }
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
      if (href.includes("/draft/get")) {
        const mediaId = body.media_id;
        if (mediaId === "locked-id") {
          return json({
            news_item: [{ ...source, title: "定时稿", thumb_media_id: "COVER" }],
          });
        }
        return json({ news_item: [source] });
      }
      if (href.includes("/draft/update")) {
        const articles = body.articles as { need_open_comment?: number; cover_info?: unknown };
        assert.equal(Array.isArray(body.articles), false);
        assert.equal(articles.need_open_comment, 1);
        assert.deepEqual(articles.cover_info, source.cover_info);
        if ((articles as { title?: string }).title === "定时稿") {
          return json({ errcode: 53407, errmsg: "定时发布中，无法删除或修改" });
        }
        return json({ errcode: 0, errmsg: "ok" });
      }
      return json({ errcode: 0, errmsg: "ok" });
    };
    const server = await startServer({
      port: 0,
      env: {
        WECHAT_APP_ID: "wx",
        WECHAT_APP_SECRET: "sec",
        WECHAT_SCHEDULED_PATH: scheduledFile,
      },
      fetch: fetchImpl,
    });
    try {
      const opened = await fetch(`${server.url}/api/drafts/mid-ok/patch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ need_open_comment: 1 }),
      });
      const openedBody = (await opened.json()) as { ok: boolean; result?: string; title?: string };
      assert.equal(opened.status, 200);
      assert.equal(openedBody.ok, true);
      assert.equal(openedBody.result, "updated");
      assert.equal(openedBody.title, source.title);

      const locked = await fetch(`${server.url}/api/drafts/locked-id/patch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ need_open_comment: 1 }),
      });
      const lockedBody = (await locked.json()) as { result?: string; errcode?: number };
      assert.equal(locked.status, 200);
      assert.equal(lockedBody.result, "failed");
      assert.equal(lockedBody.errcode, 53407);

      const brush = await fetch(`${server.url}/api/drafts/brush`);
      const brushBody = (await brush.json()) as {
        fields?: { key: string; kind: string }[];
        scopes?: { id: string }[];
        scheduled?: { media_id: string; title: string }[];
      };
      assert.ok(brushBody.fields?.some((field) => field.key === "need_open_comment" && field.kind === "switch"));
      assert.ok(brushBody.scopes?.some((scope) => scope.id === "scheduled"));
      assert.equal(brushBody.scheduled?.[0]?.media_id, "locked-id");
      assert.equal(brushBody.scheduled?.[0]?.title, "定时稿");
      const stored = await readScheduledDrafts(scheduledFile);
      assert.equal(stored[0]?.media_id, "locked-id");
    } finally {
      await server.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("草稿局部更新客户端", () => {
  it("原稿没有正文时不调用更新接口", async () => {
    const account = createWechatAccount(
      { appId: "wx", appSecret: "sec" },
      {
        fetch: async (url) => {
          const href = String(url);
          if (href.includes("stable_token")) return json({ access_token: "tok", expires_in: 7200 });
          if (href.includes("/draft/get")) return json({ news_item: [{ title: "只有标题" }] });
          throw new Error("不应该发到更新接口");
        },
      },
    );
    await assert.rejects(() => account.draft.patch("mid", { need_open_comment: 1 }), /标题或正文/);
  });
});

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}
