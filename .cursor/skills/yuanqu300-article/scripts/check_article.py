#!/usr/bin/env python3
"""检查元曲鉴赏文是否具备样本要求的栏目、文件名和注音。"""

from __future__ import annotations

import re
import sys
from pathlib import Path

REQUIRED = ("【注释】", "【译文】", "【赏析】")
TONE = set("āáǎàēéěèīíǐìōóǒòūúǔùüǖǘǚǜńňǹ")
ROW = re.compile(r"^(\d+)｜([^｜]+)｜(.+)$")
POEM_TITLE = re.compile(r"^《[^》]+》$")
POEM_AUTHOR = re.compile(r"^\[[^\]]+\]\s+\S")
FORBIDDEN = ("上片", "下片", "元曲原文")
# 「不读书」是曲文，不是注音说明。只拦「不读」后面不是「书」的写法。
BAD_PRONUNCIATION = re.compile(r"不读(?!书)")


def expected_names(article_dir: Path) -> set[str]:
    table = article_dir.parent / "article-table.md"
    if not table.is_file():
        return set()
    names: set[str] = set()
    for line in table.read_text(encoding="utf-8").splitlines():
        matched = ROW.match(line.strip())
        if not matched:
            continue
        index, author, title = matched.groups()
        names.add(f"{int(index):03d}-{title}-{author}.md")
    return names


def check(path: Path, names: set[str]) -> list[str]:
    errors: list[str] = []
    name = path.name
    if names:
        if name not in names:
            errors.append("文件名应为“001-宫调·曲牌·题目-作者.md”，编号与篇目表一致")
    elif not re.fullmatch(r"\d{3}-.+·.+-.+\.md", name):
        errors.append("文件名应为“001-宫调·曲牌·题目-作者.md”")
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines()
    if not lines or not lines[0].startswith("# 元曲三百首鉴赏｜"):
        errors.append("首行标题应为“# 元曲三百首鉴赏｜”")
    elif len(lines[0].removeprefix("# ").strip()) > 32:
        errors.append("公众号标题超过 32 个字")
    for marker in REQUIRED:
        if marker not in text:
            errors.append(f"缺少{marker}")
    for word in FORBIDDEN:
        if word in text:
            errors.append(f"正文不要出现“{word}”")
    if BAD_PRONUNCIATION.search(text):
        errors.append("注释不要写“不读某音”")
    if "【注释】" in text and not any(ch in TONE for ch in text):
        errors.append("注释中未见带声调的拼音")
    marker = next(
        (
            i
            for i, ln in enumerate(lines)
            if POEM_TITLE.fullmatch(ln.strip())
            and i + 1 < len(lines)
            and POEM_AUTHOR.match(lines[i + 1].strip())
        ),
        None,
    )
    if marker is None:
        errors.append("曲题、作者应各占一行，作者写“[元] 作者”")
    else:
        end = next((i for i, ln in enumerate(lines) if ln.strip() == "【注释】"), len(lines))
        poem_lines = [ln for ln in lines[marker + 2 : end] if ln.strip()]
        if len(poem_lines) < 1:
            errors.append("原文至少应有一行")
    return errors


def main(argv: list[str]) -> int:
    root = Path(argv[1] if len(argv) > 1 else "collections/unchecked/yuanqu300/article")
    files = sorted(root.glob("*.md"))
    if not files:
        print(f"未找到文章：{root}")
        return 1
    names = expected_names(root)
    failed = 0
    for path in files:
        errors = check(path, names)
        if errors:
            failed += 1
            print(f"{path.name}")
            for err in errors:
                print(f"  - {err}")
        else:
            print(f"通过  {path.name}")
    print(f"共 {len(files)} 篇，未通过 {failed} 篇")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
