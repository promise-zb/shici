import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { assignDraftLinks } from "./draft-links.js";

const article = {
  path: "collections/checked/songci300/article/003-苏幕遮·碧云天，黄叶地-范仲淹.md",
  publishTitle: "宋词三百首鉴赏｜《苏幕遮·碧云天，黄叶地》",
};

describe("草稿按文件名对应", () => {
  it("第一次用标题对上文件，之后改标题仍写回原来的草稿", () => {
    const first = assignDraftLinks([], [{ mediaId: "draft-1", title: article.publishTitle }], [article]);
    assert.deepEqual(first.links, [{ path: article.path, mediaIds: ["draft-1"] }]);

    const renamed = assignDraftLinks(
      first.links,
      [{ mediaId: "draft-1", title: "宋词三百首鉴赏｜《苏幕遮·改过的标题》" }],
      [{ ...article, publishTitle: "宋词三百首鉴赏｜《苏幕遮·改过的标题》" }],
    );
    assert.equal(renamed.sourcePath.get("draft-1"), article.path);
    assert.deepEqual(renamed.links, first.links);
  });

  it("文稿里已有草稿编号时，标题改了也对得上", () => {
    const assigned = assignDraftLinks(
      [],
      [{ mediaId: "draft-1", title: "完全不同的标题" }],
      [{ ...article, draftMediaId: "draft-1", publishTitle: "宋词三百首鉴赏｜《苏幕遮·新副题》" }],
    );
    assert.equal(assigned.sourcePath.get("draft-1"), article.path);
    assert.deepEqual(assigned.links, [{ path: article.path, mediaIds: ["draft-1"] }]);
  });

  it("副题改了，仍按《词牌·起句》对上唯一的一篇", () => {
    const assigned = assignDraftLinks(
      [],
      [{ mediaId: "draft-1", title: "《苏幕遮·碧云天，黄叶地》：旧副题很长" }],
      [{ ...article, publishTitle: "宋词三百首鉴赏｜《苏幕遮·碧云天，黄叶地》：新副题" }],
    );
    assert.equal(assigned.sourcePath.get("draft-1"), article.path);
  });

  it("两篇标题相同就不自动对上", () => {
    const other = {
      path: "collections/checked/songci300/article/004-另一篇.md",
      publishTitle: article.publishTitle,
    };
    const assigned = assignDraftLinks([], [{ mediaId: "draft-1", title: article.publishTitle }], [
      article,
      other,
    ]);
    assert.equal(assigned.links.length, 0);
  });

  it("文件不在了就放下这条对应", () => {
    const assigned = assignDraftLinks(
      [{ path: article.path, mediaIds: ["draft-1"] }],
      [{ mediaId: "draft-1", title: "别的标题" }],
      [],
    );
    assert.equal(assigned.links.length, 0);
    assert.equal(assigned.sourcePath.has("draft-1"), false);
  });
});
