import { App as AntdApp, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Workbench } from "./Workbench";
import "./styles.css";

const root = document.querySelector("#root");
if (!root) throw new Error("缺少 #root");

createRoot(root).render(
  <StrictMode>
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: {
          colorPrimary: "#8f3d32",
          colorInfo: "#8f3d32",
          colorText: "#1c1915",
          colorBgLayout: "#f3efe6",
          borderRadius: 8,
          fontFamily: '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif',
        },
      }}
    >
      <AntdApp>
        <Workbench />
      </AntdApp>
    </ConfigProvider>
  </StrictMode>,
);
