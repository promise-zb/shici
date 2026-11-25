import { createWechatRequest } from "./client.js";
import type { WechatConfig } from "./config.js";
import { createDraft } from "./draft.js";
import { createMedia } from "./media.js";
import { readApiQuotas } from "./quota.js";

export interface WechatDeps {
  fetch?: typeof fetch;
}

export function createWechatAccount(config: WechatConfig, deps: WechatDeps = {}) {
  const request = createWechatRequest(config, deps.fetch ?? globalThis.fetch);
  return {
    draft: createDraft(request),
    media: createMedia(request),
    quotas: () => readApiQuotas(request),
  };
}

export type WechatAccount = ReturnType<typeof createWechatAccount>;
