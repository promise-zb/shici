import { WechatApiError } from "./errors.js";
import type { WechatRequest } from "./client.js";

export interface QuotaApi {
  name: string;
  path: string;
}

export interface QuotaRow {
  name: string;
  path: string;
  dailyLimit: number;
  used: number;
  remain: number;
  rateCount: number;
  rateSeconds: number;
  error?: string;
}

interface QuotaResponse {
  quota?: { daily_limit?: number; used?: number; remain?: number };
  rate_limit?: { call_count?: number; refresh_second?: number };
}

/** 工作台实际会碰到的公众号接口。查询额度走 openapi/quota/get，不调用这些接口本身。 */
export const QUOTA_APIS: readonly QuotaApi[] = [
  { name: "获取草稿列表", path: "/cgi-bin/draft/batchget" },
  { name: "新增草稿", path: "/cgi-bin/draft/add" },
  { name: "更新草稿", path: "/cgi-bin/draft/update" },
  { name: "删除草稿", path: "/cgi-bin/draft/delete" },
  { name: "获取草稿详情", path: "/cgi-bin/draft/get" },
  { name: "获取草稿总数", path: "/cgi-bin/draft/count" },
  { name: "草稿箱开关设置", path: "/cgi-bin/draft/switch" },
  { name: "上传封面", path: "/cgi-bin/material/add_material" },
  { name: "上传正文图片", path: "/cgi-bin/media/uploadimg" },
];

export async function readApiQuotas(request: WechatRequest): Promise<QuotaRow[]> {
  const rows: QuotaRow[] = [];
  for (const item of QUOTA_APIS) {
    try {
      const data = await request<QuotaResponse>("/cgi-bin/openapi/quota/get", {
        json: { cgi_path: item.path },
      });
      const dailyLimit = data.quota?.daily_limit ?? 0;
      const used = data.quota?.used ?? 0;
      rows.push({
        name: item.name,
        path: item.path,
        dailyLimit,
        used,
        remain: data.quota?.remain ?? Math.max(0, dailyLimit - used),
        rateCount: data.rate_limit?.call_count ?? 0,
        rateSeconds: data.rate_limit?.refresh_second ?? 0,
      });
    } catch (error) {
      rows.push({
        name: item.name,
        path: item.path,
        dailyLimit: 0,
        used: 0,
        remain: 0,
        rateCount: 0,
        rateSeconds: 0,
        error: error instanceof WechatApiError ? error.errmsg : errorText(error),
      });
    }
  }
  return rows;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
