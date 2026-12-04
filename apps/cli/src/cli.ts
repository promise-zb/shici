#!/usr/bin/env node
import { access } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { addSongciDraft, readMarkdownFile } from "./article/add.js";
import { forgetDraftBoxItem, recordDraftListPage, rememberDraftBoxItem } from "./article/draft-box.js";
import { clearDraftMediaIdInArticles, writeDraftMediaId } from "./article/draft-mark.js";
import { findPairedCover, toWorkspacePath } from "./article/names.js";
import { articleFromSongciMarkdown } from "./article/songci.js";
import { createWechatAccount } from "./account.js";
import { loadConfig, loadEnv } from "./config.js";
import { ArticleFormatError, WechatApiError } from "./errors.js";
import { startServer } from "./server.js";

const HELP = `用法
  pnpm wechat -- tools
  pnpm wechat -- serve
  pnpm wechat -- draft count
  pnpm wechat -- draft list [--offset 0] [--count 20] [--content]
  pnpm wechat -- draft get <media_id> [--content]
  pnpm wechat -- draft delete <media_id>
  pnpm wechat -- draft add <文章.md> [--title 标题] [--author 作者] [--digest 摘要] [--cover media_id] [--cover-file 封面.jpg] [--source-url URL]
  pnpm wechat -- draft update <media_id> <文章.md> [--index 0] [同上封面和标题参数]
  pnpm wechat -- media upload <图片>

封面按这个顺序选用：--cover、--cover-file、成稿同名封面（collections/…/img/）。每篇封面不同，不使用统一封面。
图文标题最多 32 个字，要保留“宋词三百首鉴赏｜”“宋诗三百首鉴赏｜”“元诗一百首鉴赏｜”“元词一百首鉴赏｜”“元曲三百首鉴赏｜”“明诗一百首鉴赏｜”或“明词五十首鉴赏｜”。超长时请缩短冒号后面的副题。
serve 只监听 127.0.0.1，提供接口。页面用 pnpm dev，浏览器打开 http://127.0.0.1:5173。
AppSecret 放在 apps/cli/.env，不要写进前端页面。
`;

async function main(argv: string[]): Promise<void> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      help: { type: "boolean", short: "h" },
      title: { type: "string" },
      author: { type: "string" },
      digest: { type: "string" },
      cover: { type: "string" },
      "cover-file": { type: "string" },
      "source-url": { type: "string" },
      offset: { type: "string" },
      count: { type: "string" },
      index: { type: "string" },
      content: { type: "boolean" },
    },
  });
  if (values.help || positionals.length === 0) {
    console.log(HELP);
    return;
  }

  const group = positionals[0];
  const action = positionals[1];
  if (group === "tools") {
    printTools();
    return;
  }
  if (group === "serve") {
    loadEnv();
    const running = await startServer();
    console.log(`公众号接口已在 ${running.url} 监听。`);
    console.log("开发页面是 http://127.0.0.1:5173 ，pnpm dev 会连同页面一起启动。");
    console.log("接口只对本机开放。按 Ctrl+C 结束。");
    return;
  }

  loadEnv();
  const config = loadConfig();
  const account = createWechatAccount(config);

  if (group === "draft" && action === "count") {
    const result = await account.draft.count();
    console.log(`草稿箱里有 ${result.total_count} 篇。`);
    return;
  }
  if (group === "draft" && action === "list") {
    const offset = integer(values.offset, 0, "offset");
    const list = await account.draft.list(offset, integer(values.count, 20, "count"), !values.content);
    await recordDraftListPage({
      offset,
      totalCount: list.total_count,
      items: (list.item ?? []).map((item) => ({
        media_id: item.media_id,
        update_time: item.update_time,
        title: item.content?.news_item?.[0]?.title ?? "",
      })),
    });
    console.log(`草稿共 ${list.total_count} 篇，本次返回 ${list.item_count} 篇。`);
    for (const item of list.item ?? []) {
      const title = item.content?.news_item?.[0]?.title ?? "（无标题）";
      console.log(`${item.media_id}\t${title}\t${formatTime(item.update_time)}`);
    }
    return;
  }
  if (group === "draft" && action === "get") {
    const mediaId = requiredArg(positionals[2], "media_id");
    const detail = await account.draft.get(mediaId);
    const article = detail.news_item[0];
    console.log(article?.title ?? "（无标题）");
    if (article?.author) console.log(`作者：${article.author}`);
    if (article?.digest) console.log(`摘要：${article.digest}`);
    console.log(`正文 ${article?.content?.length ?? 0} 个字符。`);
    if (values.content && article?.content) console.log(article.content);
    return;
  }
  if (group === "draft" && action === "delete") {
    const mediaId = requiredArg(positionals[2], "media_id");
    await account.draft.delete(mediaId);
    await forgetDraftBoxItem(mediaId);
    await clearDraftMediaIdInArticles(mediaId);
    console.log(`已从草稿箱删除 ${mediaId}`);
    return;
  }
  if (group === "draft" && (action === "add" || action === "update")) {
    const fileArg = action === "add" ? positionals[2] : positionals[3];
    const mediaId = action === "update" ? requiredArg(positionals[2], "media_id") : "";
    const articleFile = await existingFile(requiredArg(fileArg, "文章路径"));
    const markdown = await readMarkdownFile(articleFile);
    const coverMediaId = await resolveCover(
      account,
      values.cover,
      values["cover-file"],
      articleFile,
    );
    const author = values.author ?? config.author;
    const fields = {
      markdown,
      coverMediaId,
      ...(values.title !== undefined ? { title: values.title } : {}),
      ...(author ? { author } : {}),
      ...(values.digest !== undefined ? { digest: values.digest } : {}),
      ...(values["source-url"] ? { contentSourceUrl: values["source-url"] } : {}),
    };
    if (action === "add") {
      const created = await addSongciDraft(account, fields);
      await writeDraftMediaId(articleFile, created.media_id, "set");
      await rememberDraftBoxItem({
        media_id: created.media_id,
        update_time: Math.floor(Date.now() / 1000),
        title: created.title,
        sourcePath: toWorkspacePath(articleFile),
      });
      printNotes(created.notes);
      console.log(`已写入草稿箱\nmedia_id：${created.media_id}\n标题：${created.title}`);
      return;
    }
    const prepared = articleFromSongciMarkdown(markdown, {
      thumbMediaId: coverMediaId,
      ...(values.title !== undefined ? { title: values.title } : {}),
      ...(author ? { author } : {}),
      ...(values.digest !== undefined ? { digest: values.digest } : {}),
      ...(values["source-url"] ? { contentSourceUrl: values["source-url"] } : {}),
    });
    await account.draft.update(mediaId, prepared.article, integer(values.index, 0, "index"));
    await rememberDraftBoxItem({
      media_id: mediaId,
      update_time: Math.floor(Date.now() / 1000),
      title: prepared.article.title,
      sourcePath: toWorkspacePath(articleFile),
    });
    printNotes(prepared.notes);
    console.log(`已更新草稿 ${mediaId}\n标题：${prepared.article.title}`);
    return;
  }
  if (group === "media" && action === "upload") {
    const file = await existingFile(requiredArg(positionals[2], "图片路径"));
    const uploaded = await account.media.uploadCover(file);
    console.log(`media_id：${uploaded.media_id}`);
    console.log(`url：${uploaded.url}`);
    console.log("这是这一张图自己的 media_id。每篇封面不同，不要当成统一封面。");
    return;
  }
  throw new ArticleFormatError("没有这个命令。运行 pnpm wechat -- --help 查看用法。");
}

