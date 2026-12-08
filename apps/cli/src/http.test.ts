import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ArticleFormatError } from "./errors.js";
import { resolveWorkspaceFile } from "./root.js";
import { startServer } from "./server.js";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

describe("本机接口", () => {
  it("健康检查不需要公众号密钥", async () => {
    const server = await startServer({ port: 0, env: {} });
    try {
      const health = await fetch(`${server.url}/api/health`);
      const healthBody = (await health.json()) as { service?: string };
      assert.equal(healthBody.service, "wechat-oa");
      const tools = await fetch(`${server.url}/api/tools`);
      const listed = (await tools.json()) as { tools: Array<{ id: string }> };
      assert.ok(listed.tools.some((item) => item.id === "draft.add"));
      const missing = await fetch(`${server.url}/api/publish`, { method: "POST", body: "{}" });
      assert.equal(missing.status, 404);
    } finally {
      await server.close();
    }
  });

  it("新增草稿把宋词稿交给草稿接口", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (url, init) => {
      const href = String(url);
      calls.push(href);
      if (href.includes("stable_token"))
        return jsonResponse({ access_token: "tok", expires_in: 7200 });
      const body =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as { articles?: Array<{ title: string }> })
          : {};
      assert.equal(body.articles?.[0]?.title, "短标题");
      return jsonResponse({ media_id: "draft-1" });
    };
    const server = await startServer({
      port: 0,
      env: { WECHAT_APP_ID: "wx", WECHAT_APP_SECRET: "sec" },
      fetch: fetchImpl,
    });
    try {
      const response = await fetch(`${server.url}/api/drafts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          markdown: "# 短标题\n导语。\n\n【赏析】\n一句。\n",
          coverMediaId: "COVER",
        }),
      });
      const payload = (await response.json()) as { ok: boolean; media_id?: string; title?: string };
      assert.equal(response.status, 200);
      assert.equal(payload.ok, true);
      assert.equal(payload.media_id, "draft-1");
      assert.equal(payload.title, "短标题");
      assert.ok(calls.some((href) => href.includes("/draft/add")));
    } finally {
      await server.close();
    }
  });

  it("更新草稿不会先新建一篇", async () => {
    const calls: string[] = [];
    const fetchImpl: typeof fetch = async (url) => {
      const href = String(url);
      calls.push(href);
      if (href.includes("stable_token"))
        return jsonResponse({ access_token: "tok", expires_in: 7200 });
      return jsonResponse({ errcode: 0, errmsg: "ok" });
    };
    const server = await startServer({
      port: 0,
      env: { WECHAT_APP_ID: "wx", WECHAT_APP_SECRET: "sec" },
      fetch: fetchImpl,
    });
    try {
      const response = await fetch(`${server.url}/api/drafts/mid`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          markdown: "# 短标题\n导语。\n\n【赏析】\n一句。\n",
          coverMediaId: "COVER",
        }),
      });
      assert.equal(response.status, 200);
      assert.equal(
        calls.some((href) => href.includes("/draft/add")),
        false,
      );
      assert.ok(calls.some((href) => href.includes("/draft/update")));
    } finally {
      await server.close();
    }
  });

  it("本机页面可以预览成稿，且不返回密钥", async () => {
    const server = await startServer({
      port: 0,
      env: {
        WECHAT_APP_ID: "wxid",
        WECHAT_APP_SECRET: "super-secret",
        WECHAT_AUTHOR: "笺边",
      },
    });
    try {
      const page = await fetch(server.url);
      const html = await page.text();
      assert.equal(page.status, 200);
      assert.match(page.headers.get("content-type") ?? "", /text\/html/);
      assert.match(html, /公众号工作台/);

      const status = await fetch(`${server.url}/api/local/status`);
      const statusBody = (await status.json()) as {
        configured?: boolean;
        author?: string;
      };
      assert.equal(statusBody.configured, true);
      assert.equal(statusBody.author, "笺边");
      assert.equal(JSON.stringify(statusBody).includes("super-secret"), false);
      assert.equal(JSON.stringify(statusBody).includes("wxid"), false);

      const articles = await fetch(`${server.url}/api/local/articles`);
      const library = (await articles.json()) as {
        total: number;
        written: number;
        items: Array<{
          collection?: string;
          index: number;
          title: string;
          author: string;
          written: boolean;
          path?: string;
          publishTitle?: string;
          coverPath?: string;
          createdAt?: number;
          writtenAt?: number;
        }>;
      };
      assert.equal(articles.status, 200);
      assert.ok(library.total >= 280);
      assert.ok(library.written >= 1);
      const first = library.items.find(
        (item) => item.collection === "songci300" && item.index === 1,
      );
      const poem = library.items.find(
        (item) => item.collection === "songsi300" && item.index === 1,
      );
      assert.equal(poem?.title, "感流亡·谪居岁云暮");
      assert.equal(poem?.author, "王禹偁");
      assert.equal(poem?.written, true);
      assert.equal(poem?.path, "collections/checked/songsi300/article/001-感流亡·谪居岁云暮-王禹偁.md");
      assert.equal(
        poem?.coverPath,
        "collections/checked/songsi300/img/001-感流亡·谪居岁云暮-王禹偁.jpg",
      );
      assert.equal(first?.title, "宴山亭·裁剪冰绡");
      assert.equal(first?.author, "赵佶");
      assert.equal(first?.written, true);
      assert.equal(first?.path, "collections/checked/songci300/article/001-宴山亭·裁剪冰绡-赵佶.md");
      assert.equal(first?.coverPath, "collections/checked/songci300/img/001-宴山亭·裁剪冰绡-赵佶.jpg");

      const preview = await fetch(
        `${server.url}/api/local/preview?path=${encodeURIComponent("collections/checked/songci300/article/001-宴山亭·裁剪冰绡-赵佶.md")}`,
      );
      const previewBody = (await preview.json()) as {
        ok?: boolean;
        html?: string;
        title?: string;
        coverPath?: string;
      };
      assert.equal(preview.status, 200);
      assert.equal(previewBody.ok, true);
      assert.match(previewBody.title ?? "", /宴山亭/);
      assert.equal(first?.publishTitle, previewBody.title);
      assert.equal(typeof first?.createdAt, "number");
      assert.equal(typeof first?.writtenAt, "number");
      assert.match(previewBody.html ?? "", /裁剪冰绡/);
      assert.equal(previewBody.coverPath, "collections/checked/songci300/img/001-宴山亭·裁剪冰绡-赵佶.jpg");
      assert.equal((previewBody.html ?? "").includes("preview"), false);

      const cover = await fetch(
        `${server.url}/api/local/cover?path=${encodeURIComponent("collections/checked/songci300/img/001-宴山亭·裁剪冰绡-赵佶.jpg")}`,
      );
      assert.equal(cover.status, 200);
      assert.match(cover.headers.get("content-type") ?? "", /image\/jpeg/);
      const blockedCover = await fetch(
        `${server.url}/api/local/cover?path=${encodeURIComponent("collections/checked/songci300/article/001-宴山亭·裁剪冰绡-赵佶.md")}`,
      );
      assert.equal(blockedCover.status, 400);

      const outside = await fetch(
        `${server.url}/api/local/preview?path=${encodeURIComponent("collections/checked/songci300/reference.md")}`,
      );
      assert.equal(outside.status, 400);
      const missing = await fetch(`${server.url}/api/local/preview`);
      assert.equal(missing.status, 400);
    } finally {
      await server.close();
    }
  });

  it("接口不能读取项目以外的文件", () => {
    assert.throws(() => resolveWorkspaceFile("/etc/passwd"), ArticleFormatError);
    assert.throws(() => resolveWorkspaceFile("../.env"), ArticleFormatError);
    assert.throws(() => resolveWorkspaceFile("apps/cli/.env"), /环境变量/);
  });
});
