# 微信公众号工具

本机使用。这是一个 pnpm monorepo：命令行在 `apps/cli`，页面在 `apps/web`，文稿在 `collections`。AppSecret 只放在 `apps/cli/.env`，不要写进页面里。

草稿箱和封面上传已经接通。

## 准备

1. 微信公众平台 → 设置与开发 → 基本配置，拿到 AppID 和 AppSecret。
2. 把当前机器的公网 IP 加进 IP 白名单。
3. 在这个目录执行：

```bash
cp apps/cli/.env.example apps/cli/.env
pnpm install
```

填写 `apps/cli/.env` 里的 `WECHAT_APP_ID` 和 `WECHAT_APP_SECRET`。

每篇图文的封面都不一样，不设统一封面。把这一篇的图片放在同套文稿的 `img/` 里，文件名与成稿相同，例如 `collections/checked/songci300/img/001-宴山亭·裁剪冰绡-赵佶.jpg`。写入草稿时会上传这张图。

## 命令

在项目根目录执行：

```bash
pnpm dev          # 同时启动接口和页面
pnpm cli          # 只启动接口，http://127.0.0.1:8787
pnpm web          # 只启动页面，http://127.0.0.1:5173
pnpm wechat -- tools
pnpm wechat -- draft count
pnpm wechat -- draft list
pnpm wechat -- draft add collections/checked/songci300/article/001-宴山亭·裁剪冰绡-赵佶.md
pnpm wechat -- draft get <media_id>
pnpm wechat -- draft delete <media_id>
```

标题最多 32 个字。宋词稿的长标题会自动去掉前面的「宋词三百首鉴赏｜」。作者最多 16 个字，摘要最多 120 个字。

`draft delete` 会立刻删除，不能恢复。

## 本机页面

```bash
pnpm install
pnpm dev
```

浏览器打开 `http://127.0.0.1:5173`。可以查看篇目、按公众号正文样式预览成稿，并把成稿写入草稿箱、更新或删除草稿。页面只访问这个本机服务，由服务去调用公众号。AppSecret 不会出现在页面里。

执行 `pnpm build:web` 之后，8787 也会直接提供构建好的页面。

默认只监听本机。已接通的路径都在 `GET /api/tools`。

新增草稿：

```bash
curl -X POST http://127.0.0.1:8787/api/drafts \
  -H 'content-type: application/json' \
  -d '{"markdownPath":"collections/checked/songci300/article/001-宴山亭·裁剪冰绡-赵佶.md"}'
```

网页接口只能读这个目录里的文件。没有的路径返回 HTTP 404。

## 格式和校验

```bash
pnpm lint
pnpm format
pnpm format:check
```

校验用 oxlint，格式化用 oxfmt。`collections` 里的文稿不参与格式化。

## 文稿

文稿按检查状态分开放。已经检查完毕的在 `collections/checked/`，目前是宋词三百首、宋诗三百首、元词一百首、元诗一百首和元曲三百首。还没检查完的在 `collections/unchecked/`。每一套仍是一个目录，里面放 `article-table.md`、`article/` 和 `img/`。成稿和封面都带三位编号，编号与篇目表一致，例如 `001-宴山亭·裁剪冰绡-赵佶.md` 和 `001-宴山亭·裁剪冰绡-赵佶.jpg`。阅读站和工作台都会按「已检查」「未检查」两组列出来。
