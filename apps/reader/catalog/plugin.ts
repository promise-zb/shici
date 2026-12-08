import { createReadStream } from "node:fs";
import { cp, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { extname, join, sep } from "node:path";
import type { Connect, Plugin } from "vite";
import { buildCollection, buildIndex, locateCollection } from "./load.ts";
import {
  SITE_DESCRIPTION,
  SITE_NAME,
  collectionBody,
  collectionDescription,
  collectionJsonLd,
  configuredSiteOrigin,
  firstCover,
  homeBody,
  pagePath,
  pieceBody,
  pieceDescription,
  pieceJsonLd,
  renderDocument,
  renderRobots,
  renderSitemap,
  websiteJsonLd,
  type SitemapEntry,
} from "./seo.ts";
import type { CollectionDetail } from "./types.ts";

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
};

export function collectionsPlugin(workspaceRoot: string): Plugin {
  const collectionsRoot = join(workspaceRoot, "collections");
  const inflight = new Map<string, Promise<CollectionDetail | undefined>>();
  let outDir = "";
  let building = false;

  function loadDetail(id: string): Promise<CollectionDetail | undefined> {
    const existing = inflight.get(id);
    if (existing) return existing;
    const pending = buildCollection(collectionsRoot, id).finally(() => {
      inflight.delete(id);
    });
    inflight.set(id, pending);
    return pending;
  }

  return {
    name: "collections",
    configResolved(config) {
      outDir = config.build.outDir;
      building = config.command === "build";
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void serve(req, res, collectionsRoot, loadDetail)
          .then((handled) => {
            if (!handled) next();
          })
          .catch((error: unknown) => {
            res.statusCode = 500;
            res.setHeader("content-type", "text/plain; charset=utf-8");
            res.end(error instanceof Error ? error.message : "读取文集失败");
          });
      });
    },
    configurePreviewServer(server) {
      return () => {
        server.middlewares.use((req, res, next) => {
          if (req.method !== "GET" && req.method !== "HEAD") {
            next();
            return;
          }
          const pathname = decodePath(req.url);
          if (
            !pathname ||
            pathname.startsWith("/data/") ||
            pathname.startsWith("/media/") ||
            pathname.includes(".")
          ) {
            next();
            return;
          }
          void readFile(join(outDir, "index.html"))
            .then((html) => {
              res.setHeader("content-type", "text/html; charset=utf-8");
              res.end(html);
            })
            .catch(() => next());
        });
      };
    },
    async closeBundle() {
      // 开发服务器关闭时也会走到这里，那时不要去写整站页面。
      if (!building) return;
      const index = await buildIndex(collectionsRoot);
      const dataDir = join(outDir, "data");
      await mkdir(dataDir, { recursive: true });
      await writeFile(join(dataDir, "index.json"), JSON.stringify(index));
      const origin = configuredSiteOrigin();
      const entries: SitemapEntry[] = [{ path: "/" }];
      const details: CollectionDetail[] = [];
      for (const item of index.collections) {
        const detail = await buildCollection(collectionsRoot, item.id);
        if (!detail) continue;
        details.push(detail);
        entries.push({ path: pagePath(detail.id) });
        for (const piece of detail.pieces) entries.push({ path: pagePath(detail.id, piece.id) });
        await writeFile(join(dataDir, `${item.id}.json`), JSON.stringify(detail));
        const located = await locateCollection(collectionsRoot, item.id);
        if (located) {
          try {
            await cp(join(located.dir, "img"), join(outDir, "media", item.id), {
              recursive: true,
            });
          } catch {
            // 这套还没有封面目录。
          }
        }
        console.log(`[collections] ${item.title} ${detail.pieces.length} 篇`);
      }
      const templatePath = join(outDir, "index.html");
      const template = await readFile(templatePath, "utf8");
      await writeFile(
        templatePath,
        renderDocument(template, origin, {
          title: SITE_NAME,
          description: SITE_DESCRIPTION,
          path: "/",
          jsonLd: websiteJsonLd(origin, index.collections),
          body: homeBody(index.collections),
        }),
      );
      for (const detail of details) {
        const description = collectionDescription(detail.title, detail.blurb, detail.pieces.length);
        await mkdir(join(outDir, detail.id), { recursive: true });
        await writeFile(
          join(outDir, detail.id, "index.html"),
          renderDocument(template, origin, {
            title: `${detail.title} · ${SITE_NAME}`,
            description,
            path: pagePath(detail.id),
            image: firstCover(detail),
            jsonLd: collectionJsonLd(origin, detail),
            body: collectionBody(detail),
          }),
        );
        for (const piece of detail.pieces) {
          if (!/^[A-Za-z0-9_-]+$/u.test(piece.id)) continue;
          const dir = join(outDir, detail.id, piece.id);
          await mkdir(dir, { recursive: true });
          const image = piece.cover
            ? `/media/${encodeURIComponent(detail.id)}/${encodeURIComponent(piece.cover)}`
            : undefined;
          await writeFile(
            join(dir, "index.html"),
            renderDocument(template, origin, {
              title: `${piece.title} · ${detail.title}`,
              description: pieceDescription(piece),
              path: pagePath(detail.id, piece.id),
              type: "article",
              image,
              jsonLd: pieceJsonLd(origin, detail, piece),
              body: pieceBody(detail, piece),
            }),
          );
        }
      }
      await writeFile(join(outDir, "sitemap.xml"), renderSitemap(origin, entries));
      await writeFile(join(outDir, "robots.txt"), renderRobots(origin));
      if (!origin) {
        console.log("[seo] 构建时没有 SITE_URL，sitemap 使用站内路径。部署环境可设置 SITE_URL。");
      }
      console.log(`[seo] ${entries.length} 个地址`);
    },
  };
}

