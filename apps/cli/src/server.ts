import { readFile, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import { addSongciDraft, readMarkdownFile } from "./article/add.js";
import {
  forgetDraftBoxItem,
  publishableDraftBoxItems,
  readDraftBox,
  recordDraftListPage,
  rememberDraftBoxItem,
} from "./article/draft-box.js";
import { annotateDraftItems, forgetDraftLink, storedDraftLinks } from "./article/draft-links.js";
import { clearDraftMediaIdInArticles, writeDraftMediaId } from "./article/draft-mark.js";
import { listSongciLibrary, previewSongciArticle } from "./article/library.js";
import { findPairedCover, resolveCoverFile, toWorkspacePath } from "./article/names.js";
import { brushFields, brushScopes, readDraftPatch } from "./article/draft-patch.js";
import {
  forgetScheduledDraft,
  rememberScheduledDraft,
  readScheduledDrafts,
  scheduledDraftsPath,
} from "./article/scheduled-drafts.js";
import { articleFromSongciMarkdown } from "./article/songci.js";
import { createWechatAccount, type WechatAccount } from "./account.js";
import { loadConfig, publicStatus, type WechatConfig } from "./config.js";
import { ArticleFormatError, WechatApiError } from "./errors.js";
import { httpRoutes, matchRoute } from "./http-routes.js";
import { packageRoot, resolveWorkspaceFile } from "./root.js";

export interface ServerOptions {
  port?: number;
  host?: string;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
}

export interface RunningServer {
  url: string;
  close(): Promise<void>;
}

interface App {
  account: WechatAccount;
  config: WechatConfig;
}

export async function startServer(options: ServerOptions = {}): Promise<RunningServer> {
  const env = options.env ?? process.env;
  const host = options.host ?? env.WECHAT_HOST ?? "127.0.0.1";
  const port = options.port ?? Number(env.WECHAT_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("WECHAT_PORT 不是有效端口。");
  }
  if (host !== "127.0.0.1" && host !== "localhost" && env.WECHAT_ALLOW_REMOTE !== "1") {
    throw new Error("服务只监听本机。若要监听其他地址，请设置 WECHAT_ALLOW_REMOTE=1。");
  }

  let cached: App | undefined;
  const app = async () => {
    if (!cached) {
      const config = loadConfig(env);
      cached = { config, account: createWechatAccount(config, { fetch: options.fetch }) };
    }
    return cached;
  };

  const server = createServer((req, res) => {
    void handle(req, res, app, env).catch((error: unknown) => sendError(res, error));
  });
  await new Promise<void>((done, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => done());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("没有拿到监听端口。");
  return {
    url: `http://${host}:${address.port}`,
    close: () =>
      new Promise((done, reject) => server.close((error) => (error ? reject(error) : done()))),
  };
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  app: () => Promise<App>,
  env: NodeJS.ProcessEnv,
): Promise<void> {
  applyCors(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  const method = req.method ?? "GET";
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  if (method === "GET" && !url.pathname.startsWith("/api")) {
    if (await serveDist(url.pathname, res)) return;
    if (url.pathname !== "/" && (await serveDist("/", res))) return;
  }
  if (method === "GET" && url.pathname === "/api/local/cover") {
    await sendCover(url, res);
    return;
  }
  const matched = matchRoute(method, url.pathname);
  if (!matched) {
    send(res, 404, { ok: false, error: "没有这个接口", path: url.pathname });
    return;
  }
  if (matched.route.id === "page") {
    await sendPage(res);
    return;
  }
  const body = method === "GET" || method === "DELETE" ? {} : parseJson(await readBody(req));
  const data = await dispatch(matched.route.id, matched.params, url, body, app, env);
  send(res, 200, { ok: true, ...data });
}

async function dispatch(
  id: string,
  params: Record<string, string>,
  url: URL,
  body: Record<string, unknown>,
  app: () => Promise<App>,
  env: NodeJS.ProcessEnv,
): Promise<Record<string, unknown>> {
  if (id === "health") return { service: "wechat-oa" };
  if (id === "tools") return { tools: httpRoutes };
  if (id === "local.status") {
    const status = publicStatus(env);
    return { configured: status.configured, author: status.author };
  }
  if (id === "local.articles") {
    const library = await listSongciLibrary();
    return { total: library.total, written: library.written, items: library.items };
  }
  if (id === "local.draftIds") {
    const links = await storedDraftLinks();
    const box = await readDraftBox();
    const items = publishableDraftBoxItems(box.snapshot);
    const mediaIds = box.synced
      ? items.map((item) => item.media_id)
      : [...new Set(links.flatMap((record) => record.mediaIds))];
    return { links, mediaIds, synced: box.synced, total_count: box.snapshot.total_count, items };
  }
  if (id === "local.preview") {
    const preview = await previewSongciArticle(requiredQuery(url, "path"));
    return {
      path: preview.path,
      title: preview.title,
      digest: preview.digest,
      notes: preview.notes,
      html: preview.html,
      ...(preview.coverPath ? { coverPath: preview.coverPath } : {}),
    };
  }
  if (id === "draft.brush") {
    return {
      fields: brushFields,
      scopes: brushScopes,
      scheduled: await readScheduledDrafts(scheduledDraftsPath(env)),
    };
  }
  const { account, config } = await app();

  if (id === "quota.list") return { items: await account.quotas() };
  if (id === "draft.count") return { ...(await account.draft.count()) };
  if (id === "draft.list") {
    const offset = queryNumber(url, "offset", 0);
    const list = await account.draft.list(
      offset,
      queryNumber(url, "count", 20),
      url.searchParams.get("noContent") !== "0",
    );
    const item = await annotateDraftItems(list.item ?? []);
    await recordDraftListPage({
      offset,
      totalCount: list.total_count,
      items: item.map((entry) => ({
        media_id: entry.media_id,
        update_time: entry.update_time,
        title: entry.content?.news_item?.[0]?.title ?? "",
        ...(entry.sourcePath ? { sourcePath: entry.sourcePath } : {}),
      })),
    });
    return { ...list, item };
  }
  if (id === "draft.patch") {
    const mediaId = requiredParam(params, "mediaId");
    const outcome = await account.draft.patch(mediaId, readDraftPatch(body), optionalNumber(body, "index") ?? 0);
    const file = scheduledDraftsPath(env);
    if (outcome.ok) await forgetScheduledDraft(file, mediaId);
    else if (outcome.errcode === 53407) {
      await rememberScheduledDraft(file, {
        media_id: mediaId,
        title: outcome.title,
        seen_at: unixNow(),
      });
    }
    return {
      result: outcome.ok ? "updated" : "failed",
      media_id: mediaId,
      title: outcome.title,
      ...(outcome.errcode !== undefined ? { errcode: outcome.errcode, error: outcome.error ?? "" } : {}),
    };
  }
  if (id === "draft.get") return { ...(await account.draft.get(requiredParam(params, "mediaId"))) };
  if (id === "draft.delete") {
    const mediaId = requiredParam(params, "mediaId");
    await account.draft.delete(mediaId);
    await forgetDraftLink(mediaId);
    await forgetDraftBoxItem(mediaId);
    await clearDraftMediaIdInArticles(mediaId);
    return { media_id: mediaId };
  }
  if (id === "draft.add" || id === "draft.update") {
    const input = await songciInput(account, config, body);
    if (!input.coverMediaId) {
      throw new ArticleFormatError(
        "缺少封面。请把这一篇的封面放到 img 目录，文件名与成稿相同。也可以传 coverMediaId 或 coverFile。",
      );
    }
    if (id === "draft.add") {
      const created = await addSongciDraft(account, input);
      const markdownPath = optionalString(body, "markdownPath");
      if (markdownPath) {
        await writeDraftMediaId(resolveWorkspaceFile(markdownPath), created.media_id, "set");
      }
      await rememberDraftBoxItem({
        media_id: created.media_id,
        update_time: unixNow(),
        title: created.title,
        ...(markdownPath ? { sourcePath: markdownPath } : {}),
      });
      return { ...created, notes: withCoverNote(created.notes, input.coverNote) };
    }
    const mediaId = requiredParam(params, "mediaId");
    const prepared = articleFromSongciMarkdown(input.markdown, {
      thumbMediaId: input.coverMediaId ?? "",
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.author ? { author: input.author } : {}),
      ...(input.digest !== undefined ? { digest: input.digest } : {}),
      ...(input.contentSourceUrl ? { contentSourceUrl: input.contentSourceUrl } : {}),
    });
    await account.draft.update(mediaId, prepared.article, optionalNumber(body, "index") ?? 0);
    const markdownPath = optionalString(body, "markdownPath");
    await rememberDraftBoxItem({
      media_id: mediaId,
      update_time: unixNow(),
      title: prepared.article.title,
      ...(markdownPath ? { sourcePath: markdownPath } : {}),
    });
    return {
      media_id: mediaId,
      title: prepared.article.title,
      notes: withCoverNote(prepared.notes, input.coverNote),
    };
  }
  if (id === "media.cover" || id === "media.content") {
    const filePath = resolveWorkspaceFile(requiredString(body, "filePath"));
    if (id === "media.cover") return { ...(await account.media.uploadCover(filePath)) };
    return { ...(await account.media.uploadContentImage(filePath)) };
  }
  throw new Error(`没有这个接口：${id}`);
}

async function songciInput(
  account: WechatAccount,
  config: WechatConfig,
  body: Record<string, unknown>,
) {
  const markdownPath = optionalString(body, "markdownPath");
  const cover = await coverFromBody(account, body, markdownPath);
  return {
    markdown: await markdownFromBody(body, markdownPath),
    coverMediaId: cover.coverMediaId,
    coverNote: cover.note,
    title: optionalString(body, "title"),
    author: optionalString(body, "author") ?? config.author,
    digest: optionalString(body, "digest"),
    contentSourceUrl: optionalString(body, "contentSourceUrl"),
  };
}

async function markdownFromBody(
  body: Record<string, unknown>,
  markdownPath: string | undefined,
): Promise<string> {
  const markdown = optionalString(body, "markdown");
  if (markdown !== undefined) return markdown;
  if (!markdownPath) throw new ArticleFormatError("请提供 markdown 或 markdownPath。");
  return readMarkdownFile(resolveWorkspaceFile(markdownPath));
}

async function coverFromBody(
  account: WechatAccount,
  body: Record<string, unknown>,
  markdownPath: string | undefined,
): Promise<{ coverMediaId: string; note?: string }> {
  const coverFile = optionalString(body, "coverFile");
  const coverMediaId = optionalString(body, "coverMediaId");
  if (coverFile && coverMediaId) {
    throw new ArticleFormatError("封面请只填 coverMediaId 或 coverFile 其中一种。");
  }
  if (coverFile) {
    const uploaded = await account.media.uploadCover(resolveWorkspaceFile(coverFile));
    return { coverMediaId: uploaded.media_id };
  }
  if (coverMediaId) return { coverMediaId };
  if (markdownPath) {
    const paired = await findPairedCover(resolveWorkspaceFile(markdownPath));
    if (paired) {
      const uploaded = await account.media.uploadCover(paired);
      return {
        coverMediaId: uploaded.media_id,
        note: `已使用对应封面：${toWorkspacePath(paired)}`,
      };
    }
  }
  return { coverMediaId: "" };
}

function withCoverNote(notes: string[], coverNote: string | undefined): string[] {
  return coverNote ? [...notes, coverNote] : notes;
}

async function sendCover(url: URL, res: ServerResponse): Promise<void> {
  const file = resolveCoverFile(requiredQuery(url, "path"));
  let body: Buffer;
  try {
    body = await readFile(file);
  } catch {
    throw new ArticleFormatError("找不到封面。");
  }
  if (res.headersSent) return;
  res.writeHead(200, {
    "content-type": contentType(file),
    "cache-control": "no-store",
  });
  res.end(body);
}

const FALLBACK_PAGE = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>公众号工作台</title>
</head>
<body>
  <p>公众号工作台在开发时由 Vite 提供。在项目根目录执行 <code>pnpm dev</code>，然后打开 <a href="http://127.0.0.1:5173">http://127.0.0.1:5173</a>。</p>
</body>
</html>`;

async function sendPage(res: ServerResponse): Promise<void> {
  sendHtml(res, FALLBACK_PAGE);
}

async function serveDist(pathname: string, res: ServerResponse): Promise<boolean> {
  const dist = join(packageRoot(), "..", "web", "dist");
  const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  if (!relativePath || relativePath.includes("\0")) return false;
  const file = resolve(dist, relativePath);
  const rel = relative(dist, file);
  if (rel.startsWith("..") || isAbsolute(rel)) return false;
  try {
    if (!(await stat(file)).isFile()) return false;
  } catch {
    return false;
  }
  const body = await readFile(file);
  const type = contentType(file);
  if (res.headersSent) return true;
  res.writeHead(200, {
    "content-type": type,
    "cache-control": file.endsWith(".html") ? "no-store" : "public, max-age=3600",
  });
  res.end(body);
  return true;
}

function contentType(file: string): string {
  const types: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".woff2": "font/woff2",
    ".map": "application/json; charset=utf-8",
  };
  return types[extname(file)] ?? "application/octet-stream";
}

function sendHtml(res: ServerResponse, html: string): void {
  if (res.headersSent) return;
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(html);
}

function requiredQuery(url: URL, key: string): string {
  const value = url.searchParams.get(key)?.trim();
  if (!value) throw new ArticleFormatError(`缺少 ${key}。`);
  return value;
}

function requiredParam(params: Record<string, string>, key: string): string {
  const value = params[key];
  if (!value) throw new ArticleFormatError(`缺少 ${key}。`);
  return value;
}

function requiredString(body: Record<string, unknown>, key: string): string {
  const value = optionalString(body, key);
  if (!value) throw new ArticleFormatError(`缺少 ${key}。`);
  return value;
}

function optionalString(body: Record<string, unknown>, key: string): string | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new ArticleFormatError(`${key} 应为字符串。`);
  return value;
}

function unixNow(): number {
  return Math.floor(Date.now() / 1000);
}

function optionalNumber(body: Record<string, unknown>, key: string): number | undefined {
  const value = body[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new ArticleFormatError(`${key} 应为整数。`);
  }
  return value;
}

function queryNumber(url: URL, key: string, fallback: number): number {
  const raw = url.searchParams.get(key);
  if (raw === null) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new ArticleFormatError(`${key} 应为整数。`);
  return value;
}

function parseJson(text: string): Record<string, unknown> {
  if (!text.trim()) return {};
  try {
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new ArticleFormatError("请求体应为 JSON 对象。");
    }
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof ArticleFormatError) throw error;
    throw new ArticleFormatError("请求体不是合法的 JSON。");
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((done, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 1024 * 1024) {
        reject(new ArticleFormatError("请求体超过 1MB。"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function applyCors(req: IncomingMessage, res: ServerResponse): void {
  const origin = req.headers.origin;
  if (typeof origin === "string" && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function send(res: ServerResponse, status: number, body: Record<string, unknown>): void {
  if (res.headersSent) return;
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function sendError(res: ServerResponse, error: unknown): void {
  if (error instanceof ArticleFormatError) {
    send(res, 400, { ok: false, error: error.message });
    return;
  }
  if (error instanceof WechatApiError) {
    send(res, 502, { ok: false, error: error.message, errcode: error.errcode });
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  send(res, 500, { ok: false, error: message });
}
