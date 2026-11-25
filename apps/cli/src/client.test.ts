import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createWechatAccount } from "./account.js";
import { WechatApiError } from "./errors.js";

interface Call {
  url: string;
  body?: string;
  form: boolean;
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function mockFetch(handler: (call: Call, calls: Call[]) => Response): {
  fetch: typeof fetch;
  calls: Call[];
} {
  const calls: Call[] = [];
  const fetchImpl: typeof fetch = async (url, init) => {
    const call = {
      url: String(url),
      body: typeof init?.body === "string" ? init.body : undefined,
      form: typeof FormData !== "undefined" && init?.body instanceof FormData,
    };
    calls.push(call);
    return handler(call, calls);
  };
  return { fetch: fetchImpl, calls };
}

const config = { appId: "wx-test", appSecret: "secret" };

describe("公众号客户端", () => {
  it("token 失效时刷新一次再请求", async () => {
    const { fetch, calls } = mockFetch((call) => {
      if (call.url.includes("stable_token"))
        return jsonResponse({ access_token: "tok", expires_in: 7200 });
      const countCalls = calls.filter((item) => item.url.includes("/draft/count")).length;
      if (countCalls === 1) return jsonResponse({ errcode: 40001, errmsg: "invalid credential" });
      return jsonResponse({ total_count: 4 });
    });
    const account = createWechatAccount(config, { fetch });
    const result = await account.draft.count();
    assert.equal(result.total_count, 4);
    const tokenCalls = calls.filter((item) => item.url.includes("stable_token"));
    assert.equal(tokenCalls.length, 2);
    assert.match(tokenCalls[1]?.body ?? "", /"force_refresh":true/);
    assert.equal(calls.filter((item) => item.url.includes("/draft/count")).length, 2);
  });

  it("IP 不在白名单时给出中文说明，并且不反复重试", async () => {
    const { fetch, calls } = mockFetch((call) => {
      if (call.url.includes("stable_token"))
        return jsonResponse({ access_token: "tok", expires_in: 7200 });
      return jsonResponse({ errcode: 40164, errmsg: "invalid ip 1.2.3.4" });
    });
    const account = createWechatAccount(config, { fetch });
    await assert.rejects(
      () => account.draft.count(),
      (error: unknown) => {
        assert.ok(error instanceof WechatApiError);
        assert.match(error.message, /白名单/);
        return true;
      },
    );
    assert.equal(calls.length, 2);
  });

  it("更新草稿时 articles 是对象", async () => {
    const { fetch, calls } = mockFetch((call) => {
      if (call.url.includes("stable_token"))
        return jsonResponse({ access_token: "tok", expires_in: 7200 });
      return jsonResponse({ errcode: 0, errmsg: "ok" });
    });
    const account = createWechatAccount(config, { fetch });
    await account.draft.update(
      "mid",
      { title: "题", content: "<p>文</p>", thumb_media_id: "COVER" },
      1,
    );
    const update = calls.find((item) => item.url.includes("/draft/update"));
    const body = JSON.parse(update?.body ?? "{}") as { articles?: unknown; index?: number };
    assert.equal(Array.isArray(body.articles), false);
    assert.equal(body.index, 1);
    assert.equal((body.articles as { title: string }).title, "题");
  });

  it("标题超过 32 个字时不请求公众号", async () => {
    const { fetch, calls } = mockFetch(() => jsonResponse({}));
    const account = createWechatAccount(config, { fetch });
    assert.throws(
      () =>
        account.draft.add([
          { title: "题".repeat(33), content: "<p>文</p>", thumb_media_id: "COVER" },
        ]),
      /32/,
    );
    assert.equal(calls.length, 0);
  });

  it("上传封面走永久素材接口", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wechat-oa-"));
    const file = join(dir, "cover.png");
    await writeFile(
      file,
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        "base64",
      ),
    );
    try {
      const { fetch, calls } = mockFetch((call) => {
        if (call.url.includes("stable_token"))
          return jsonResponse({ access_token: "tok", expires_in: 7200 });
        return jsonResponse({ media_id: "img", url: "https://mmbiz.qpic.cn/x" });
      });
      const account = createWechatAccount(config, { fetch });
      const uploaded = await account.media.uploadCover(file);
      assert.equal(uploaded.media_id, "img");
      const upload = calls.find((item) => item.url.includes("/material/add_material"));
      assert.match(upload?.url ?? "", /type=image/);
      assert.equal(upload?.form, true);
      await assert.rejects(() => account.media.uploadCover(join(dir, "note.txt")), /jpg、png、gif/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