async function serve(
  req: Connect.IncomingMessage,
  res: ServerResponse,
  collectionsRoot: string,
  loadDetail: (id: string) => Promise<CollectionDetail | undefined>,
): Promise<boolean> {
  const pathname = decodePath(req.url);
  if (pathname === undefined) {
    res.statusCode = 400;
    res.end();
    return true;
  }
  if (pathname === "/robots.txt") {
    res.setHeader("content-type", "text/plain; charset=utf-8");
    res.end(renderRobots(requestOrigin(req)));
    return true;
  }
  if (pathname === "/sitemap.xml") {
    res.setHeader("content-type", "application/xml; charset=utf-8");
    res.end(renderSitemap(requestOrigin(req), await sitemapEntries(collectionsRoot)));
    return true;
  }
  if (pathname === "/data/index.json") {
    sendJson(res, await buildIndex(collectionsRoot));
    return true;
  }
  const data = /^\/data\/([A-Za-z0-9_-]+)\.json$/u.exec(pathname);
  const collectionId = data?.[1];
  if (collectionId) {
    const detail = await loadDetail(collectionId);
    if (!detail) {
      res.statusCode = 404;
      sendJson(res, { error: "没有这套诗集" });
      return true;
    }
    sendJson(res, detail);
    return true;
  }
  const media = /^\/media\/([A-Za-z0-9_-]+)\/([^/]+)$/u.exec(pathname);
  const mediaId = media?.[1];
  const fileName = media?.[2];
  if (mediaId && fileName) {
    await sendImage(res, collectionsRoot, mediaId, fileName);
    return true;
  }
  return false;
}

let sitemapTask: Promise<SitemapEntry[]> | undefined;

function sitemapEntries(collectionsRoot: string): Promise<SitemapEntry[]> {
  if (!sitemapTask) {
    sitemapTask = collectSitemapEntries(collectionsRoot).catch((error: unknown) => {
      sitemapTask = undefined;
      throw error;
    });
  }
  return sitemapTask;
}

async function collectSitemapEntries(collectionsRoot: string): Promise<SitemapEntry[]> {
  const index = await buildIndex(collectionsRoot);
  const entries: SitemapEntry[] = [{ path: "/" }];
  for (const item of index.collections) {
    const detail = await buildCollection(collectionsRoot, item.id);
    if (!detail) continue;
    entries.push({ path: pagePath(detail.id) });
    for (const piece of detail.pieces) entries.push({ path: pagePath(detail.id, piece.id) });
  }
  return entries;
}

function requestOrigin(req: Connect.IncomingMessage): string {
  const configured = configuredSiteOrigin();
  if (configured) return configured;
  const host = req.headers.host;
  if (!host) return "";
  const forwarded = req.headers["x-forwarded-proto"];
  const proto = (typeof forwarded === "string" ? forwarded.split(",")[0] : "http")?.trim() || "http";
  return `${proto}://${host}`;
}

function decodePath(url: string | undefined): string | undefined {
  const pathname = url?.split("?")[0] ?? "";
  try {
    return decodeURI(pathname);
  } catch {
    return undefined;
  }
}

function sendJson(res: ServerResponse, body: unknown): void {
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

async function sendImage(
  res: ServerResponse,
  collectionsRoot: string,
  id: string,
  fileName: string,
): Promise<void> {
  if (fileName.includes("..") || fileName.includes("/") || fileName.includes("\\")) {
    res.statusCode = 400;
    res.end();
    return;
  }
  const type = TYPES[extname(fileName).toLowerCase()];
  if (!type) {
    res.statusCode = 404;
    res.end();
    return;
  }
  const located = await locateCollection(collectionsRoot, id);
  if (!located) {
    res.statusCode = 404;
    res.end();
    return;
  }
  const imgDir = join(located.dir, "img");
  let root: string;
  try {
    root = await realpath(imgDir);
  } catch {
    res.statusCode = 404;
    res.end();
    return;
  }
  let file: string;
  try {
    file = await realpath(join(imgDir, fileName));
  } catch {
    res.statusCode = 404;
    res.end();
    return;
  }
  if (file !== root && !file.startsWith(root + sep)) {
    res.statusCode = 403;
    res.end();
    return;
  }
  res.setHeader("content-type", type);
  res.setHeader("cache-control", "public, max-age=86400");
  const stream = createReadStream(file);
  stream.on("error", () => {
    if (!res.headersSent) res.statusCode = 500;
    res.end();
  });
  stream.pipe(res);
}
