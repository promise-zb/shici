import type { CollectionDetail, CollectionSummary, Piece } from "./types.ts";

export const SITE_NAME = "诗文集";

export const SITE_DESCRIPTION =
  "诗经、楚辞、汉魏六朝诗，以及宋词、宋诗、元词、元诗、元曲与明清诗词的鉴赏阅读，含原文、注释、译文与赏析。";

export const SITE_KEYWORDS = "诗经,楚辞,汉诗,魏晋诗,南北朝诗,宋词,宋诗,元词,元诗,元曲,明诗,明词,诗词鉴赏";

export interface PageMeta {
  title: string;
  description: string;
  path: string;
  type?: "website" | "article";
  image?: string;
  robots?: string;
  jsonLd?: unknown;
  /** 给不执行脚本的访问者看的正文，放在 noscript 里。 */
  body?: string;
}

export function configuredSiteOrigin(): string {
  const raw = process.env.SITE_URL || process.env.URL || process.env.DEPLOY_PRIME_URL || "";
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch {
    return "";
  }
}

export function absoluteUrl(origin: string, path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (!origin) return normalized;
  return new URL(normalized, `${origin}/`).href;
}

export function pagePath(collectionId: string, pieceId?: string): string {
  const base = `/${encodeURIComponent(collectionId)}`;
  if (!pieceId) return base;
  return `${base}/${encodeURIComponent(pieceId)}`;
}

export function clipText(text: string, max = 110): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  const chars = Array.from(flat);
  if (chars.length <= max) return flat;
  return `${chars.slice(0, max - 1).join("")}…`;
}

export function pieceDescription(piece: Pick<Piece, "title" | "author" | "intro" | "body">): string {
  const intro = piece.intro.trim();
  if (intro) return clipText(intro);
  const prose = piece.body
    .split(/\n/u)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line &&
        !/^《[^》]+》$/u.test(line) &&
        !/^\[[^\]]+\]/u.test(line) &&
        !/^【[^】]+】$/u.test(line) &&
        !/^「[^」]*」$/u.test(line) &&
        !/^“[^”]*”$/u.test(line),
    );
  const text = prose.slice(0, 6).join("");
  if (text) return clipText(text);
  const who = piece.author ? `${piece.author}《${piece.title}》` : `《${piece.title}》`;
  return clipText(`${who}的原文、注释与赏析。`);
}

export function collectionDescription(title: string, blurb: string, count: number): string {
  const brief = blurb.trim();
  if (brief) return clipText(`${title}。${brief}`);
  return clipText(`${title}，共 ${count} 篇。原文、注释、译文与赏析。`);
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;");
}

export interface SitemapEntry {
  path: string;
}

export function renderSitemap(origin: string, entries: SitemapEntry[]): string {
  const urls = entries
    .map((entry) => `  <url><loc>${escapeHtml(absoluteUrl(origin, entry.path))}</loc></url>`)
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function renderRobots(origin: string): string {
  const lines = ["User-agent: *", "Allow: /", "Disallow: /*?*q=", "Disallow: /*?*page=", ""];
  if (origin) lines.push(`Sitemap: ${absoluteUrl(origin, "/sitemap.xml")}`, "");
  return `${lines.join("\n")}\n`;
}

export function websiteJsonLd(origin: string, collections: CollectionSummary[]): unknown {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    inLanguage: "zh-CN",
    url: absoluteUrl(origin, "/"),
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: collections.length,
      itemListElement: collections.map((item, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: item.title,
        url: absoluteUrl(origin, pagePath(item.id)),
      })),
    },
  };
}

export function collectionJsonLd(origin: string, detail: CollectionDetail): unknown {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: detail.title,
    description: collectionDescription(detail.title, detail.blurb, detail.pieces.length),
    inLanguage: "zh-CN",
    url: absoluteUrl(origin, pagePath(detail.id)),
    isPartOf: { "@type": "WebSite", name: SITE_NAME, url: absoluteUrl(origin, "/") },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: detail.pieces.length,
      itemListElement: detail.pieces.map((piece, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: piece.author ? `${piece.title} ${piece.author}` : piece.title,
        url: absoluteUrl(origin, pagePath(detail.id, piece.id)),
      })),
    },
  };
}

export function pieceJsonLd(origin: string, detail: CollectionDetail, piece: Piece): unknown {
  const image = piece.cover
    ? absoluteUrl(origin, `/media/${encodeURIComponent(detail.id)}/${encodeURIComponent(piece.cover)}`)
    : undefined;
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: piece.heading || piece.title,
    name: piece.title,
    description: pieceDescription(piece),
    inLanguage: "zh-CN",
    url: absoluteUrl(origin, pagePath(detail.id, piece.id)),
    ...(piece.author ? { author: { "@type": "Person", name: piece.author } } : {}),
    ...(image ? { image } : {}),
    isPartOf: {
      "@type": "CollectionPage",
      name: detail.title,
      url: absoluteUrl(origin, pagePath(detail.id)),
    },
  };
}

