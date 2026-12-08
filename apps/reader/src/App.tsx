import { App as AntdApp, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import { Link, Navigate, Route, Routes } from "react-router-dom";
import { useIndex } from "./api.ts";
import { DetailPage } from "./Detail.tsx";
import { LibraryPage } from "./Library.tsx";
import { LoadError, Loading } from "./status.tsx";

export function App() {
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: "#8f3d32",
          colorInfo: "#8f3d32",
          colorText: "#1c1915",
          colorBgLayout: "#f3efe6",
          borderRadius: 10,
          fontFamily: '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif',
        },
      }}
    >
      <AntdApp>
        <div className="shell">
          <header className="site-header">
            <Link className="site-name" to="/">
              诗文集
            </Link>
            <p className="site-note">宋词、宋诗已经检查完毕，其余各集还在核对</p>
          </header>
          <main>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/:collectionId" element={<LibraryPage />} />
              <Route path="/:collectionId/:pieceId" element={<DetailPage />} />
            </Routes>
          </main>
        </div>
      </AntdApp>
    </ConfigProvider>
  );
}

function HomePage() {
  const index = useIndex();
  const first =
    index.data?.collections.find((item) => item.review === "checked") ?? index.data?.collections[0];
  if (index.loading) return <Loading label="正在读取文集" />;
  if (index.error || !first) return <LoadError message={index.error ?? "还没有文集"} />;
  return <Navigate to={`/${first.id}`} replace />;
}
