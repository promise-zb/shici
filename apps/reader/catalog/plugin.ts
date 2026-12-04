import { createReadStream } from "node:fs";
import { cp, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { extname, join, sep } from "node:path";
import type { Connect, Plugin } from "vite";
import { buildCollection, buildIndex } from "./load.ts";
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
      const index = await buildIndex(collectionsRoot);
      const dataDir = join(outDir, "data");
      await mkdir(dataDir, { recursive: true });
      await writeFile(join(dataDir, "index.json"), JSON.stringify(index));
      for (const item of index.collections) {
        const detail = await buildCollection(collectionsRoot, item.id);
        if (!detail) continue;
        await writeFile(join(dataDir, `${item.id}.json`), JSON.stringify(detail));
        try {
          await cp(join(collectionsRoot, item.id, "img"), join(outDir, "media", item.id), {
            recursive: true,
          });
        } catch {
          // 这套还没有封面目录。
        }
        console.log(`[collections] ${item.title} ${detail.pieces.length} 篇`);
      }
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
  const imgDir = join(collectionsRoot, id, "img");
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
