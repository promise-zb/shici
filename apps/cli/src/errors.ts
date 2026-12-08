export class ArticleFormatError extends Error {
  readonly name = "ArticleFormatError";
}

export class WechatApiError extends Error {
  readonly name = "WechatApiError";

  constructor(
    readonly errcode: number,
    readonly errmsg: string,
    readonly path: string,
    hint?: string,
  ) {
    super(
      hint
        ? `公众号接口 ${path} 返回 ${errcode}：${errmsg}\n${hint}`
        : `公众号接口 ${path} 返回 ${errcode}：${errmsg}`,
    );
  }
}

const HINTS: Record<number, string> = {
  40001: "access_token 无效。请核对 AppSecret。",
  40013: "AppID 不正确。",
  40014: "access_token 无效。请核对 AppSecret。",
  40125: "AppSecret 不正确。",
  40164:
    "当前公网 IP 不在公众号的 IP 白名单里。请到微信公众平台「设置与开发 → 基本配置」把本机公网 IP 加进去。",
  41001: "缺少 access_token。",
  42001: "access_token 已过期。",
  40007: "素材编号无效。封面可能已经不在，或这篇稿没有可用的封面编号。",
  45009: "这个接口今天的调用次数用完了。",
  48001: "这个公众号没有该接口权限。",
  53407: "这篇正在定时发布，微信不允许修改。请先在公众号后台取消定时。",
  88000: "这个公众号还没有留言权限。请先在公众平台后台打开留言。",
};

export function hintFor(errcode: number): string | undefined {
  return HINTS[errcode];
}

export function isExpiredToken(errcode: number): boolean {
  return errcode === 40001 || errcode === 40014 || errcode === 42001;
}
