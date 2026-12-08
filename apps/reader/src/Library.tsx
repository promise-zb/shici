import { SearchOutlined } from "@ant-design/icons";
import { Empty, Input, Pagination, Tooltip } from "antd";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  SITE_DESCRIPTION,
  SITE_NAME,
  collectionDescription,
  collectionJsonLd,
  firstCover,
  pagePath,
} from "../catalog/seo.ts";
import type { CollectionDetail, CollectionSummary, Piece } from "../catalog/types.ts";
import { useCollection, useIndex } from "./api.ts";
import { Cover, coverUrl } from "./Cover.tsx";
import { PreviewDialog } from "./Preview.tsx";
import { useSeo } from "./seo.ts";
import { LoadError, Loading } from "./status.tsx";

const PAGE_SIZE = 12;

export function LibraryPage() {
  const { collectionId = "" } = useParams();
  const [searchParams] = useSearchParams();
  const index = useIndex();
  const collection = useCollection(collectionId);
  const [preview, setPreview] = useState<{ collectionId: string; piece: Piece }>();
  const current = index.data?.collections.find((item) => item.id === collectionId);
  const filtering = Boolean(searchParams.get("q")?.trim()) || Number(searchParams.get("page")) > 1;
  useSeo(
    current
      ? {
          title: `${current.title} · ${SITE_NAME}`,
          description: collectionDescription(current.title, current.blurb, current.count),
          path: pagePath(current.id),
          image: collection.data ? firstCover(collection.data) : undefined,
          robots: filtering ? "noindex,follow" : "index,follow",
          jsonLd: collection.data
            ? collectionJsonLd(window.location.origin, collection.data)
            : undefined,
        }
      : index.loading
        ? undefined
        : {
            title: SITE_NAME,
            description: SITE_DESCRIPTION,
            path: "/",
            robots: "noindex,follow",
          },
  );
  const activePreview = preview?.collectionId === collectionId ? preview.piece : undefined;

  if (index.loading) return <Loading label="正在读取文集" />;
  if (index.error || !index.data) return <LoadError message={index.error ?? "读不到文集目录"} />;

  const summaries = index.data.collections;
  const known = summaries.some((item) => item.id === collectionId);
  return (
    <div className="library-page">
      <CollectionTabs summaries={summaries} collectionId={collectionId} />
      {known ? null : <LoadError message="没有这套诗集" />}
      {current ? (
        <h1 className="collection-title">
          {current.title}
          <span className={current.review === "checked" ? "review-mark is-checked" : "review-mark"}>
            {current.review === "checked" ? "已检查" : "未检查"}
          </span>
        </h1>
      ) : null}
      {current?.blurb ? <p className="collection-blurb">{current.blurb}</p> : null}
      {known && collection.loading ? <Loading label="正在读取篇目" /> : null}
      {known && !collection.loading && (collection.error || !collection.data) ? (
        <LoadError message={collection.error ?? "读不到这套诗集"} />
      ) : null}
      {known && collection.data ? (
        <LibraryList
          collection={collection.data}
          onPreview={(piece) => setPreview({ collectionId, piece })}
        />
      ) : null}
      {collection.data ? (
        <PreviewDialog
          collectionId={collection.data.id}
          kind={collection.data.kind}
          piece={activePreview}
          onClose={() => setPreview(undefined)}
        />
      ) : null}
    </div>
  );
}

