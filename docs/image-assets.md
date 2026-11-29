# 图片上传与素材管理（第一版）

入口：图库 → 管理图片素材。复用现有原生按钮、图库面板、`/api/kb/upload-image?db=应用名` 和 `uploads/<应用ID>/node-images`。

- 允许多选图片、选择文件夹（保留相对路径为来源），前端逐张上传，单张上限 20MB。
- 上传接口保留 `file`，兼容已有 `{ok,url}` 消费者，也接受重复 `file` 或 `files` 字段（最多 100 张），返回逐项 `items` 和 `errors`。
- 原图按 SHA-256 命名，同内容同扩展名复用文件；同内容不同扩展名可能保留不同原图路径。WebP 衍生图按哈希复用。
- `url` 为预览地址，失败时回退原图；`originalUrl` 始终指向上传原始字节。预览最长边 1600、缩略图 320，不放大小图。
- HEIC/HEIF 使用 `libheif-js/wasm-bundle`，无系统 HEVC 依赖；sharp 处理原始 RGBA 并生成 WebP。解码失败保留原图，记录 `conversionStatus`、`conversionError`，尺寸未知时为 null。
- 图片处理限制为 4000 万像素。动图/多帧图片使用第一帧预览，原图仍完整。
- ArangoDB 各应用内增加 `image_assets` 文档集合，不变更 entity/link 结构；记录哈希、原名、尺寸、格式、字节数、来源、描述、标签及上传者。素材记录按上传者隔离，同一用户重复上传复用记录，保留原元数据。
- `GET /api/kb/image-assets?offset=0` 每页 100 条；`PATCH` 更新 `{id,description,source,tags}`。
- `POST /api/kb/image-assets/associate` 接收 `{assetIds,nodeIds}`，每批各最多 100 项，逐知识返回成功/失败。验证素材所有者和知识编辑权限，以现有 entity.images 字段关联原图，保留旧图并去重；使用现有事务和搜索同步。知识 ID 可输入多个，逗号分隔。
- 未关联素材仅上传者可读取；关联素材及衍生图沿用知识可见性检查。
- 完整素材管理面向现有 ArangoDB 模式；Lite 模式上传仍复用转换与原图保留模块，未新增 Lite 素材数据库。

## 验证与兼容性

运行 `bun test tests/image-assets.test.ts tests/enterprise-media-access.test.ts tests/enterprise-knowledge.test.ts`。

已在 macOS/Bun 1.3.12 本机验证：真实 HEIC 解码（同一样本使用 HEIF 扩展名测试）、WebP 输出、哈希去重、原始字节保留、损坏 HEIC 失败回退和现有知识/媒体权限回归。

`.github/workflows/image-compatibility.yml` 提供 macOS、Windows、Ubuntu 的 Bun 1.3.12 矩阵。Windows/Linux 结果需在 GitHub Actions 实际运行后确认，不能用本机结果替代。尚未执行线上 ArangoDB 与浏览器端到端验证。

测试样本 `tests/fixtures/example.heic` 来自 libheif 官方仓库：
https://github.com/strukturag/libheif/blob/master/examples/example.heic
请遵循该上游项目的许可说明。libheif-js 依赖的许可证为 LGPL-3.0；sharp 的安装/平台支持见 https://sharp.pixelplumbing.com/install/ 。
