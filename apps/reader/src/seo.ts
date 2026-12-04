import { useEffect } from "react";

export interface SeoInput {
  title: string;
  description: string;
  path: string;
  type?: "website" | "article";
  image?: string;
  robots?: string;
  jsonLd?: unknown;
}

export function useSeo(input: SeoInput | undefined) {
  const key = input ? JSON.stringify(input) : "";
  useEffect(() => {
    if (!key) return;
    const seo = JSON.parse(key) as SeoInput;
    const origin = window.location.origin;
    const url = new URL(seo.path, origin).href;
    const image = new URL(seo.image || "/favicon.svg", origin).href;
    document.title = seo.title;
    setMeta("name", "description", seo.description);
    setMeta("name", "robots", seo.robots ?? "index,follow");
    setMeta("property", "og:title", seo.title);
    setMeta("property", "og:description", seo.description);
    setMeta("property", "og:url", url);
    setMeta("property", "og:type", seo.type ?? "website");
    setMeta("property", "og:image", image);
    setMeta("name", "twitter:title", seo.title);
    setMeta("name", "twitter:description", seo.description);
    setMeta("name", "twitter:image", image);
    setMeta("name", "twitter:card", seo.image ? "summary_large_image" : "summary");
    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.append(canonical);
    }
    canonical.href = url;
    const existing = document.querySelector("#seo-jsonld");
    if (!seo.jsonLd) {
      existing?.remove();
      return;
    }
    const script = existing ?? document.createElement("script");
    script.id = "seo-jsonld";
    script.setAttribute("type", "application/ld+json");
    script.textContent = JSON.stringify(seo.jsonLd).replace(/</gu, "\\u003c");
    if (!existing) document.head.append(script);
  }, [key]);
}

function setMeta(attr: "name" | "property", key: string, content: string) {
  let element = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attr, key);
    document.head.append(element);
  }
  element.content = content;
}
