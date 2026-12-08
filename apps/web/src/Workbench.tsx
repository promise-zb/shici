import { App, Button, Layout, Space, Tag } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { ArticleBoard, PreviewDialog } from "./Browse";
import { draftTitle } from "./Desk";
import { articleStatus, draftCopies, matchingDraft, type DraftCopy } from "./drafts";
import type {
  CatalogFilter,
  DraftListItem,
  DraftListResponse,
  DraftMutationResponse,
  LibraryItem,
  LibraryResponse,
  PreviewResponse,
  PreviewState,
  StatusResponse,
} from "./types";

const { Header } = Layout;

type PublishJob = {
  running: boolean;
  done: number;
  total: number;
};

const SCHEDULED_TITLES = new Set([
  "唐诗三百首鉴赏｜《杂诗三首·其二》：客中逢故里，一问寄寒梅",
  "唐诗三百首鉴赏｜《无题·相见时难别亦难》：春蚕凝别意，蜡泪寄相思",
  "唐诗三百首鉴赏｜《咏怀古迹·其五》：大名垂宇宙，遗像肃清高",
]);

export function Workbench() {
  const { message, modal } = App.useApp();
  const messageRef = useRef(message);
  useEffect(() => {
    messageRef.current = message;
  });
  const previewToken = useRef(0);
  const [booting, setBooting] = useState(true);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [filter, setFilter] = useState<CatalogFilter>("written");
  const [pathCollection, setPathCollection] = useState(readCollection);
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [preview, setPreview] = useState<PreviewState>({ kind: "idle" });
  const [draftRecords, setDraftRecords] = useState<DraftListItem[]>([]);
  const [writingPath, setWritingPath] = useState("");
  const [deletingPath, setDeletingPath] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [jobs, setJobs] = useState<Record<string, PublishJob>>({});
  const [clearing, setClearing] = useState<PublishJob | null>(null);
  const [panel, setPanel] = useState<"library" | "quotas" | "brush">("library");
  const stopFlags = useRef<Record<string, boolean>>({});
  const stopClear = useRef(false);
  const freshDraftAt = useRef(new Map<string, number>());

  const selected = items.find((item) => itemKey(item) === selectedKey) ?? null;
  const drafts = useMemo(() => draftCopies(draftRecords), [draftRecords]);

  const loadDraftRecords = useCallback(async () => {
    try {
      setDraftRecords(await fetchDraftPages());
    } catch {
      const saved = await savedDraftRecords();
      setDraftRecords((current) => mergeFreshDrafts(saved, current, freshDraftAt.current));
    }
  }, []);

  const openPreview = useCallback(async (item: LibraryItem) => {
    const key = itemKey(item);
    setSelectedKey(key);
    setPreviewOpen(true);
    const token = ++previewToken.current;
    if (!item.path) {
      setPreview({ kind: "empty" });
      return;
    }
    setPreview({ kind: "loading" });
    try {
      const data = await api<PreviewResponse>(
        `/api/local/preview?path=${encodeURIComponent(item.path)}`,
      );
      if (previewToken.current !== token) return;
      setPreview({
        kind: "ready",
        title: data.title,
        notes: data.notes ?? [],
        html: data.html,
        ...(data.coverPath ? { coverPath: data.coverPath } : {}),
      });
    } catch (error) {
      if (previewToken.current !== token) return;
      setPreview({ kind: "error", message: errorText(error) });
    }
  }, []);

  const reload = useCallback(async () => {
    const [statusBody, library] = await Promise.all([
      api<StatusResponse>("/api/local/status"),
      api<LibraryResponse>("/api/local/articles"),
    ]);
    const libraryItems = library.items ?? [];
    setStatus(statusBody);
    setItems(libraryItems);
    if (statusBody.configured) await loadDraftRecords();
  }, [loadDraftRecords]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await reload();
      } catch (error) {
        if (!cancelled) messageRef.current.error(errorText(error));
      } finally {
        if (!cancelled) setBooting(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  async function refresh() {
    setRefreshing(true);
    try {
      await reload();
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setRefreshing(false);
    }
  }

  const { checkedIds, uncheckedIds } = useMemo(() => {
    const checked: string[] = [];
    const unchecked: string[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.collection)) continue;
      seen.add(item.collection);
      (item.review === "checked" ? checked : unchecked).push(item.collection);
    }
    return { checkedIds: checked, uncheckedIds: unchecked };
  }, [items]);
  const collectionIds = [...checkedIds, ...uncheckedIds];
  const collection = collectionIds.includes(pathCollection)
    ? pathCollection
    : (checkedIds[0] ?? uncheckedIds[0] ?? "");

  useEffect(() => {
    const sync = () => setPathCollection(readCollection());
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, []);

  useEffect(() => {
    if (!collection) return;
    const next = `/${collection}`;
    if (location.pathname !== next) history.replaceState(null, "", next);
  }, [collection]);

  function openCollection(id: string) {
    setPanel("library");
    const next = `/${id}`;
    if (location.pathname !== next) history.pushState(null, "", next);
    setPathCollection(id);
  }

  useEffect(() => {
    document.title = "公众号工作台";
  }, []);

  function readyToDraft(collectionId: string): LibraryItem[] {
    return items.filter(
      (item) => item.collection === collectionId && articleStatus(item, drafts) === "written" && item.path,
    );
  }

  function publishWritten() {
    const job = jobs[collection];
    if (job?.running) return;
    if (!status?.configured) {
      message.warning("还没有配置公众号。");
      return;
    }
    const ready = readyToDraft(collection);
    if (ready.length === 0) {
      message.info("没有可写入的已成稿。");
      return;
    }
    const updates = ready.filter((item) => matchingDraft(item, drafts)).length;
    const missingCover = ready.filter((item) => !item.coverPath).length;
    modal.confirm({
      title: "把已成稿写入草稿箱",
      content: `当前 ${ready.length} 篇。其中 ${updates} 篇会更新原来的草稿，${ready.length - updates} 篇新增。${
        missingCover > 0 ? `其中 ${missingCover} 篇没有封面，会跳过。` : ""
      }`,
      okText: "开始写入",
      cancelText: "取消",
      onOk: () => {
        void runPublish(collection, ready);
      },
    });
  }

  function publishDrafted() {
    const job = jobs[collection];
    if (job?.running) return;
    if (!status?.configured) {
      message.warning("还没有配置公众号。");
      return;
    }
    const ready = items.filter(
      (item) =>
        item.collection === collection &&
        item.path &&
        articleStatus(item, drafts) === "drafted" &&
        matchingDraft(item, drafts),
    );
    if (ready.length === 0) {
      message.info("没有可更新的草稿。");
      return;
    }
    const missingCover = ready.filter((item) => !item.coverPath).length;
    modal.confirm({
      title: "按当前排版更新草稿",
      content: `当前 ${ready.length} 篇都会写回原来的草稿，不会新增。${
        missingCover > 0 ? `其中 ${missingCover} 篇没有封面，会跳过。` : ""
      }`,
      okText: "开始更新",
      cancelText: "取消",
      onOk: () => {
        void runPublish(collection, ready);
      },
    });
  }

  function setJob(collectionId: string, job: PublishJob) {
    setJobs((current) => ({ ...current, [collectionId]: job }));
  }

  async function runPublish(collectionId: string, ready: LibraryItem[]) {
    stopFlags.current[collectionId] = false;
    setJob(collectionId, { running: true, done: 0, total: ready.length });
    let ok = 0;
    const failures: string[] = [];
    try {
      for (let index = 0; index < ready.length; index += 1) {
        if (stopFlags.current[collectionId]) break;
        const item = ready[index];
        if (!item?.path || !item.coverPath) {
          failures.push(`${articleLabel(item)}：缺少封面`);
        } else {
          try {
            const result = await writeDraft(item, drafts);
            if (item.path && result.media_id) markDraftFresh(item.path, result.media_id);
            ok += 1;
          } catch (error) {
            failures.push(`${articleLabel(item)}：${errorText(error)}`);
          }
        }
        setJob(collectionId, { running: true, done: index + 1, total: ready.length });
      }
    } finally {
      setJob(collectionId, { running: false, done: 0, total: 0 });
    }
    if (status?.configured) await loadDraftRecords();
    const stopped = stopFlags.current[collectionId] ?? false;
    if (failures.length === 0) {
      message.success(stopped ? `已停止，写入 ${ok} 篇。` : `已写入草稿箱 ${ok} 篇。`);
      return;
    }
    modal.info({
      title: stopped ? "已停止" : "写入结束",
      content: (
        <div>
          <div>
            成功 {ok} 篇，未写入 {failures.length} 篇。
          </div>
          {failures.slice(0, 8).map((line) => (
            <div key={line}>{line}</div>
          ))}
          {failures.length > 8 ? <div>其余 {failures.length - 8} 篇没有列在这里。</div> : null}
        </div>
      ),
    });
  }

  async function publishOne(item: LibraryItem) {
    if (!item.path || jobs[item.collection]?.running) return;
    if (!status?.configured) {
      message.warning("还没有配置公众号。");
      return;
    }
    const copy = matchingDraft(item, drafts);
    const method = copy ? "PUT" : "POST";
    setWritingPath(item.path);
    try {
      const result = await writeDraft(item, drafts);
      if (item.path && result.media_id) markDraftFresh(item.path, result.media_id);
      message.success(<DraftResult method={method} result={result} />);
      await loadDraftRecords();
    } catch (error) {
      message.error(errorText(error));
    } finally {
      setWritingPath("");
    }
  }

  function markDraftFresh(path: string, mediaId: string) {
    setItems((current) =>
      current.map((item) => (item.path === path ? { ...item, draftMediaId: mediaId } : item)),
    );
    const now = Date.now();
    freshDraftAt.current.set(mediaId, now);
    setDraftRecords((current) =>
      current.map((record) =>
        record.sourcePath === path ? { ...record, media_id: mediaId, update_time: now } : record,
      ),
    );
  }

  function clearDraftBox() {
    if (clearing?.running || jobs[collection]?.running) return;
    modal.confirm({
      title: "清空草稿箱",
      content:
        "删除草稿箱里能找到的全部草稿，删除后不能恢复。已经排期的三篇唐诗会留下。草稿列表拉不到时，按本机记下的编号删除。",
      okText: "全部删除",
      cancelText: "取消",
      okButtonProps: { danger: true },
      onOk: () => {
        void runClear();
      },
    });
  }

  async function runClear() {
    stopClear.current = false;
    let targets: string[] = [];
    try {
      const records = await fetchDraftPages();
      targets = records.filter((item) => !isScheduledDraft(item)).map((item) => item.media_id);
    } catch (error) {
      try {
        const saved = await api<{ mediaIds: string[] }>("/api/local/draft-ids");
        targets = saved.mediaIds;
      } catch (savedError) {
        message.error(errorText(savedError));
        return;
      }
      message.warning(
        `${errorText(error)} 改为按本机记下的 ${targets.length} 个编号删除。已排期的唐诗不在这份记录里。`,
      );
    }
    const mediaIds = [...new Set(targets)];
    if (mediaIds.length === 0) {
      message.info("没有可删除的草稿。");
      return;
    }
    setClearing({ running: true, done: 0, total: mediaIds.length });
    const deleted = new Set<string>();
    const failures: string[] = [];
    let stopped = false;
    try {
      for (let index = 0; index < mediaIds.length; index += 1) {
        if (stopClear.current) {
          stopped = true;
          break;
        }
        const mediaId = mediaIds[index] ?? "";
        try {
          await api(`/api/drafts/${encodeURIComponent(mediaId)}`, { method: "DELETE" });
          deleted.add(mediaId);
        } catch (error) {
          failures.push(errorText(error));
        }
        setClearing({ running: true, done: index + 1, total: mediaIds.length });
      }
    } finally {
      setClearing(null);
    }
    setDraftRecords((current) => current.filter((record) => !deleted.has(record.media_id)));
    setItems((current) =>
      current.map((item) =>
        item.draftMediaId && deleted.has(item.draftMediaId)
          ? { ...item, draftMediaId: undefined }
          : item,
      ),
    );
    const summary = `已删除 ${deleted.size} 篇。`;
    if (failures.length > 0 || stopped) {
      message.warning(
        `${summary}${stopped ? "已停止。" : ""}${failures.length > 0 ? `${failures.length} 篇没删掉。` : ""}`,
      );
      return;
    }
    message.success(summary);
  }

  function deleteDraft(item: LibraryItem) {
    const marked = item.draftMediaId
      ? draftRecords.filter((record) => record.media_id === item.draftMediaId)
      : [];
    const matches =
      marked.length > 0
        ? marked
        : draftRecords.filter(
            (record) => item.publishTitle && draftTitle(record) === item.publishTitle,
          );
    if (matches.length === 0) return;
    modal.confirm({
      title: "删除草稿",
      content:
        matches.length === 1
          ? `从草稿箱删除「${item.title}」？删除后不能恢复。`
          : `「${item.title}」在草稿箱里有 ${matches.length} 篇，会全部删除，不能恢复。`,
      okText: "删除",
      cancelText: "取消",
      okButtonProps: { danger: true },
      onOk: async () => {
        setDeletingPath(item.path ?? itemKey(item));
        try {
          for (const record of matches) {
            await api(`/api/drafts/${encodeURIComponent(record.media_id)}`, { method: "DELETE" });
          }
          message.success("已从草稿箱删除。");
          await loadDraftRecords();
        } catch (error) {
          message.error(errorText(error));
          throw error;
        } finally {
          setDeletingPath("");
        }
      },
    });
  }

  const previewTitle =
    preview.kind === "ready" ? preview.title : selected ? selected.title : "预览";

  return (
    <Layout className="workbench">
      <Header className="workbench-header">
        <h1>公众号工作台</h1>
        <Button
          danger
          disabled={(jobs[collection]?.running ?? false) && !clearing?.running}
          onClick={
            clearing?.running
              ? () => {
                  stopClear.current = true;
                }
              : clearDraftBox
          }
        >
          {clearing?.running
            ? `停止 ${clearing.done}/${clearing.total}`
            : "清空草稿箱"}
        </Button>
        <Space className="workbench-status" size={8}>
          <Tag color={status?.configured ? "success" : "warning"}>
            {status?.configured ? "公众号已配置" : "公众号未配置"}
          </Tag>
          <Tag>{status?.author ? `作者 ${status.author}` : "作者未设置"}</Tag>
        </Space>
      </Header>
      <ArticleBoard
        booting={booting}
        items={items}
        query={query}
        filter={filter}
        collection={collection}
        checkedIds={checkedIds}
        uncheckedIds={uncheckedIds}
        drafts={drafts}
        publishing={jobs[collection]?.running ?? false}
        publishProgress={
          jobs[collection]?.running
            ? { done: jobs[collection]?.done ?? 0, total: jobs[collection]?.total ?? 0 }
            : null
        }
        writingPath={writingPath}
        deletingPath={deletingPath}
        onQuery={setQuery}
        onFilter={setFilter}
        onCollection={openCollection}
        onPreview={(item) => void openPreview(item)}
        onPublishOne={(item) => void publishOne(item)}
        onDeleteDraft={deleteDraft}
        clearing={clearing?.running ?? false}
        refreshing={refreshing}
        onPublishWritten={publishWritten}
        onPublishDrafted={publishDrafted}
        onRefresh={() => void refresh()}
        onStopPublish={() => {
          stopFlags.current[collection] = true;
        }}
        panel={panel}
        onPanel={setPanel}
      />
      <PreviewDialog
        open={previewOpen}
        selected={selected}
        preview={preview}
        title={previewTitle}
        onClose={() => setPreviewOpen(false)}
      />
    </Layout>
  );
}

function DraftResult({
  method,
  result,
}: {
  method: "POST" | "PUT";
  result: DraftMutationResponse;
}) {
  return (
    <div>
      <div>{method === "POST" ? "已写入草稿箱" : "已更新草稿"}</div>
      {result.title ? <div>标题：{result.title}</div> : null}
      {result.media_id ? <div>media_id：{result.media_id}</div> : null}
      {result.notes?.map((note) => (
        <div key={note}>{note}</div>
      ))}
    </div>
  );
}

async function writeDraft(
  item: LibraryItem,
  drafts: ReadonlyMap<string, DraftCopy>,
): Promise<DraftMutationResponse> {
  const copy = matchingDraft(item, drafts);
  if (copy) {
    let last: DraftMutationResponse = {};
    for (const mediaId of copy.mediaIds) {
      last = await api<DraftMutationResponse>(`/api/drafts/${encodeURIComponent(mediaId)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ markdownPath: item.path }),
      });
    }
    return last;
  }
  return api<DraftMutationResponse>("/api/drafts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ markdownPath: item.path }),
  });
}

async function savedDraftRecords(): Promise<DraftListItem[]> {
  const saved = await api<{
    synced?: boolean;
    items?: { media_id: string; update_time?: number; title?: string; sourcePath?: string }[];
    links?: { path: string; mediaIds: string[] }[];
  }>("/api/local/draft-ids");
  if (saved.synced) {
    return (saved.items ?? []).map((item) => ({
      media_id: item.media_id,
      update_time: item.update_time ?? 0,
      ...(item.sourcePath ? { sourcePath: item.sourcePath } : {}),
      ...(item.title ? { content: { news_item: [{ title: item.title }] } } : {}),
    }));
  }
  return (saved.links ?? []).flatMap((link) =>
    link.mediaIds.map((mediaId) => ({
      media_id: mediaId,
      sourcePath: link.path,
      update_time: 0,
    })),
  );
}

function mergeFreshDrafts(
  saved: readonly DraftListItem[],
  current: readonly DraftListItem[],
  freshAt: ReadonlyMap<string, number>,
): DraftListItem[] {
  const fresh = new Map(
    current.filter((record) => record.update_time).map((record) => [record.media_id, record]),
  );
  return saved.map((record) => {
    const stamped = freshAt.get(record.media_id);
    if (stamped) return { ...record, update_time: stamped };
    return fresh.get(record.media_id) ?? record;
  });
}

async function fetchDraftPages(): Promise<DraftListItem[]> {
  const records: DraftListItem[] = [];
  let nextOffset = 0;
  let total = Number.POSITIVE_INFINITY;
  while (nextOffset < total) {
    const data = await api<DraftListResponse>(`/api/drafts?offset=${nextOffset}&count=20`);
    const batch = data.item ?? [];
    total = data.total_count ?? batch.length;
    for (const item of batch) {
      if (!isScheduledDraft(item)) records.push(item);
    }
    if (batch.length === 0) break;
    nextOffset += batch.length;
  }
  return records;
}

function readCollection(): string {
  return decodeURIComponent(location.pathname.replace(/^\/+|\/+$/g, ""));
}

function isScheduledDraft(item: DraftListItem): boolean {
  const title = item.content?.news_item?.[0]?.title ?? "";
  return SCHEDULED_TITLES.has(title);
}

function articleLabel(item: LibraryItem | undefined): string {
  if (!item) return "未知篇目";
  const index = item.listed ? String(item.index).padStart(3, "0") : "表外";
  return `${index} ${item.title}`;
}

function itemKey(item: LibraryItem): string {
  return item.path ?? `missing:${item.collection}:${item.index}`;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
