import { ReloadOutlined } from "@ant-design/icons";
import { Alert, Button, Empty, Flex, Layout, Pagination, Space, Spin, Typography } from "antd";
import type { DraftListItem, LibraryItem } from "./types";

const { Sider } = Layout;
const { Title, Text, Paragraph } = Typography;

export function Desk({
  selected,
  writing,
  publishing,
  updating,
  drafts,
  draftTotal,
  offset,
  draftId,
  draftError,
  draftLoading,
  configured,
  onWrite,
  onUpdate,
  onRemove,
  onRefresh,
  onSelectDraft,
  onPage,
}: {
  selected: LibraryItem | null;
  writing: boolean;
  publishing: boolean;
  updating: boolean;
  drafts: DraftListItem[];
  draftTotal: number;
  offset: number;
  draftId: string;
  draftError: string;
  draftLoading: boolean;
  configured: boolean;
  onWrite: () => void;
  onUpdate: () => void;
  onRemove: () => void;
  onRefresh: () => void;
  onSelectDraft: (mediaId: string) => void;
  onPage: (nextOffset: number) => void;
}) {
  return (
    <Sider className="desk" width={340} theme="light">
      <div className="pane">
        <div className="pane-scroll" style={{ padding: 16 }}>
          <Title level={5}>写入草稿箱</Title>
          <Paragraph type="secondary">
            {selected
              ? `当前：${selected.listed ? `${selected.index} ` : ""}${selected.title} · ${selected.author || "未署名"}`
              : "还没有选择成稿"}
          </Paragraph>
          <Button
            type="primary"
            disabled={!selected?.path || publishing}
            loading={writing}
            onClick={onWrite}
          >
            写入草稿箱
          </Button>
          <Paragraph type="secondary" style={{ marginTop: 8 }}>
            写入会新增一篇，不会覆盖旧草稿。封面用这篇成稿在 img 里的同名图片。
          </Paragraph>
          <Flex justify="space-between" align="center" style={{ marginTop: 16 }}>
            <Title level={5} style={{ margin: 0 }}>
              草稿箱
            </Title>
            <Button icon={<ReloadOutlined />} onClick={onRefresh}>
              刷新
            </Button>
          </Flex>
          <div style={{ marginTop: 12 }}>
            {draftLoading ? (
              <Flex justify="center" style={{ padding: 16 }}>
                <Spin />
              </Flex>
            ) : draftError ? (
              <Alert type="warning" showIcon title={draftError} />
            ) : !configured ? (
              <Alert type="warning" showIcon title="还没有配置公众号，草稿箱先不读取。" />
            ) : draftTotal === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="草稿箱是空的。" />
            ) : (
              drafts.map((item) => (
                <Button
                  key={item.media_id}
                  className="draft-item"
                  block
                  type="text"
                  onClick={() => onSelectDraft(item.media_id)}
                  style={{
                    border: item.media_id === draftId ? "1px solid #8f3d32" : "1px solid #e3d8c6",
                    background: item.media_id === draftId ? "#fbf6f3" : "#fff",
                  }}
                >
                  <span className="draft-body">
                    <Text className="draft-title" strong>
                      {draftTitle(item)}
                    </Text>
                    <span className="draft-meta">
                      <Text type="secondary">{formatTime(item.update_time)}</Text>
                      <Text
                        className="draft-copy"
                        type="secondary"
                        copyable={{
                          text: item.media_id,
                          tooltips: ["复制 media_id", "已复制"],
                        }}
                        onClick={(event) => event.stopPropagation()}
                      />
                    </span>
                  </span>
                </Button>
              ))
            )}
          </div>
          {draftTotal > 20 ? (
            <Pagination
              size="small"
              style={{ marginTop: 8 }}
              current={Math.floor(offset / 20) + 1}
              pageSize={20}
              total={draftTotal}
              showSizeChanger={false}
              onChange={(page) => onPage((page - 1) * 20)}
            />
          ) : null}
          <Space style={{ marginTop: 12 }} wrap>
            <Button disabled={!selected?.path || !draftId} loading={updating} onClick={onUpdate}>
              用当前成稿更新
            </Button>
            <Button danger disabled={!draftId} onClick={onRemove}>
              删除这篇草稿
            </Button>
          </Space>
          <Paragraph type="secondary" style={{ marginTop: 8 }}>
            更新的是所选草稿里的第一篇图文。删除后不能恢复。
          </Paragraph>
        </div>
      </div>
    </Sider>
  );
}

export function draftTitle(item: DraftListItem): string {
  return item.content?.news_item?.[0]?.title || "（无标题）";
}

function formatTime(seconds: number | undefined): string {
  if (!seconds) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(seconds * 1000));
}
