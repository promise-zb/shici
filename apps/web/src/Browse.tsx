import {
  Alert,
  Button,
  Empty,
  Flex,
  Input,
  Menu,
  Modal,
  Segmented,
  Spin,
  Table,
  Tag,
  Typography,
} from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { useEffect, useMemo, useRef, useState } from "react";
import { articleStatus, matchingDraft, statusMark, type DraftCopy } from "./drafts";
import { BrushBoard } from "./Brush";
import { QuotaBoard } from "./Quotas";
import type { CatalogFilter, LibraryItem, PreviewState } from "./types";

const { Text } = Typography;

const TITLE_WIDTH = 216;
const COVER_WIDTH = 92;
const AUTHOR_WIDTH = 96;
const DYNASTY_WIDTH = 64;
const TIME_WIDTH = 172;
const STATUS_WIDTH = 96;
const ACTION_WIDTH = 228;
const MIDDLE_WIDTHS = [AUTHOR_WIDTH, DYNASTY_WIDTH, TIME_WIDTH, TIME_WIDTH, TIME_WIDTH, STATUS_WIDTH];
const TABLE_WIDTH = TITLE_WIDTH + COVER_WIDTH + ACTION_WIDTH + MIDDLE_WIDTHS.reduce((sum, width) => sum + width, 0);

/** 宽屏多出来的宽度分给中间列，左右固定列保持原宽，避免封面和标题错开。 */
function middleWidths(hostWidth: number): number[] {
  const extra = Math.max(0, hostWidth - TABLE_WIDTH);
  const base = MIDDLE_WIDTHS.reduce((sum, width) => sum + width, 0);
  const widths = MIDDLE_WIDTHS.map((width) => width + Math.floor((extra * width) / base));
  const assigned = widths.reduce((sum, width) => sum + width, 0);
  widths[widths.length - 1] += extra - (assigned - base);
  return widths;
}

const COLLECTION_TITLE: Record<string, string> = {
  shijing: "诗经",
  chuci: "楚辞",
  hanshi: "两汉诗",
  weijinshi: "魏晋诗",
  nanbeishi: "南北朝诗",
  songci300: "宋词三百首",
  songsi300: "宋诗三百首",
  yuanshi100: "元诗一百首",
  yuanci100: "元词一百首",
  yuanqu300: "元曲三百首",
  mingshi100: "明诗一百首",
  mingci50: "明词五十首",
};

const DYNASTY: Record<string, string> = {
  shijing: "先秦",
  chuci: "先秦",
  hanshi: "汉",
  weijinshi: "魏晋",
  nanbeishi: "南北朝",
  songci300: "宋",
  songsi300: "宋",
  yuanshi100: "元",
  yuanci100: "元",
  yuanqu300: "元",
  mingshi100: "明",
  mingci50: "明",
};

function menuGroup(label: string, ids: string[]) {
  return {
    type: "group" as const,
    label,
    children: ids.map((id) => ({
      key: id,
      label: collectionLabel(id),
    })),
  };
}

export function collectionTitle(id: string): string {
  return COLLECTION_TITLE[id] ?? id;
}

export function collectionLabel(id: string): string {
  const title = collectionTitle(id);
  return title.replace(/(?:三百首|一百首)$/, "") || title;
}

export function dynastyOf(id: string): string {
  return DYNASTY[id] ?? collectionLabel(id);
}

function formatTime(ms: number | undefined): string {
  if (!ms) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(ms));
}

