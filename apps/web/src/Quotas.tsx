import { Button, Empty, Table, Tag, Typography } from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";

const { Text } = Typography;

export interface QuotaItem {
  name: string;
  path: string;
  dailyLimit: number;
  used: number;
  remain: number;
  rateCount: number;
  rateSeconds: number;
  error?: string;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("zh-CN").format(value);
}

export function QuotaBoard() {
  const [items, setItems] = useState<QuotaItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api<{ items?: QuotaItem[] }>("/api/quotas");
      setItems(data.items ?? []);
    } catch (caught) {
      setItems([]);
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="quota-board">
      <div className="quota-toolbar">
        <Text type="secondary">今天各接口的调用额度。这里只问额度，不会拉取草稿列表。</Text>
        <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load()}>
          刷新
        </Button>
      </div>
      {error ? <Empty description={error} /> : null}
      <Table<QuotaItem>
        className="article-table"
        rowKey="path"
        loading={loading}
        dataSource={items}
        pagination={false}
        scroll={{ y: "100%" }}
        locale={{ emptyText: error ? " " : "还没有额度数据" }}
        columns={[
          { title: "接口", dataIndex: "name", width: "22%" },
          {
            title: "每日上限",
            dataIndex: "dailyLimit",
            width: "16%",
            render: (value: number, row) => (row.error ? "—" : formatCount(value)),
          },
          {
            title: "今日已用",
            dataIndex: "used",
            width: "18%",
            render: (value: number, row) => {
              if (row.error) return <Text type="danger">{row.error}</Text>;
              const exhausted = row.dailyLimit > 0 && value >= row.dailyLimit;
              return (
                <span>
                  {formatCount(value)}
                  {exhausted ? (
                    <Tag color="error" style={{ marginInlineStart: 8 }}>
                      已用完
                    </Tag>
                  ) : null}
                </span>
              );
            },
          },
          {
            title: "剩余",
            dataIndex: "remain",
            width: "16%",
            render: (value: number, row) => (row.error ? "—" : formatCount(value)),
          },
          {
            title: "调用频率",
            width: "28%",
            render: (_value, row) =>
              row.error || !row.rateSeconds
                ? "—"
                : `${formatCount(row.rateCount)} 次 / ${row.rateSeconds} 秒`,
          },
        ]}
      />
    </section>
  );
}
