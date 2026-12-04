import { Empty } from "antd";
import { useEffect } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { dynastyOf } from "../catalog/parse.ts";
import { SITE_DESCRIPTION, SITE_NAME, pagePath, pieceDescription, pieceJsonLd } from "../catalog/seo.ts";
import type { Piece } from "../catalog/types.ts";
import { useCollection } from "./api.ts";
import { ArticleBody } from "./article.tsx";
import { Cover, coverUrl } from "./Cover.tsx";
import { useSeo } from "./seo.ts";
import { LoadError, Loading } from "./status.tsx";

export function DetailPage() {
  const { collectionId = "", pieceId = "" } = useParams();
  const location = useLocation();
  const collection = useCollection(collectionId);
  const piece = collection.data?.pieces.find((item) => item.id === pieceId);
  const ready = piece && collection.data ? { piece, detail: collection.data } : undefined;
  useSeo(
    ready
      ? {
          title: `${ready.piece.title} · ${ready.detail.title}`,
          description: pieceDescription(ready.piece),
          path: pagePath(ready.detail.id, ready.piece.id),
          type: "article",
          image: coverUrl(ready.detail.id, ready.piece.cover),
          jsonLd: pieceJsonLd(window.location.origin, ready.detail, ready.piece),
        }
      : collection.loading
        ? undefined
        : {
            title: SITE_NAME,
            description: SITE_DESCRIPTION,
            path: collectionId ? pagePath(collectionId) : "/",
            robots: "noindex,follow",
          },
  );
  const pageKey = `${collectionId}/${pieceId}`;

  useEffect(() => {
    if (!pageKey) return;
    window.scrollTo(0, 0);
  }, [pageKey]);

  if (collection.loading) return <Loading label="正在读取篇目" />;
  if (collection.error || !collection.data) {
    return <LoadError message={collection.error ?? "读不到这套诗集"} />;
  }
  if (!piece) {
    return (
      <div className="detail">
        <Link className="back-link" to={`/${collection.data.id}`}>
          返回{collection.data.title}
        </Link>
        <Empty description="没有这一篇" />
      </div>
    );
  }

  const back = backTarget(collection.data.id, location.state);
  return (
    <article className="detail">
      <Link className="back-link" to={back}>
        返回{collection.data.title}
      </Link>
      <Cover
        className="detail-cover"
        src={coverUrl(collection.data.id, piece.cover)}
        alt={piece.heading || piece.title}
      />
      <h1 className="detail-title">{piece.heading}</h1>
      <p className="detail-meta">
        {collection.data.title}
        {piece.index > 0 ? ` · 第 ${piece.index} 首` : ""}
      </p>
      <AuthorCard piece={piece} />
      <div className="sheet">
        <ArticleBody markdown={piece.body} kind={collection.data.kind} />
      </div>
    </article>
  );
}

function AuthorCard({ piece }: { piece: Piece }) {
  const dynasty = dynastyOf(piece.body);
  if (!piece.author && !piece.intro) return null;
  return (
    <section className="author-card">
      <p className="author-kicker">作者</p>
      <h2 className="author-name">
        {piece.author || "未署名"}
        {dynasty ? <span className="dynasty">{dynasty}</span> : null}
      </h2>
      {piece.intro ? <p className="author-desc">{piece.intro}</p> : null}
    </section>
  );
}

function backTarget(collectionId: string, state: unknown): string {
  if (!state || typeof state !== "object" || !("from" in state)) return `/${collectionId}`;
  const from = state.from;
  if (typeof from !== "string" || !from.startsWith("/") || from.startsWith("//")) {
    return `/${collectionId}`;
  }
  return from;
}