export function ArticleBoard({
  booting,
  items,
  query,
  filter,
  collection,
  checkedIds,
  uncheckedIds,
  drafts,
  publishing,
  publishProgress,
  refreshing,
  writingPath,
  deletingPath,
  onQuery,
  onFilter,
  onCollection,
  onPreview,
  onPublishOne,
  onDeleteDraft,
  clearing,
  onPublishWritten,
  onPublishDrafted,
  onRefresh,
  onStopPublish,
  panel,
  onPanel,
}: {
  booting: boolean;
  items: LibraryItem[];
  query: string;
  filter: CatalogFilter;
  collection: string;
  checkedIds: string[];
  uncheckedIds: string[];
  drafts: ReadonlyMap<string, DraftCopy>;
  publishing: boolean;
  publishProgress: { done: number; total: number } | null;
  refreshing: boolean;
  writingPath: string;
  deletingPath: string;
  onQuery: (value: string) => void;
  onFilter: (value: CatalogFilter) => void;
  onCollection: (value: string) => void;
  onPreview: (item: LibraryItem) => void;
  onPublishOne: (item: LibraryItem) => void;
  onDeleteDraft: (item: LibraryItem) => void;
  clearing: boolean;
  onPublishWritten: () => void;
  onPublishDrafted: () => void;
  onRefresh: () => void;
  onStopPublish: () => void;
  panel: "library" | "quotas" | "brush";
  onPanel: (panel: "library" | "quotas" | "brush") => void;
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const hostRef = useRef<HTMLDivElement>(null);
  const [hostWidth, setHostWidth] = useState(0);
  useEffect(() => {
    if (panel !== "library") return;
    const node = hostRef.current;
    if (!node) return;
    const apply = () => setHostWidth(node.clientWidth);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(node);
    return () => observer.disconnect();
  }, [panel]);
  const [authorWidth, dynastyWidth, createdWidth, writtenWidth, updatedWidth, statusWidth] = useMemo(
    () => middleWidths(hostWidth),
    [hostWidth],
  );
  const tableWidth = TITLE_WIDTH + COVER_WIDTH + ACTION_WIDTH + authorWidth + dynastyWidth + createdWidth + writtenWidth + updatedWidth + statusWidth;
  const scoped = useMemo(
    () => (collection ? items.filter((item) => item.collection === collection) : items),
    [collection, items],
  );
  const writtenCount = scoped.filter((item) => articleStatus(item, drafts) === "written").length;
  const draftedCount = scoped.filter(
    (item) => articleStatus(item, drafts) === "drafted" && item.path && matchingDraft(item, drafts),
  ).length;
  const batchCount = filter === "drafted" ? draftedCount : writtenCount;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scoped.filter((item) => {
      if (articleStatus(item, drafts) !== filter) return false;
      if (!q) return true;
      const indexText = item.listed ? String(item.index).padStart(3, "0") : "";
      const book = collectionTitle(item.collection);
      return `${item.collection} ${book} ${item.index} ${indexText} ${item.author} ${item.title}`
        .toLowerCase()
        .includes(q);
    });
  }, [drafts, filter, query, scoped]);

  useEffect(() => {
    setPage(1);
  }, [collection, filter, query]);

  return (
    <div className="board">
      <aside className="collection-nav">
        <Menu
          className="collection-menu"
          mode="inline"
          selectedKeys={panel === "library" ? (collection ? [collection] : []) : [panel]}
          items={[
            ...(checkedIds.length > 0 ? [menuGroup("已检查", checkedIds)] : []),
            ...(uncheckedIds.length > 0 ? [menuGroup("未检查", uncheckedIds)] : []),
            { type: "divider" as const },
            { key: "brush", label: "刷草稿" },
            { key: "quotas", label: "调用接口展示" },
          ]}
          onClick={({ key }) => {
            if (key === "quotas" || key === "brush") onPanel(key);
            else onCollection(key);
          }}
        />
      </aside>
      <section className="board-main">
        {panel === "quotas" ? (
          <QuotaBoard />
        ) : panel === "brush" ? (
          <BrushBoard />
        ) : (
        <>
        <div className="board-toolbar">
          <Segmented
            value={filter}
            onChange={(value) => onFilter(value as CatalogFilter)}
            options={[
              { label: "已成稿", value: "written" },
              { label: "未成稿", value: "pending" },
              { label: "已入草稿", value: "drafted" },
            ]}
          />
          {filter === "written" || filter === "drafted" ? (
            <Button
              className="batch-draft"
              danger={publishing}
              disabled={!publishing && batchCount === 0}
              onClick={publishing ? onStopPublish : filter === "drafted" ? onPublishDrafted : onPublishWritten}
            >
              {publishing ? (
                `停止 ${publishProgress?.done ?? 0}/${publishProgress?.total ?? batchCount}`
              ) : (
                <>
                  全部写入草稿箱
                  <span className="batch-draft-count">{batchCount}</span>
                </>
              )}
            </Button>
          ) : null}
          <Button icon={<ReloadOutlined />} loading={refreshing} disabled={publishing || clearing} onClick={onRefresh}>
            刷新
          </Button>
          <Input.Search
            className="board-search"
            allowClear
            placeholder="搜篇名、起句、作者或编号"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
          />
        </div>
        <div
          ref={hostRef}
          className="article-table-host"
          style={{ ["--title-width" as string]: `${TITLE_WIDTH}px`, ["--table-width" as string]: `${tableWidth}px` }}
        >
        <Table<LibraryItem>
          className="article-table"
          rowKey={(item) => item.path ?? `missing:${item.collection}:${item.index}`}
          loading={booting}
          dataSource={visible}
          scroll={{ x: tableWidth, y: "100%" }}
          pagination={{
            current: page,
            pageSize,
            total: visible.length,
            showSizeChanger: true,
            pageSizeOptions: [10, 20, 50],
            showTotal: (total) => `共 ${total} 篇`,
            onChange: (nextPage, nextSize) => {
              setPage(nextPage);
              setPageSize(nextSize);
            },
          }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有符合条件的篇目" /> }}
          columns={[
            {
              title: "标题",
              dataIndex: "title",
              fixed: "left",
              width: TITLE_WIDTH,
              className: "col-title",
              render: (_value, item) => (
                <span>
                  {item.listed ? (
                    <Text type="secondary" className="table-index">
                      {String(item.index).padStart(3, "0")}{" "}
                    </Text>
                  ) : null}
                  {item.title}
                </span>
              ),
            },
            {
              title: "封面",
              fixed: "left",
              width: COVER_WIDTH,
              className: "col-cover",
              render: (_value, item) =>
                item.coverPath ? (
                  <img
                    className="table-cover"
                    alt=""
                    src={`/api/local/cover?path=${encodeURIComponent(item.coverPath)}`}
                  />
                ) : (
                  <span className="table-cover-empty">无</span>
                ),
            },
            {
              title: "作者",
              dataIndex: "author",
              width: authorWidth,
              render: (author: string) => author || "未署名",
            },
            {
              title: "朝代",
              width: dynastyWidth,
              render: (_value, item) => dynastyOf(item.collection),
            },
            {
              title: "创建时间",
              width: createdWidth,
              render: (_value, item) => formatTime(item.createdAt),
            },
            {
              title: "成稿时间",
              width: writtenWidth,
              render: (_value, item) => formatTime(item.writtenAt),
            },
            {
              title: "更新时间",
              width: updatedWidth,
              render: (_value, item) => formatTime(matchingDraft(item, drafts)?.updatedAt),
            },
            {
              title: "是否成稿",
              width: statusWidth,
              render: (_value, item) => {
                const mark = statusMark(item, drafts);
                return (
                  <Tag variant="filled" color={mark.color}>
                    {mark.label}
                  </Tag>
                );
              },
            },
            {
              title: "操作",
              fixed: "right",
              width: ACTION_WIDTH,
              className: "col-actions",
              render: (_value, item) => {
                const copy = matchingDraft(item, drafts);
                return (
                  <Flex className="row-actions" align="center">
                    <Button
                      type="link"
                      size="small"
                      disabled={!item.path || publishing}
                      loading={writingPath === item.path}
                      onClick={() => onPublishOne(item)}
                    >
                      {copy ? "更新草稿" : "发布到草稿"}
                    </Button>
                    <Button
                      type="link"
                      size="small"
                      danger
                      disabled={!copy || publishing}
                      loading={deletingPath === (item.path ?? "")}
                      onClick={() => onDeleteDraft(item)}
                    >
                      删除
                    </Button>
                    <Button type="link" size="small" onClick={() => onPreview(item)}>
                      预览
                    </Button>
                  </Flex>
                );
              },
            },
          ]}
        />
        </div>
        </>
        )}
      </section>
    </div>
  );
}

