import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { articleFromSongciMarkdown } from "./songci.js";
import {
  readDraftMediaId,
  stripDraftMark,
  withDraftMediaId,
  writeDraftMediaId,
} from "./draft-mark.js";

const article = `# 宋词三百首鉴赏｜《踏莎行·候馆梅残》：平芜尽处是春山
欧阳修写早春上路。

《踏莎行·候馆梅残》
[宋] 欧阳修
候馆梅残，溪桥柳细。

【注释】
候馆（hòu）：旅舍。

【译文】
旅舍的梅花残了。

【赏析】
上片是上路。

下片是春山外。
离愁比路长。
`;

describe("草稿编号", () => {
  it("写在文末，读得回来，从正文里拿掉", () => {
    const marked = withDraftMediaId(article, "draftMedia01");
    assert.equal(readDraftMediaId(marked), "draftMedia01");
    assert.equal(stripDraftMark(marked).trimEnd(), article.trimEnd());
    assert.equal(readDraftMediaId(stripDraftMark(marked)), undefined);
  });

  it("换成新的编号时只留一条", () => {
    const marked = withDraftMediaId(withDraftMediaId(article, "draftMedia01"), "draftMedia02");
    assert.equal(readDraftMediaId(marked), "draftMedia02");
    assert.equal(marked.match(/wechat-draft/gu)?.length, 1);
  });

  it("转成公众号正文时不带编号", () => {
    const prepared = articleFromSongciMarkdown(withDraftMediaId(article, "draftMedia01"), {
      thumbMediaId: "COVER",
    });
    assert.equal(prepared.article.title, "宋词三百首鉴赏｜《踏莎行·候馆梅残》：平芜尽处是春山");
    assert.doesNotMatch(prepared.article.content, /wechat-draft|draftMedia01/);
    assert.doesNotMatch(prepared.article.digest ?? "", /wechat-draft|draftMedia01/);
  });

  it("已有编号时 fill 不覆盖，也不改文件时间", async () => {
    const dir = await mkdtemp(join(tmpdir(), "draft-mark-"));
    const file = join(dir, "article.md");
    try {
      await writeFile(file, withDraftMediaId(article, "draftMedia01"));
      const before = await stat(file);
      await writeDraftMediaId(file, "draftMedia02", "fill");
      const after = await stat(file);
      assert.equal(readDraftMediaId(await readFile(file, "utf8")), "draftMedia01");
      assert.equal(after.mtimeMs, before.mtimeMs);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
