#!/usr/bin/env python3
"""GTA 载具图片优化脚本。

原图放在仓库根目录的 gta-originals/<版本>/ 下（该目录不进 git，由网盘保存），
脚本为它们生成两类 WebP 衍生图，写进站点目录：

    images/<名字>.webp         详情页用大图（默认最大宽度 1024，路线图 1920）
    images/thumbs/<名字>.webp  列表卡片 / 相关推荐用缩略图（最大宽度 720）

JSON 里的文件名不需要修改，前端会自动把 xxx.png 映射到 xxx.webp。
为了方便旧数据，data/<版本>/images/ 下遗留的 PNG/JPG 也会被处理。

用法（在 gta 目录或任意位置执行均可）：

    python gta/tools/optimize-images.py                    # 只生成/更新衍生图
    python gta/tools/optimize-images.py --delete-originals  # 同时删除原图目录里的原图
    python gta/tools/optimize-images.py --force            # 忽略时间戳强制重转

依赖：Pillow（pip install Pillow）
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

try:
    from PIL import Image, ImageOps
except ImportError:  # pragma: no cover
    sys.exit("缺少 Pillow，请先执行：pip install Pillow")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO_ROOT = os.path.dirname(ROOT)
DATA_DIR = os.path.join(ROOT, "data")
ORIGINALS_DIR = os.path.join(REPO_ROOT, "gta-originals")
VERSIONS = ("gta5", "gta5ol")
SOURCE_EXTS = (".png", ".jpg", ".jpeg")
ROUTE_NAMES: set[str] = set()

FULL_MAX_WIDTH = 1024
FULL_QUALITY = 80
ROUTE_MAX_WIDTH = 1920
ROUTE_QUALITY = 84
THUMB_MAX_WIDTH = 720
THUMB_QUALITY = 75


def is_route(name: str) -> bool:
    stem = os.path.splitext(name)[0]
    return "路线" in name or name in ROUTE_NAMES or stem in ROUTE_NAMES


def collect_route_names() -> set[str]:
    """从详情 JSON 的 routeImage 字段识别路线图，避免仅依赖文件名。"""
    names: set[str] = set()
    for version in VERSIONS:
        details_dir = os.path.join(DATA_DIR, version, "details")
        if not os.path.isdir(details_dir):
            continue
        with os.scandir(details_dir) as entries:
            for entry in entries:
                if not entry.is_file() or not entry.name.endswith(".json"):
                    continue
                try:
                    with open(entry.path, encoding="utf-8") as f:
                        data = json.load(f)
                except (OSError, json.JSONDecodeError):
                    continue
                route = data.get("routeImage")
                if isinstance(route, str) and route:
                    names.add(route)
                    names.add(os.path.splitext(route)[0])
    return names


def detect_version(source: str) -> str:
    """根据原图位置判断它属于哪个版本。"""
    try:
        rel = os.path.relpath(source, ORIGINALS_DIR)
        first = rel.split(os.sep)[0]
        if first in VERSIONS:
            return first
    except ValueError:
        pass
    for version in VERSIONS:
        if os.path.dirname(source) == os.path.join(DATA_DIR, version, "images"):
            return version
    raise ValueError(f"无法判断版本：{source}")


def output_paths(source: str) -> tuple[str, str]:
    version = detect_version(source)
    images_dir = os.path.join(DATA_DIR, version, "images")
    stem = os.path.splitext(os.path.basename(source))[0]
    full = os.path.join(images_dir, stem + ".webp")
    thumb = os.path.join(images_dir, "thumbs", stem + ".webp")
    return full, thumb


def is_fresh(source: str, target: str) -> bool:
    return (
        os.path.exists(target)
        and os.path.getsize(target) > 0
        and os.path.getmtime(target) >= os.path.getmtime(source)
    )


def save_webp(image: Image.Image, target: str, width: int, quality: int) -> None:
    os.makedirs(os.path.dirname(target), exist_ok=True)
    resized = image.copy()
    if resized.width > width:
        ratio = width / resized.width
        resized = resized.resize(
            (width, max(1, round(resized.height * ratio))), Image.Resampling.LANCZOS
        )
    tmp = target + ".tmp"
    resized.save(tmp, "WEBP", quality=quality, method=4)
    os.replace(tmp, target)


def process(source: str, force: bool, delete_originals: bool) -> dict:
    name = os.path.basename(source)
    full, thumb = output_paths(source)
    result = {"source": source, "name": name, "status": "skipped", "png": 0, "bytes": 0,
              "error": None}

    try:
        result["png"] = os.path.getsize(source)
        need_full = force or not is_fresh(source, full)
        need_thumb = force or not is_fresh(source, thumb)
        if not need_full and not need_thumb:
            return result

        with Image.open(source) as im:
            im = ImageOps.exif_transpose(im)
            if im.mode == "P":
                im = im.convert("RGBA")
            if im.mode == "RGBA":
                # 截图大部分 alpha 恒为 255，转成 RGB 让 WebP 体积更小。
                if im.getchannel("A").getextrema() == (255, 255):
                    im = im.convert("RGB")
            elif im.mode not in ("RGB", "L"):
                im = im.convert("RGB")

            route = is_route(os.path.basename(source))
            if need_full:
                save_webp(
                    im,
                    full,
                    ROUTE_MAX_WIDTH if route else FULL_MAX_WIDTH,
                    ROUTE_QUALITY if route else FULL_QUALITY,
                )
            if need_thumb:
                save_webp(im, thumb, THUMB_MAX_WIDTH, THUMB_QUALITY)

        result["bytes"] = os.path.getsize(full) + os.path.getsize(thumb)
        result["status"] = "converted"

        if delete_originals and os.path.exists(full) and os.path.exists(thumb):
            os.remove(source)
            result["status"] = "converted+deleted"
    except Exception as exc:  # noqa: BLE001 - 单个文件失败不影响其他文件
        result["status"] = "error"
        result["error"] = f"{type(exc).__name__}: {exc}"
    return result


def collect_sources() -> list[str]:
    sources: set[str] = set()
    for version in VERSIONS:
        for directory in (
            os.path.join(ORIGINALS_DIR, version),
            os.path.join(DATA_DIR, version, "images"),
        ):
            if not os.path.isdir(directory):
                continue
            with os.scandir(directory) as entries:
                for entry in entries:
                    if (
                        entry.is_file()
                        and os.path.splitext(entry.name)[1].lower() in SOURCE_EXTS
                    ):
                        sources.add(entry.path)
    return sorted(sources)


def human(size: float) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024 or unit == "GB":
            return f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} GB"


def main() -> int:
    parser = argparse.ArgumentParser(description="生成 GTA 载具图片的 WebP 大图与缩略图")
    parser.add_argument("--force", action="store_true", help="忽略时间戳，强制重新转换")
    parser.add_argument(
        "--delete-originals",
        action="store_true",
        help="转换成功后删除原图（请确认网盘已有备份）",
    )
    parser.add_argument(
        "--workers", type=int, default=min(8, os.cpu_count() or 1), help="并发数"
    )
    parser.add_argument(
        "--route-name",
        action="append",
        default=[],
        metavar="NAME",
        help="额外把指定图片名当作路线图处理（1920 宽），可重复指定",
    )
    args = parser.parse_args()

    ROUTE_NAMES.update(collect_route_names())
    for name in args.route_name:
        basename = os.path.basename(name)
        ROUTE_NAMES.add(basename)
        ROUTE_NAMES.add(os.path.splitext(basename)[0])

    sources = collect_sources()
    if not sources:
        print(
            f"没有找到可转换的 PNG/JPG 原图。\n"
            f"请把原图放到：{ORIGINALS_DIR}\\<版本>\\ 下（gta5 / gta5ol）。"
        )
        return 0

    print(f"发现 {len(sources)} 张原图，开始处理（并发 {args.workers}）…")
    started = time.time()
    results = []
    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futures = {
            pool.submit(process, s, args.force, args.delete_originals): s for s in sources
        }
        for i, future in enumerate(as_completed(futures), 1):
            res = future.result()
            results.append(res)
            if res["status"] == "error":
                print(f"[{i}/{len(sources)}] ✗ {res['name']}: {res['error']}")
            elif i % 20 == 0 or i == len(sources):
                converted = sum(1 for r in results if r["status"] != "skipped")
                print(f"[{i}/{len(sources)}] 已转换 {converted} 张…")

    converted = [r for r in results if r["status"].startswith("converted")]
    errors = [r for r in results if r["status"] == "error"]
    skipped = len(results) - len(converted) - len(errors)
    original_total = sum(r["png"] for r in converted)
    output_total = sum(r["bytes"] for r in converted)

    print("\n—— 完成 ——")
    print(f"转换 {len(converted)} 张，跳过 {skipped} 张，失败 {len(errors)} 张")
    if converted:
        saved = original_total - output_total
        pct = (saved / original_total * 100) if original_total else 0
        print(
            f"原图 {human(original_total)} → 衍生图 {human(output_total)}，"
            f"节省 {human(saved)}（{pct:.1f}%），耗时 {time.time() - started:.1f}s"
        )
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
