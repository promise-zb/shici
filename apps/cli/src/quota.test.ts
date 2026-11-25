import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WechatRequest } from "./client.js";
import { WechatApiError } from "./errors.js";
import { QUOTA_APIS, readApiQuotas } from "./quota.js";

describe("接口额度", () => {
  it("按名单查询，失败的接口单独记下来", async () => {
    const seen: string[] = [];
    const request: WechatRequest = async <T>(path: string, options?: { json?: unknown }) => {
      assert.equal(path, "/cgi-bin/openapi/quota/get");
      const cgi = (options?.json as { cgi_path?: string } | undefined)?.cgi_path ?? "";
      seen.push(cgi);
      if (cgi === "/cgi-bin/draft/switch") {
        throw new WechatApiError(76003, "cgi_path 不正确", path);
      }
      return {
        quota: { daily_limit: 1000, used: 12, remain: 988 },
        rate_limit: { call_count: 100, refresh_second: 60 },
      } as T;
    };
    const rows = await readApiQuotas(request);
    assert.deepEqual(
      seen,
      QUOTA_APIS.map((item) => item.path),
    );
    const list = rows.find((row) => row.path === "/cgi-bin/draft/batchget");
    assert.equal(list?.used, 12);
    assert.equal(list?.remain, 988);
    const broken = rows.find((row) => row.path === "/cgi-bin/draft/switch");
    assert.equal(broken?.error, "cgi_path 不正确");
  });
});