export function PreviewDialog({
  open,
  selected,
  preview,
  title,
  onClose,
}: {
  open: boolean;
  selected: LibraryItem | null;
  preview: PreviewState;
  title: string;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width="min(560px, calc(100vw - 32px))"
      destroyOnHidden
      title={title}
      styles={{ body: { maxHeight: "72vh", overflow: "auto", background: "#f3efe6" } }}
    >
      <Text type="secondary">
        {selected
          ? selected.listed
            ? `第 ${selected.index} 首 · ${selected.author}`
            : `表外成稿 · ${selected.author || "未署名"}`
          : "预览"}
      </Text>
      {preview.kind === "ready"
        ? preview.notes.map((note) => (
            <Alert key={note} type="warning" showIcon title={note} style={{ marginTop: 8 }} />
          ))
        : null}
      <article className="sheet" style={{ marginTop: 16 }}>
        {preview.kind === "loading" || preview.kind === "idle" ? (
          <Flex justify="center" style={{ padding: 48 }}>
            <Spin description="正在生成预览">
              <div style={{ width: 160, height: 24 }} />
            </Spin>
          </Flex>
        ) : preview.kind === "empty" ? (
          <Empty
            description={
              selected?.collection
                ? `这篇还没有成稿，写好放到 collections/${selected.review}/${selected.collection}/article 后再预览。`
                : "这篇还没有成稿。"
            }
          />
        ) : preview.kind === "error" ? (
          <Alert type="error" showIcon title={preview.message} />
        ) : (
          <>
            {preview.coverPath ? (
              <img
                className="sheet-cover"
                alt=""
                src={`/api/local/cover?path=${encodeURIComponent(preview.coverPath)}`}
              />
            ) : (
              <p className="sheet-cover-missing">这篇成稿还没有同名封面。</p>
            )}
            <div dangerouslySetInnerHTML={{ __html: preview.html }} />
          </>
        )}
      </article>
    </Modal>
  );
}
