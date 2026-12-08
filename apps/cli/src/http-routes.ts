export interface HttpRoute {
  id: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  path: string;
  summary: string;
}

export const httpRoutes: readonly HttpRoute[] = [
  { id: "page", method: "GET", path: "/", summary: "本机操作页" },
  { id: "health", method: "GET", path: "/api/health", summary: "服务是否在运行" },
  { id: "tools", method: "GET", path: "/api/tools", summary: "已接通的本机接口" },
  {
    id: "local.status",
    method: "GET",
    path: "/api/local/status",
    summary: "是否已配置公众号，不返回密钥",
  },
  { id: "local.articles", method: "GET", path: "/api/local/articles", summary: "宋词篇目和成稿" },
  {
    id: "local.draftIds",
    method: "GET",
    path: "/api/local/draft-ids",
    summary: "本机记下的草稿箱快照，不请求公众号",
  },
  {
    id: "local.preview",
    method: "GET",
    path: "/api/local/preview",
    summary: "按公众号样式预览成稿",
  },
  {
    id: "local.cover",
    method: "GET",
    path: "/api/local/cover",
    summary: "读取成稿对应的封面图片",
  },
  { id: "quota.list", method: "GET", path: "/api/quotas", summary: "各接口今日调用额度" },
  { id: "draft.count", method: "GET", path: "/api/drafts/count", summary: "草稿总数" },
  { id: "draft.brush", method: "GET", path: "/api/drafts/brush", summary: "刷草稿的参数、范围和定时稿" },
  { id: "draft.list", method: "GET", path: "/api/drafts", summary: "草稿列表" },
  {
    id: "draft.patch",
    method: "POST",
    path: "/api/drafts/:mediaId/patch",
    summary: "按勾选的字段更新一篇草稿",
  },
  { id: "draft.get", method: "GET", path: "/api/drafts/:mediaId", summary: "草稿详情" },
  { id: "draft.add", method: "POST", path: "/api/drafts", summary: "从宋词稿新增草稿" },
  { id: "draft.update", method: "PUT", path: "/api/drafts/:mediaId", summary: "用宋词稿更新草稿" },
  { id: "draft.delete", method: "DELETE", path: "/api/drafts/:mediaId", summary: "删除草稿" },
  {
    id: "media.cover",
    method: "POST",
    path: "/api/media/covers",
    summary: "上传封面，得到永久素材 media_id",
  },
  {
    id: "media.content",
    method: "POST",
    path: "/api/media/content-images",
    summary: "上传正文图片，得到可放入正文的 url",
  },
];

export function matchRoute(
  method: string,
  pathname: string,
): { route: HttpRoute; params: Record<string, string> } | undefined {
  const path = pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  for (const route of httpRoutes) {
    if (route.method !== method) continue;
    const params = matchPath(route.path, path);
    if (params) return { route, params };
  }
  return undefined;
}

function matchPath(pattern: string, pathname: string): Record<string, string> | undefined {
  const expected = pattern.split("/");
  const actual = pathname.split("/");
  if (expected.length !== actual.length) return undefined;
  const params: Record<string, string> = {};
  for (let index = 0; index < expected.length; index += 1) {
    const part = expected[index];
    const value = actual[index];
    if (part === undefined || value === undefined) return undefined;
    if (part.startsWith(":")) params[part.slice(1)] = decodeURIComponent(value);
    else if (part !== value) return undefined;
  }
  return params;
}