export function homeBody(collections: CollectionSummary[]): string {
  const groups = [
    ["checked", "已检查"],
    ["unchecked", "未检查"],
  ] as const;
  const sections = groups
    .map(([review, label]) => {
      const items = collections
        .filter((item) => item.review === review)
        .map(
          (item) =>
            `<li><a href="${escapeHtml(pagePath(item.id))}">${escapeHtml(item.title)}</a>（${item.count} 篇）</li>`,
        )
        .join("");
      if (!items) return "";
      return `<h2>${label}</h2><ul>${items}</ul>`;
    })
    .join("");
  return `<article class="seo-snapshot"><h1>${SITE_NAME}</h1><p>${escapeHtml(SITE_DESCRIPTION)}</p>${sections}</article>`;
}

export function collectionBody(detail: CollectionDetail): string {
  const items = detail.pieces
    .map((piece) => {
      const label = piece.author ? `${piece.title} · ${piece.author}` : piece.title;
      return `<li><a href="${escapeHtml(pagePath(detail.id, piece.id))}">${escapeHtml(label)}</a></li>`;
    })
    .join("");
  const blurb = detail.blurb ? `<p>${escapeHtml(detail.blurb)}</p>` : "";
  return `<article class="seo-snapshot"><h1>${escapeHtml(detail.title)}</h1>${blurb}<ul>${items}</ul></article>`;
}

export function pieceBody(detail: CollectionDetail, piece: Piece): string {
  const intro = piece.intro ? `<p>${escapeHtml(piece.intro)}</p>` : "";
  const blocks = piece.body
    .split(/\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
  return `<article class="seo-snapshot"><p><a href="${escapeHtml(pagePath(detail.id))}">${escapeHtml(detail.title)}</a></p><h1>${escapeHtml(piece.heading || piece.title)}</h1>${intro}${blocks}</article>`;
}

export function firstCover(detail: CollectionDetail): string | undefined {
  const piece = detail.pieces.find((item) => item.cover);
  if (!piece?.cover) return undefined;
  return `/media/${encodeURIComponent(detail.id)}/${encodeURIComponent(piece.cover)}`;
}

/** 把构建出的 index.html 改成这一页的标题、说明和结构化数据。 */
export function renderDocument(template: string, origin: string, page: PageMeta): string {
  const url = absoluteUrl(origin, page.path);
  const image = absoluteUrl(origin, page.image || "/favicon.svg");
  let html = template;
  html = html.replace(/<title>[^<]*<\/title>/u, `<title>${escapeHtml(page.title)}</title>`);
  html = setMeta(html, "name", "description", page.description);
  html = setMeta(html, "name", "robots", page.robots ?? "index,follow");
  html = setMeta(html, "property", "og:title", page.title);
  html = setMeta(html, "property", "og:description", page.description);
  html = setMeta(html, "property", "og:url", url);
  html = setMeta(html, "property", "og:type", page.type ?? "website");
  html = setMeta(html, "property", "og:image", image);
  html = setMeta(html, "name", "twitter:title", page.title);
  html = setMeta(html, "name", "twitter:description", page.description);
  html = setMeta(html, "name", "twitter:image", image);
  html = setMeta(html, "name", "twitter:card", page.image ? "summary_large_image" : "summary");
  const canonical = `<link rel="canonical" href="${escapeHtml(url)}" />`;
  if (/<link rel="canonical" href="[^"]*"\s*\/?>/u.test(html)) {
    html = html.replace(/<link rel="canonical" href="[^"]*"\s*\/?>/u, canonical);
  } else {
    html = html.replace("</head>", `    ${canonical}\n  </head>`);
  }
  const json = page.jsonLd
    ? `<script type="application/ld+json" id="seo-jsonld">${serializeJsonLd(page.jsonLd)}</script>`
    : "";
  html = html.replace(/<script type="application\/ld\+json" id="seo-jsonld">[\s\S]*?<\/script>\s*/u, "");
  if (json) html = html.replace("</head>", `    ${json}\n  </head>`);
  html = html.replace(/<noscript id="seo-snapshot">[\s\S]*?<\/noscript>\s*/u, "");
  if (page.body) {
    html = html.replace(
      '<div id="root"></div>',
      `<div id="root"></div>\n    <noscript id="seo-snapshot">${page.body}</noscript>`,
    );
  }
  return html;
}

function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</gu, "\\u003c");
}

function setMeta(html: string, attr: "name" | "property", key: string, content: string): string {
  const pattern = new RegExp(`<meta\\b[^>]*\\b${attr}="${key}"[^>]*>`, "u");
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(content)}" />`;
  if (!pattern.test(html)) return html;
  return html.replace(pattern, tag);
}
