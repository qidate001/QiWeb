# GTA 载具图片优化

原图统一放在仓库根目录的 `gta-originals/` 下（**已加入 `.gitignore`，不进 git**）：

```
gta-originals/
├─ gta5/     ← 故事模式原图
└─ gta5ol/   ← Online 原图
```

`optimize-images.py` 会把这些 PNG/JPG 原图转成 WebP，写入 `gta/data/<版本>/images/`：

- `images/<名字>.webp`：详情页用大图（默认最大宽 1024，路线图 1920）
- `images/thumbs/<名字>.webp`：列表卡片、相关推荐用缩略图（最大宽 720）

前端 `js/lazy-images.js` 会按以下顺序加载并自动回退：

```
缩略图 webp → 大图 webp → 原图 png/jpg
```

所以 JSON 里的图片文件名不用改。

## 新增/替换图片后

```powershell
python gta/tools/optimize-images.py
```

把新原图放进 `gta-originals/<版本>/` 后执行即可，脚本默认跳过已经是最新的文件。
生成的 `.webp` 需要提交进 git；原图本身不会进入 git。

> 注意：请先确认原图已备份到网盘，再考虑使用 `--delete-originals`。