function CollectionTabs({
  summaries,
  collectionId,
}: {
  summaries: CollectionSummary[];
  collectionId: string;
}) {
  const groups = [
    ["checked", "已检查"],
    ["unchecked", "未检查"],
  ] as const;
  return (
    <div className="collection-groups">
      {groups.map(([review, label]) => {
        const items = summaries.filter((item) => item.review === review);
        if (items.length === 0) return null;
        return (
          <div key={review} className="collection-group">
            <p className="collection-group-label">{label}</p>
            <div className="collection-tabs" role="tablist" aria-label={label}>
              {items.map((item) => (
                <Link
                  key={item.id}
                  role="tab"
                  aria-selected={item.id === collectionId}
                  className={item.id === collectionId ? "collection-tab is-active" : "collection-tab"}
                  to={pagePath(item.id)}
                >
                  {item.title}
                  <small>{item.count}</small>
                </Link>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function LibraryList({
  collection,
  onPreview,
}: {
  collection: CollectionDetail;
  onPreview: (piece: Piece) => void;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("q") ?? "";
  const requested = Number(searchParams.get("page"));
  const page = Number.isInteger(requested) && requested > 0 ? requested : 1;
  const needle = query.trim().toLocaleLowerCase("zh-CN");
  const filtered = useMemo(() => {
    if (!needle) return collection.pieces;
    return collection.pieces.filter((piece) =>
      [piece.title, piece.author, piece.heading, piece.intro, piece.body]
        .join("\n")
        .toLocaleLowerCase("zh-CN")
        .includes(needle),
    );
  }, [collection.pieces, needle]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const visible = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const listTop = useRef<HTMLDivElement>(null);
  const previousPage = useRef(current);

  useEffect(() => {
    if (page <= pageCount) return;
    const next = new URLSearchParams(searchParams);
    if (pageCount <= 1) next.delete("page");
    else next.set("page", String(pageCount));
    setSearchParams(next, { replace: true });
  }, [page, pageCount, searchParams, setSearchParams]);

  useEffect(() => {
    if (previousPage.current === current) return;
    previousPage.current = current;
    listTop.current?.scrollIntoView({ block: "start" });
  }, [current]);

  function commitQuery(value: string) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set("q", value);
    else next.delete("q");
    next.delete("page");
    setSearchParams(next, { replace: true });
  }

  return (
    <div ref={listTop} className="library-list">
      <div className="library-toolbar">
        <p className="result-count">
          {needle ? `找到 ${filtered.length} 篇` : `共 ${collection.pieces.length} 篇`}
        </p>
        <SearchBox value={query} onCommit={commitQuery} />
      </div>
      {visible.length === 0 ? (
        <Empty description={collection.pieces.length === 0 ? "这套还没有成稿" : "没有匹配的篇目"} />
      ) : (
        <ul className="piece-grid">
          {visible.map((piece) => (
            <li key={piece.id}>
              <a
                className="piece-card"
                href={pagePath(collection.id, piece.id)}
                onClick={(event) => openPreview(event, piece, onPreview)}
              >
                <Cover
                  className="piece-cover"
                  src={coverUrl(collection.id, piece.cover)}
                  alt={piece.title}
                />
                <span className="piece-body">
                  <span className="piece-meta">
                    {piece.index > 0 ? String(piece.index).padStart(3, "0") : "篇外"}
                    {piece.author ? ` · ${piece.author}` : ""}
                  </span>
                  <PieceTitle title={piece.title} />
                  {piece.intro ? <span className="piece-intro">{piece.intro}</span> : null}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {filtered.length > 0 ? (
        <div className="library-pager">
          <Pagination
            current={current}
            pageSize={PAGE_SIZE}
            total={filtered.length}
            showSizeChanger={false}
            onChange={(next) => {
              const params = new URLSearchParams(searchParams);
              if (next <= 1) params.delete("page");
              else params.set("page", String(next));
              setSearchParams(params, { replace: true });
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

function openPreview(
  event: MouseEvent<HTMLAnchorElement>,
  piece: Piece,
  onPreview: (piece: Piece) => void,
) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  onPreview(piece);
}

function PieceTitle({ title }: { title: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);

  function truncated() {
    const node = ref.current;
    return Boolean(node && node.scrollWidth > node.clientWidth);
  }

  return (
    <Tooltip
      title={title}
      open={open}
      onOpenChange={(next) => setOpen(next && truncated())}
    >
      <span ref={ref} className="piece-title">
        {title}
      </span>
    </Tooltip>
  );
}

function SearchBox({ value, onCommit }: { value: string; onCommit: (value: string) => void }) {
  const composing = useRef(false);
  const [draft, setDraft] = useState<string>();
  return (
    <Input
      className="library-search"
      value={draft ?? value}
      allowClear
      autoComplete="off"
      placeholder="搜索标题、正文或作者"
      prefix={<SearchOutlined />}
      aria-label="搜索标题、正文或作者"
      onCompositionStart={() => {
        composing.current = true;
      }}
      onCompositionEnd={(event) => {
        composing.current = false;
        setDraft(undefined);
        onCommit(event.currentTarget.value);
      }}
      onChange={(event) => {
        const next = event.target.value;
        if (composing.current) {
          setDraft(next);
          return;
        }
        setDraft(undefined);
        onCommit(next);
      }}
    />
  );
}
