import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import {
  absoluteUrl,
  clipText,
  collectionDescription,
  escapeHtml,
  pieceDescription,
  renderDocument,
  renderRobots,
  renderSitemap,
} from "./seo.ts";

const template = `<!doctype html>
<html lang="zh-CN">
  <head>
    <title>诗文集</title>
    <meta name="description" content="旧说明" />
    <meta name="robots" content="index,follow" />
    <link rel="canonical" href="/" />
    <meta property="og:title" content="诗文集" />
    <meta property="og:description" content="旧说明" />
    <meta property="og:url" content="/" />
    <meta property="og:type" content="website" />
    <meta property="og:image" content="/favicon.svg" />
    <meta name="twitter:card" content="summary" />
    <meta name="twitter:title" content="诗文集" />
    <meta name="twitter:description" content="旧说明" />
    <meta name="twitter:image" content="/favicon.svg" />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;

describe("站点元信息", () => {
  it("截断说明并保留整字", () => {
    assert.equal(clipText("短句。", 10), "短句。");
    assert.equal(clipText("一二三四五", 4), "一二三…");
  });

  it("篇目说明先用导语，没有导语就用正文", () => {
    assert.equal(
      pieceDescription({ title: "马上作", author: "戚继光", intro: "戚继光镇守蓟州。", body: "南北驱驰" }),
      "戚继光镇守蓟州。",
    );
    assert.match(
      pieceDescription({
        title: "马上作",
        author: "戚继光",
        intro: "",
        body: "《马上作》\n[明] 戚继光\n南北驱驰报主情，\n",
      }),
      /南北驱驰报主情/,
    );
  });

  it("文集说明带上篇目表里的简介", () => {
    assert.match(collectionDescription("宋词三百首", "共282首", 282), /^宋词三百首。共282首/);
  });

  it("转义标题里的符号", () => {
    assert.equal(escapeHtml(`甲 & 乙 <丙> "丁"`), "甲 &amp; 乙 &lt;丙&gt; &quot;丁&quot;");
  });

  it("有站点地址时写出绝对链接", () => {
    const xml = renderSitemap("https://shi.example", [{ path: "/songci300/001" }]);
    assert.match(xml, /<loc>https:\/\/shi\.example\/songci300\/001<\/loc>/u);
    assert.match(renderRobots("https://shi.example"), /Sitemap: https:\/\/shi\.example\/sitemap\.xml/u);
    assert.equal(absoluteUrl("", "/songci300"), "/songci300");
  });

  it("把模板改成这一页的标题、规范和正文", () => {
    const html = renderDocument(template, "https://shi.example", {
      title: `宴山亭 · 诗文集`,
      description: `裁剪冰绡 & 细叠`,
      path: "/songci300/001",
      type: "article",
      image: "/media/songci300/cover.jpg",
      jsonLd: { headline: "宴山亭</script>" },
      body: "<p>裁剪冰绡</p>",
    });
    assert.match(html, /<title>宴山亭 · 诗文集<\/title>/u);
    assert.match(html, /name="description" content="裁剪冰绡 &amp; 细叠"/u);
    assert.match(html, /rel="canonical" href="https:\/\/shi\.example\/songci300\/001"/u);
    assert.match(html, /property="og:image" content="https:\/\/shi\.example\/media\/songci300\/cover\.jpg"/u);
    assert.match(html, /\\u003c\/script>/u);
    assert.match(html, /<noscript id="seo-snapshot"><p>裁剪冰绡<\/p><\/noscript>/u);
    assert.match(html, /<div id="root"><\/div>/u);
  });

  it("能改写站点模板里换行书写的说明", async () => {
    const source = await readFile(new URL("../index.html", import.meta.url), "utf8");
    const html = renderDocument(source, "", {
      title: "宋词三百首 · 诗文集",
      description: "朱孝臧编，共282首",
      path: "/songci300",
    });
    assert.match(html, /<title>宋词三百首 · 诗文集<\/title>/u);
    assert.match(html, /name="description" content="朱孝臧编，共282首"/u);
    assert.match(html, /property="og:description" content="朱孝臧编，共282首"/u);
    assert.match(html, /rel="canonical" href="\/songci300"/u);
  });
});
