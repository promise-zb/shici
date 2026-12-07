import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { dynastyOf, kindOf, parseArticle, parseTableHeader } from "./parse.ts";

const fixture = `# 明诗一百首鉴赏｜《马上作》：多是横戈马上行
戚继光先在东南抗倭，后又镇守蓟州。

《马上作》
[明] 戚继光
南北驱驰报主情，
江花边月笑平生。

【注释】
横戈：把戈横在马上。

【赏析】
后两句用整数说话。
<!-- wechat-draft:secret -->
`;

describe("文集解析", () => {
  it("拆出标题、作者导语和正文，并丢掉草稿标记", () => {
    const parsed = parseArticle(fixture);
    assert.equal(parsed.heading, "明诗一百首鉴赏｜《马上作》：多是横戈马上行");
    assert.equal(parsed.intro, "戚继光先在东南抗倭，后又镇守蓟州。");
    assert.match(parsed.body, /^《马上作》/u);
    assert.equal(parsed.body.includes("wechat-draft"), false);
    assert.equal(parsed.body.includes("横戈"), true);
    assert.equal(dynastyOf(parsed.body), "明");
  });

  it("导语里提到篇名时仍算导语", () => {
    const parsed = parseArticle(
      "# 明诗一百首鉴赏｜《咏梅》\n《咏梅》九首里，这一首最常被单独记住。\n\n《咏梅》\n[明] 高启\n琼姿只合在瑶台，\n",
    );
    assert.equal(parsed.intro, "《咏梅》九首里，这一首最常被单独记住。");
    assert.match(parsed.body, /^《咏梅》/u);
  });

  it("原文开头时不再单列导语", () => {
    const parsed = parseArticle("《马上作》\n[明] 戚继光\n南北驱驰报主情，\n");
    assert.equal(parsed.intro, "");
    assert.match(parsed.body, /^《马上作》/u);
  });

  it("篇目表只取标题后的说明", () => {
    const header = parseTableHeader(
      "# 宋词三百首\n朱孝臧编\n\n> 格式：编号｜作者｜词牌\n\n1｜赵佶｜宴山亭\n",
    );
    assert.equal(header.title, "宋词三百首");
    assert.equal(header.blurb, "朱孝臧编");
  });

  it("按书名区分诗、词、曲", () => {
    assert.equal(kindOf("宋诗三百首", "songsi300"), "shi");
    assert.equal(kindOf("宋词三百首", "songci300"), "ci");
    assert.equal(kindOf("元曲三百首", "yuanqu300"), "qu");
    assert.equal(kindOf("诗经", "shijing"), "shi");
    assert.equal(kindOf("楚辞", "chuci"), "shi");
  });
});