function printTools(): void {
  console.log("草稿箱  draft count | list | get | add | update | delete");
  console.log("图片    media upload <图片>");
}

function printNotes(notes: string[]): void {
  for (const note of notes) console.log(note);
}

async function resolveCover(
  account: ReturnType<typeof createWechatAccount>,
  cover: string | undefined,
  coverFile: string | undefined,
  articleFile: string,
): Promise<string> {
  if (cover && coverFile)
    throw new ArticleFormatError("封面请只指定 --cover 或 --cover-file 其中一种。");
  if (coverFile) {
    const uploaded = await account.media.uploadCover(await existingFile(coverFile));
    console.log(`封面已上传，media_id：${uploaded.media_id}`);
    return uploaded.media_id;
  }
  if (cover) return cover;
  const paired = await findPairedCover(articleFile);
  if (paired) {
    const uploaded = await account.media.uploadCover(paired);
    console.log(`已使用对应封面：${paired}`);
    console.log(`封面已上传，media_id：${uploaded.media_id}`);
    return uploaded.media_id;
  }
  throw new ArticleFormatError(
    "缺少封面。请把这一篇的封面放到 img 目录，文件名与成稿相同。也可以用 --cover 或 --cover-file 指定这一篇。",
  );
}

async function existingFile(input: string): Promise<string> {
  const file = resolve(process.cwd(), input);
  try {
    await access(file);
  } catch {
    throw new ArticleFormatError(`找不到文件：${file}`);
  }
  return file;
}

function requiredArg(value: string | undefined, label: string): string {
  if (!value) throw new ArticleFormatError(`缺少${label}。`);
  return value;
}

function integer(raw: string | undefined, fallback: number, label: string): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new ArticleFormatError(`${label} 应为整数。`);
  return value;
}

function formatTime(seconds: number): string {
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

main(process.argv.slice(2)).catch((error: unknown) => {
  if (error instanceof ArticleFormatError || error instanceof WechatApiError) {
    console.error(error.message);
  } else if (error instanceof Error) {
    console.error(error.stack ?? error.message);
  } else {
    console.error(String(error));
  }
  process.exitCode = 1;
});
