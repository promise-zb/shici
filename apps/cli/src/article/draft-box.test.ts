import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  applyDraftListPage,
  isScheduledDraftTitle,
  publishableDraftBoxItems,
  readDraftBox,
  recordDraftListPage,
  rememberDraftBoxItem,
  removeDraftBoxItem,
  upsertDraftBoxItem,
  type DraftBoxSnapshot,
} from "./draft-box.js";

const pathA = "collections/checked/songci300/article/003-苏幕遮·碧云天，黄叶地-范仲淹.md";
const empty: DraftBoxSnapshot = { total_count: 0, items: [] };

describe("草稿箱本地快照", () => {
  it("翻完才替换整份，没翻完只补上这一页", () => {
    const first = applyDraftListPage(empty, null, {
      offset: 0,
      totalCount: 3,
      items: [
        { media_id: "media-id-a", update_time: 10, title: "甲", sourcePath: pathA },
        { media_id: "media-id-b", update_time: 11, title: "乙" },
      ],
    });
    assert.equal(first.changed, true);
    assert.deepEqual(
      first.snapshot.items.map((item) => item.media_id),
      ["media-id-a", "media-id-b"],
    );

    const kept = applyDraftListPage(
      { total_count: 3, items: [...first.snapshot.items, { media_id: "media-id-c", update_time: 9, title: "丙" }] },
      first.walk,
      { offset: 2, totalCount: 3, items: [{ media_id: "media-id-b", update_time: 12, title: "乙二" }] },
    );
    assert.equal(kept.changed, true);
    assert.equal(kept.walk, null);
    assert.deepEqual(
      kept.snapshot.items.map((item) => item.media_id),
      ["media-id-a", "media-id-b"],
    );
    assert.equal(kept.snapshot.items.find((item) => item.media_id === "media-id-a")?.sourcePath, pathA);
    assert.equal(kept.snapshot.items.find((item) => item.media_id === "media-id-b")?.title, "乙二");
  });

  it("内容和上次一样就不算更改", () => {
    const stored: DraftBoxSnapshot = {
      total_count: 1,
      items: [{ media_id: "media-id-a", update_time: 10, title: "甲", sourcePath: pathA }],
    };
    const again = applyDraftListPage(stored, null, {
      offset: 0,
      totalCount: 1,
      items: [{ media_id: "media-id-a", update_time: 10, title: "甲" }],
    });
    assert.equal(again.changed, false);
    assert.equal(again.snapshot.items[0]?.sourcePath, pathA);
  });

  it("标题变了才要更新", () => {
    const stored: DraftBoxSnapshot = {
      total_count: 1,
      items: [{ media_id: "media-id-a", update_time: 10, title: "甲" }],
    };
    const renamed = applyDraftListPage(stored, null, {
      offset: 0,
      totalCount: 1,
      items: [{ media_id: "media-id-a", update_time: 10, title: "甲改" }],
    });
    assert.equal(renamed.changed, true);
    assert.equal(renamed.snapshot.items[0]?.title, "甲改");
  });

  it("排期唐诗留在快照里，不进入可删除编号", () => {
    const title = "唐诗三百首鉴赏｜《杂诗三首·其二》：客中逢故里，一问寄寒梅";
    const snapshot = upsertDraftBoxItem(empty, {
      media_id: "media-id-tang",
      update_time: 1,
      title,
    });
    const withCi = upsertDraftBoxItem(snapshot, { media_id: "media-id-a", update_time: 2, title: "甲" });
    assert.equal(isScheduledDraftTitle(title), true);
    assert.deepEqual(
      publishableDraftBoxItems(withCi).map((item) => item.media_id),
      ["media-id-a"],
    );
    assert.equal(withCi.items.length, 2);
  });

  it("删掉一篇就从快照里拿走", () => {
    const snapshot: DraftBoxSnapshot = {
      total_count: 2,
      items: [
        { media_id: "media-id-a", update_time: 1, title: "甲" },
        { media_id: "media-id-b", update_time: 2, title: "乙" },
      ],
    };
    const next = removeDraftBoxItem(snapshot, "media-id-a");
    assert.equal(next.total_count, 1);
    assert.deepEqual(next.items.map((item) => item.media_id), ["media-id-b"]);
    assert.equal(removeDraftBoxItem(next, "missing1"), next);
  });

  it("相同的一页不再改写文件", async () => {
    const dir = await mkdtemp(join(tmpdir(), "draft-box-"));
    const file = join(dir, "draft-box.json");
    const page = {
      offset: 0,
      totalCount: 1,
      items: [{ media_id: "media-id-a", update_time: 10, title: "甲", sourcePath: pathA }],
    };
    try {
      assert.equal(await recordDraftListPage(page, file), true);
      const written = await readFile(file, "utf8");
      await writeFile(file, written.replace("{", "{\n  \"note\": \"keep\","));
      assert.equal(await recordDraftListPage(page, file), false);
      assert.match(await readFile(file, "utf8"), /keep/);
      const absent = join(dir, "missing.json");
      await rememberDraftBoxItem({ media_id: "short", title: "不算" }, absent);
      await assert.rejects(readFile(absent, "utf8"));
      const stored = await readDraftBox(file);
      assert.equal(stored.synced, true);
      assert.equal(stored.snapshot.items[0]?.title, "甲");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
