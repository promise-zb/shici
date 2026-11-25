import { WechatApiError, hintFor, isExpiredToken } from "./errors.js";
import type { WechatConfig } from "./config.js";

const TOKEN_PATH = "/cgi-bin/stable_token";

export interface RequestOptions {
  method?: "GET" | "POST";
  query?: Record<string, string>;
  json?: unknown;
  form?: () => FormData;
}

export type WechatRequest = <T>(path: string, options?: RequestOptions) => Promise<T>;

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  errcode?: number;
  errmsg?: string;
}

export function createWechatRequest(
  config: WechatConfig,
  fetchImpl: typeof fetch = globalThis.fetch,
): WechatRequest {
  let token = "";
  let expiresAt = 0;

  async function accessToken(force: boolean): Promise<string> {
    if (!force && token && Date.now() < expiresAt) return token;
    const response = await fetchImpl(`https://api.weixin.qq.com${TOKEN_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        grant_type: "client_credential",
        appid: config.appId,
        secret: config.appSecret,
        force_refresh: force,
      }),
    });
    const data = await readJson<TokenResponse>(response, TOKEN_PATH);
    assertOk(data, TOKEN_PATH);
    if (!data.access_token) {
      throw new WechatApiError(-1, "没有返回 access_token", TOKEN_PATH);
    }
    token = data.access_token;
    const expiresIn = data.expires_in ?? 7200;
    expiresAt = Date.now() + Math.max(30, expiresIn - 120) * 1000;
    return token;
  }

  return async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const current = await accessToken(attempt > 0);
      const data = await call<T & { errcode?: number }>(fetchImpl, path, current, options);
      const code = errorCode(data);
      if (code !== undefined && isExpiredToken(code) && attempt === 0) continue;
      assertOk(data, path);
      return data;
    }
    throw new WechatApiError(40001, "access_token 无效", path, hintFor(40001));
  };
}

async function call<T>(
  fetchImpl: typeof fetch,
  path: string,
  token: string,
  options: RequestOptions,
): Promise<T> {
  const url = new URL(`https://api.weixin.qq.com${path}`);
  url.searchParams.set("access_token", token);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    url.searchParams.set(key, value);
  }
  const method = options.method ?? "POST";
  const headers = new Headers();
  const init: RequestInit = { method, headers };
  if (options.form) {
    init.body = options.form();
  } else if (options.json !== undefined) {
    headers.set("content-type", "application/json; charset=utf-8");
    init.body = JSON.stringify(options.json);
  }
  const response = await fetchImpl(url, init);
  return readJson<T>(response, path);
}

async function readJson<T>(response: Response, path: string): Promise<T> {
  const text = await response.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      `公众号接口返回的不是 JSON（HTTP ${response.status}，${path}）：${text.slice(0, 180)}`,
    );
  }
}

function errorCode(data: { errcode?: number }): number | undefined {
  if (data.errcode === undefined || data.errcode === 0) return undefined;
  return Number(data.errcode);
}

function assertOk(data: { errcode?: number; errmsg?: string }, path: string): void {
  const code = errorCode(data);
  if (code === undefined) return;
  throw new WechatApiError(code, data.errmsg || "未知错误", path, hintFor(code));
}
