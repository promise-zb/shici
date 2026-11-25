export class ApiError extends Error {
  readonly name = "ApiError";
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError("没有连上本机接口。请确认公众号服务已在 127.0.0.1:8787 启动。");
  }
  const data = (await response.json().catch(() => ({ ok: false, error: "响应不是 JSON" }))) as {
    ok?: boolean;
    error?: string;
  };
  if (!response.ok || data.ok === false) {
    throw new ApiError(data.error || `请求失败（${response.status}）`);
  }
  return data as T;
}
