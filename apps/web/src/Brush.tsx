import { ReloadOutlined } from "@ant-design/icons";
import {
  Alert,
  App,
  Button,
  Checkbox,
  Empty,
  Flex,
  Input,
  Radio,
  Segmented,
  Select,
  Table,
  Typography,
} from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import type { DraftListItem, DraftListResponse } from "./types";

const { Title, Text, Paragraph } = Typography;

interface BrushField {
  key: string;
  label: string;
  kind: "switch" | "text";
  group: "开关" | "填写";
  on?: string;
  off?: string;
  placeholder?: string;
  max?: number;
  defaultValue?: number | string;
}

interface BrushScope {
  id: "one" | "some" | "all" | "scheduled";
  label: string;
  detail: string;
}

interface ScheduledDraft {
  media_id: string;
  title: string;
}

interface PatchResult {
  result?: "updated" | "failed";
  title?: string;
  errcode?: number;
  error?: string;
}

interface FailureRow {
  mediaId: string;
  title: string;
  error: string;
  errcode?: number;
}

interface Target {
  mediaId: string;
  title: string;
}

const STOP_CODES = new Set([45009, 88000]);

export function BrushBoard() {
  const { message, modal } = App.useApp();
  const stop = useRef(false);
  const [fields, setFields] = useState<BrushField[]>([]);
  const [scopes, setScopes] = useState<BrushScope[]>([]);
  const [drafts, setDrafts] = useState<DraftListItem[]>([]);
  const [scheduled, setScheduled] = useState<ScheduledDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [scope, setScope] = useState<BrushScope["id"]>("one");
  const [enabled, setEnabled] = useState<Record<string, boolean>>({});
  const [values, setValues] = useState<Record<string, number | string>>({});
  const [oneId, setOneId] = useState<string>();
  const [someIds, setSomeIds] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [updated, setUpdated] = useState(0);
  const [failures, setFailures] = useState<FailureRow[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const catalog = await api<{
        fields?: BrushField[];
        scopes?: BrushScope[];
        scheduled?: ScheduledDraft[];
      }>("/api/drafts/brush");
      const nextFields = catalog.fields ?? [];
      setFields(nextFields);
      setScopes(catalog.scopes ?? []);
      setScheduled(catalog.scheduled ?? []);
      setValues((current) => {
        const next = { ...current };
        for (const field of nextFields) {
          if (next[field.key] === undefined && field.defaultValue !== undefined) {
            next[field.key] = field.defaultValue;
          }
        }
        return next;
      });
      setDrafts(await fetchDraftPages());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const scheduledIds = useMemo(() => new Set(scheduled.map((item) => item.media_id)), [scheduled]);
  const draftOptions = useMemo(
    () =>
      drafts.map((item) => {
        const title = item.content?.news_item?.[0]?.title || "（无标题）";
        return {
          value: item.media_id,
          label: scheduledIds.has(item.media_id) ? `${title}（定时）` : title,
        };
      }),
    [drafts, scheduledIds],
  );

  const targets = useMemo(() => resolveTargets(scope, drafts, scheduled, oneId, someIds), [
    drafts,
    oneId,
    scheduled,
    scope,
    someIds,
  ]);
  const scopeDetail = scopes.find((item) => item.id === scope)?.detail ?? "";

  async function start(list: Target[]) {
    const patch = buildPatch(fields, enabled, values);
    if (!patch) {
      message.warning("先勾选要修改的项。");
      return;
    }
    if (list.length === 0) {
      message.warning(scope === "scheduled" ? "还没有识别到定时发布的稿。" : "没有要处理的草稿。");
      return;
    }
    if (scope === "all" || scope === "scheduled") {
      const lines = describePatch(fields, enabled, values);
      modal.confirm({
        title: scope === "all" ? "处理全部草稿" : "处理定时发布的稿",
        content: (
          <div>
            <div>{`共 ${list.length} 篇。没勾选的字段保持原稿。`}</div>
            {lines.map((line) => (
              <div key={line}>{line}</div>
            ))}
          </div>
        ),
        okText: "开始处理",
        cancelText: "取消",
        onOk: () => run(list, patch),
      });
      return;
    }
    await run(list, patch);
  }

  async function run(list: Target[], patch: Record<string, number | string>) {
    stop.current = false;
    setRunning(true);
    setDone(0);
    setTotal(list.length);
    setUpdated(0);
    setFailures([]);
    let succeeded = 0;
    const failed: FailureRow[] = [];
    let sawScheduled = false;
    try {
      for (const target of list) {
        if (stop.current) break;
        let row: FailureRow | undefined;
        try {
          const result = await api<PatchResult>(`/api/drafts/${encodeURIComponent(target.mediaId)}/patch`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(patch),
          });
          if (result.result === "failed") {
            row = {
              mediaId: target.mediaId,
              title: result.title || target.title,
              error: result.error || "更新失败",
              ...(result.errcode !== undefined ? { errcode: result.errcode } : {}),
            };
            if (result.errcode === 53407) sawScheduled = true;
          } else {
            succeeded += 1;
          }
        } catch (error) {
          row = {
            mediaId: target.mediaId,
            title: target.title,
            error: error instanceof Error ? error.message : String(error),
          };
        }
        if (row) {
          failed.push(row);
          setFailures([...failed]);
          if (row.errcode !== undefined && STOP_CODES.has(row.errcode)) {
            message.error(row.errcode === 45009 ? "今天的接口额度用完了，已停下来。" : row.error);
            break;
          }
        }
        setDone((current) => current + 1);
        setUpdated(succeeded);
      }
    } finally {
      setRunning(false);
      setUpdated(succeeded);
      setFailures(failed);
      if (sawScheduled) {
        const catalog = await api<{ scheduled?: ScheduledDraft[] }>("/api/drafts/brush").catch(() => null);
        if (catalog?.scheduled) setScheduled(catalog.scheduled);
      }
    }
  }

  const switchFields = fields.filter((field) => field.group === "开关");
  const textFields = fields.filter((field) => field.group === "填写");

  return (
    <section className="brush-board">
      <Flex justify="space-between" align="center" gap={12}>
        <div>
          <Title level={5} style={{ margin: 0 }}>
            刷草稿
          </Title>
          <Paragraph type="secondary" style={{ margin: "4px 0 0" }}>
            勾选要改的项，再选范围。没勾选的保持原稿，正文和封面裁剪会原样写回。
          </Paragraph>
        </div>
        <Button icon={<ReloadOutlined />} loading={loading} disabled={running} onClick={() => void load()}>
          刷新
        </Button>
      </Flex>
      {loadError ? <Alert type="warning" showIcon title={loadError} /> : null}
      <div className="brush-grid">
        <div>
          <Title level={5}>开关</Title>
          {switchFields.map((field) => (
            <FieldRow
              key={field.key}
              field={field}
              enabled={Boolean(enabled[field.key])}
              value={values[field.key]}
              onEnabled={(checked) => setEnabled((current) => ({ ...current, [field.key]: checked }))}
              onValue={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
            />
          ))}
          <Title level={5}>填写</Title>
          {textFields.map((field) => (
            <FieldRow
              key={field.key}
              field={field}
              enabled={Boolean(enabled[field.key])}
              value={values[field.key]}
              onEnabled={(checked) => setEnabled((current) => ({ ...current, [field.key]: checked }))}
              onValue={(value) => setValues((current) => ({ ...current, [field.key]: value }))}
            />
          ))}
        </div>
        <div>
          <Title level={5}>范围</Title>
          <Radio.Group
            value={scope}
            onChange={(event) => setScope(event.target.value as BrushScope["id"])}
            options={scopes.map((item) => ({ label: item.label, value: item.id }))}
          />
          <Paragraph type="secondary" style={{ marginTop: 8 }}>
            {scopeDetail}
            {scope === "scheduled"
              ? " 微信不允许改正在定时的稿，处理时会失败并留在下面，取消定时后可以重试。"
              : ""}
          </Paragraph>
          {scope === "one" || scope === "some" ? (
            <Select
              showSearch
              allowClear
              mode={scope === "some" ? "multiple" : undefined}
              style={{ width: "100%" }}
              placeholder={scope === "one" ? "选择一篇草稿" : "选择多篇草稿"}
              options={draftOptions}
              optionFilterProp="label"
              value={scope === "one" ? oneId : someIds}
              onChange={(value) => {
                if (scope === "one") setOneId(typeof value === "string" ? value : undefined);
                else setSomeIds(Array.isArray(value) ? value : []);
              }}
            />
          ) : (
            <Text>
              {scope === "all" ? `草稿箱 ${drafts.length} 篇` : `已识别 ${scheduled.length} 篇`}
            </Text>
          )}
          {scope === "scheduled" && scheduled.length > 0 ? (
            <ul className="brush-scheduled">
              {scheduled.map((item) => (
                <li key={item.media_id}>{item.title || item.media_id}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>
      <Flex align="center" gap={12} wrap>
        <Button
          type="primary"
          disabled={loading}
          danger={running}
          onClick={() => {
            if (running) {
              stop.current = true;
              return;
            }
            void start(targets);
          }}
        >
          {running ? `停止 ${done}/${total}` : "开始处理"}
        </Button>
        <Button
          disabled={running || failures.length === 0}
          onClick={() => {
            const patch = buildPatch(fields, enabled, values);
            if (!patch) {
              message.warning("先勾选要修改的项。");
              return;
            }
            void run(failuresToTargets(failures), patch);
          }}
        >
          一键重试失败项
        </Button>
        <Text type="secondary">
          {total > 0 ? `已处理 ${done}/${total}，成功 ${updated}，失败 ${failures.length}` : "还没有开始"}
        </Text>
      </Flex>
      <Table<FailureRow>
        className="article-table brush-failures"
        rowKey="mediaId"
        dataSource={failures}
        pagination={false}
        scroll={{ y: 280 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="失败的稿会出现在这里" /> }}
        columns={[
          { title: "标题", dataIndex: "title", ellipsis: true },
          {
            title: "原因",
            dataIndex: "error",
            render: (value: string, row) => (
              <div>
                <Text type="danger">{value}</Text>
                {row.errcode === 53407 ? (
                  <div>
                    <Text type="secondary">取消定时后可重试</Text>
                  </div>
                ) : null}
              </div>
            ),
          },
        ]}
      />
    </section>
  );
}

function FieldRow({
  field,
  enabled,
  value,
  onEnabled,
  onValue,
}: {
  field: BrushField;
  enabled: boolean;
  value: number | string | undefined;
  onEnabled: (checked: boolean) => void;
  onValue: (value: number | string) => void;
}) {
  return (
    <div className="brush-field">
      <Checkbox checked={enabled} onChange={(event) => onEnabled(event.target.checked)}>
        {field.label}
      </Checkbox>
      {field.kind === "switch" ? (
        <Segmented
          disabled={!enabled}
          value={typeof value === "number" ? value : field.defaultValue}
          options={[
            { label: field.on ?? "开", value: 1 },
            { label: field.off ?? "关", value: 0 },
          ]}
          onChange={(next) => onValue(Number(next))}
        />
      ) : (
        <Input
          disabled={!enabled}
          value={typeof value === "string" ? value : ""}
          maxLength={field.max}
          placeholder={field.placeholder}
          onChange={(event) => onValue(event.target.value)}
        />
      )}
    </div>
  );
}

function buildPatch(
  fields: readonly BrushField[],
  enabled: Record<string, boolean>,
  values: Record<string, number | string>,
): Record<string, number | string> | undefined {
  const patch: Record<string, number | string> = {};
  for (const field of fields) {
    if (!enabled[field.key]) continue;
    const value = values[field.key] ?? field.defaultValue ?? "";
    if (field.kind === "switch") patch[field.key] = value === 1 ? 1 : 0;
    else patch[field.key] = typeof value === "string" ? value.trim() : "";
  }
  return Object.keys(patch).length > 0 ? patch : undefined;
}

function describePatch(
  fields: readonly BrushField[],
  enabled: Record<string, boolean>,
  values: Record<string, number | string>,
): string[] {
  return fields.flatMap((field) => {
    if (!enabled[field.key]) return [];
    const value = values[field.key] ?? field.defaultValue;
    if (field.kind === "switch") {
      const label = value === 1 ? field.on : field.off;
      return [`${field.label}：${label ?? value}`];
    }
    const text = typeof value === "string" ? value.trim() : "";
    return [`${field.label}：${text || "（清空）"}`];
  });
}

function resolveTargets(
  scope: BrushScope["id"],
  drafts: readonly DraftListItem[],
  scheduled: readonly ScheduledDraft[],
  oneId: string | undefined,
  someIds: readonly string[],
): Target[] {
  if (scope === "all") return drafts.map(toTarget);
  if (scope === "scheduled") {
    return scheduled.map((item) => ({ mediaId: item.media_id, title: item.title || "（无标题）" }));
  }
  if (scope === "one") return drafts.filter((item) => item.media_id === oneId).map(toTarget);
  const picked = new Set(someIds);
  return drafts.filter((item) => picked.has(item.media_id)).map(toTarget);
}

function toTarget(item: DraftListItem): Target {
  return {
    mediaId: item.media_id,
    title: item.content?.news_item?.[0]?.title || "（无标题）",
  };
}

function failuresToTargets(rows: readonly FailureRow[]): Target[] {
  return rows.map((row) => ({ mediaId: row.mediaId, title: row.title }));
}

async function fetchDraftPages(): Promise<DraftListItem[]> {
  const records: DraftListItem[] = [];
  const seen = new Set<string>();
  let offset = 0;
  let total = Number.POSITIVE_INFINITY;
  while (offset < total) {
    const data = await api<DraftListResponse>(`/api/drafts?offset=${offset}&count=20`);
    const batch = data.item ?? [];
    total = data.total_count ?? records.length + batch.length;
    for (const item of batch) {
      if (seen.has(item.media_id)) continue;
      seen.add(item.media_id);
      records.push(item);
    }
    if (batch.length === 0) break;
    offset += batch.length;
  }
  return records;
}
