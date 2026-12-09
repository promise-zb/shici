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
    assert.equal(prepared.article.need_open_comment, 1);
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
    const dir = join(workspaceRoot(), "collections/checked/songci300/article");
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

  it("元词标题保留前缀，词句靠左", () => {
    const prepared = articleFromSongciMarkdown(
      `# 元词一百首鉴赏｜《摸鱼儿·雁丘词》：问世间情是何物\n元好问葬雁于汾水。\n\n《摸鱼儿·雁丘词》\n[金] 元好问\n问世间、情是何物，直教生死相许？天南地北双飞客。\n横汾路，寂寞当年箫鼓。\n【注释】\n直教（jiào）：竟使。\n`,
      { thumbMediaId: "COVER" },
    );
    assert.equal(prepared.article.title, "元词一百首鉴赏｜《摸鱼儿·雁丘词》：问世间情是何物");
    assert.ok(charLength(prepared.article.title) <= 32);
    assert.match(prepared.article.content, /align="left"[^>]*>问世间、情是何物，直教生死相许？/);
    assert.match(
      prepared.article.content,
      /<section style="text-align:center;"><p align="center"[^>]*>《摸鱼儿·雁丘词》<\/p><p align="center"[^>]*>\[金\] 元好问<\/p><\/section>/,
    );
    assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>问世间/);
    assert.doesNotMatch(prepared.article.content, /元词原文/);
  });

  it("元词小序单独居中，不按句号拆开", () => {
    const prepared = articleFromSongciMarkdown(
      `# 元词一百首鉴赏｜《临江仙·去岁家山重九日》：舒州城下月\n吴澄泊船。\n\n《临江仙》\n[元] 吴澄\n「九日，舟泊安庆。得殊字」\n去岁家山重九日。如今景物几曾殊。\n胜友二三成草草。江涵万象碧霄虚。\n【注释】\n殊（shū）：不同。\n`,
      { thumbMediaId: "COVER" },
    );
    assert.match(prepared.article.content, /align="center"[^>]*>「九日，舟泊安庆。得殊字」/);
    assert.doesNotMatch(prepared.article.content, /align="left"[^>]*>「九日/);
    assert.match(prepared.article.content, /align="left"[^>]*>去岁家山重九日。/);
  });

  it("元诗标题按诗行居中", () => {
    const prepared = articleFromSongciMarkdown(
      `# 元诗一百首鉴赏｜《论诗三十首·其一》：先把清浊分开\n元好问要分清浊。\n\n《论诗三十首·其一》\n[金] 元好问\n汉谣魏什久纷纭，\n正体无人与细论。\n【注释】\n什（shí）：诗篇。\n`,
      { thumbMediaId: "COVER" },
    );
    assert.equal(prepared.article.title, "元诗一百首鉴赏｜《论诗三十首·其一》：先把清浊分开");
    assert.match(prepared.article.content, /align="center"[^>]*>汉谣魏什久纷纭，/);
    assert.match(prepared.article.content, /align="center"[^>]*>正体无人与细论。/);
    assert.match(prepared.article.content, /align="center"[^>]*>\[金\] 元好问/);
    assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>【注释】/);
    assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>元好问要分清浊。/);
  });

  it("元诗成稿按诗行居中，注释仍靠左", async () => {
    const dir = join(workspaceRoot(), "collections/checked/yuanshi100/article");
    const files = (await readdir(dir)).filter((name) => name.endsWith(".md"));
    assert.ok(files.length >= 1);
    for (const name of files) {
      const markdown = await readFile(join(dir, name), "utf8");
      const prepared = articleFromSongciMarkdown(markdown, { thumbMediaId: "COVER" });
      assert.ok(charLength(prepared.article.title) <= 32, name);
      assert.match(prepared.article.title, /^元诗一百首鉴赏｜/, name);
      assert.doesNotMatch(prepared.article.content, /元诗原文/);
      assert.match(prepared.article.content, /align="center"[^>]*>\[(?:金|元)\] /);
      assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>【注释】/);
      assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>【译文】/);
      assert.doesNotMatch(prepared.article.content, /align="center"[^>]*>【赏析】/);
    }
  });

  it("宋诗成稿按诗行居中，注释仍靠左", async () => {
    const dir = join(workspaceRoot(), "collections/checked/songsi300/article");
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
