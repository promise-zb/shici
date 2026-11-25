import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { charLength } from "../limits.js";
import { workspaceRoot } from "../root.js";
import { articleFromSongciMarkdown, publishTitleFromMarkdown } from "./songci.js";

const fixture = `# 宋词三百首鉴赏｜《宴山亭·北行见杏花》：一花承故国
杏花像剪裁好的洁白薄绢。

《宴山亭·北行见杏花》
[宋] 赵佶
裁剪冰绡，轻叠数重，淡著燕脂匀注。新样靓妆。

【注释】
冰绡（xiāo）：洁白。

【译文】
译文一句。

【赏析】
上片写花。
`;

describe("宋词稿转草稿", () => {
  it("保留书名前缀，并转义正文", () => {
    const prepared = articleFromSongciMarkdown(fixture, { thumbMediaId: "COVER" });
    assert.equal(prepared.article.title, "宋词三百首鉴赏｜《宴山亭·北行见杏花》：一花承故国");
    assert.equal(publishTitleFromMarkdown(fixture), prepared.article.title);
    assert.ok(charLength(prepared.article.title) <= 32);
    assert.equal(prepared.notes.length, 0);
    assert.equal(prepared.article.digest, "杏花像剪裁好的洁白薄绢。");
    assert.match(prepared.article.content, /font-size:17px;/);
    assert.match(
      prepared.article.content,
      /align="left"[^>]*>裁剪冰绡，轻叠数重，淡著燕脂匀注。<\/p><p align="left"[^>]*>新样靓妆。/,
    );
    assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>裁剪冰绡/);
    assert.match(
      prepared.article.content,
      /<section style="text-align:center;"><p align="center"[^>]*>《宴山亭·北行见杏花》<\/p><p align="center"[^>]*>\[宋\] 赵佶<\/p><\/section>/,
    );
    assert.doesNotMatch(prepared.article.content, /宋词三百首鉴赏/);
    assert.doesNotMatch(prepared.article.content, /宋词原文/);
    assert.match(prepared.article.content, /【注释】/);
  });

  it("超过 32 个字时不去掉书名前缀", () => {
    assert.throws(
      () =>
        articleFromSongciMarkdown(
          `# 宋词三百首鉴赏｜《宴山亭·北行见杏花》：一花承故国，血泪难尽写春愁\n杏花。\n`,
          { thumbMediaId: "COVER" },
        ),
      /副题/,
    );
  });

  it("宋诗标题同样保留前缀", () => {
    const prepared = articleFromSongciMarkdown(
      `# 宋诗三百首鉴赏｜《山园小梅》：疏影横斜水清浅\n林逋咏梅。\n\n《山园小梅》\n[宋] 林逋\n众芳摇落独暄妍。\n疏影横斜，水清浅。\n【注释】\n暄妍：明丽。\n`,
      { thumbMediaId: "COVER" },
    );
    assert.equal(prepared.article.title, "宋诗三百首鉴赏｜《山园小梅》：疏影横斜水清浅");
    assert.doesNotMatch(prepared.article.content, /宋诗原文/);
    assert.match(prepared.article.content, /align="center"[^>]*>众芳摇落独暄妍。/);
    assert.match(prepared.article.content, /align="center"[^>]*>疏影横斜，水清浅。/);
    assert.doesNotMatch(prepared.article.content, /疏影横斜，<br>/);
    assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>林逋咏梅。/);
    assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>【注释】/);
    assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>暄妍：明丽。/);
  });

  it("显式标题超过 32 个字时拒绝", () => {
    assert.throws(
      () => articleFromSongciMarkdown(fixture, { thumbMediaId: "COVER", title: "题".repeat(33) }),
      /32/,
    );
  });

  it("现有三篇都能转成合法草稿字段", async () => {
    const dir = join(workspaceRoot(), "collections/songci300/article");
    const files = (await readdir(dir)).filter((name) => name.endsWith(".md"));
    assert.ok(files.length >= 3);
    for (const name of files) {
      const markdown = await readFile(join(dir, name), "utf8");
      const prepared = articleFromSongciMarkdown(markdown, { thumbMediaId: "COVER" });
      assert.ok(charLength(prepared.article.title) <= 32, name);
      assert.match(prepared.article.title, /^宋词三百首鉴赏｜/, name);
      assert.doesNotMatch(prepared.article.digest ?? "", /宋词三百首鉴赏/);
      assert.doesNotMatch(prepared.article.content, /<p[^>]*>#/);
      assert.doesNotMatch(prepared.article.content, /宋词原文/);
      assert.match(prepared.article.content, /【注释】/);
      assert.match(prepared.article.content, /【译文】/);
      assert.match(prepared.article.content, /【赏析】/);
      assert.ok(prepared.article.digest, name);
    }
  });

  it("宋诗成稿按诗行居中，注释仍靠左", async () => {
    const dir = join(workspaceRoot(), "collections/songsi300/article");
    const files = (await readdir(dir)).filter((name) => name.endsWith(".md"));
    assert.ok(files.length >= 1);
    for (const name of files) {
      const markdown = await readFile(join(dir, name), "utf8");
      const prepared = articleFromSongciMarkdown(markdown, { thumbMediaId: "COVER" });
      assert.ok(charLength(prepared.article.title) <= 32, name);
      assert.match(prepared.article.title, /^宋诗三百首鉴赏｜/, name);
      assert.doesNotMatch(prepared.article.content, /宋诗原文/);
      assert.match(prepared.article.content, /align="center"[^>]*>\[宋\] /);
      assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>【注释】/);
      assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>【译文】/);
      assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>【赏析】/);
    }
  });
});
