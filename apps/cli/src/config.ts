import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { packageRoot, workspaceRoot } from "./root.js";

export interface WechatConfig {
  appId: string;
  appSecret: string;
  author?: string;
}

function loadEnvFile(file: string): void {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

/** 已有环境变量优先。先读当前目录，再读 apps/cli/.env，最后读项目根目录的 .env。 */
export function loadEnv(): void {
  loadEnvFile(join(process.cwd(), ".env"));
  loadEnvFile(join(packageRoot(), ".env"));
  loadEnvFile(join(workspaceRoot(), ".env"));
}

/** 给本机页面看的配置状态。不返回 AppID 和 AppSecret。 */
export function publicStatus(env: NodeJS.ProcessEnv = process.env): {
  configured: boolean;
  author: string;
} {
  return {
    configured: Boolean(env.WECHAT_APP_ID?.trim() && env.WECHAT_APP_SECRET?.trim()),
    author: env.WECHAT_AUTHOR?.trim() ?? "",
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): WechatConfig {
  const appId = env.WECHAT_APP_ID?.trim();
  const appSecret = env.WECHAT_APP_SECRET?.trim();
  if (!appId || !appSecret) {
    throw new Error(
      "缺少 WECHAT_APP_ID 或 WECHAT_APP_SECRET。请把 apps/cli/.env.example 复制为 apps/cli/.env 再填写。",
    );
  }
  const author = env.WECHAT_AUTHOR?.trim();
  return {
    appId,
    appSecret,
    ...(author ? { author } : {}),
  };
}
