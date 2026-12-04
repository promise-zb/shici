import { Alert, Spin } from "antd";

export function Loading({ label }: { label: string }) {
  return (
    <div className="centered">
      <p className="loading-label">
        <Spin size="small" />
        <span>{label}</span>
      </p>
    </div>
  );
}

export function LoadError({ message }: { message: string }) {
  return (
    <div className="centered">
      <Alert type="error" showIcon title={message} />
    </div>
  );
}
