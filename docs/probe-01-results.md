# StudioProbe-01 · 网易 Android 3.10.5.301327 真机实测结果

- **设备**：Xiaomi 13 (`fuxi` / `dev-bridge`)，Android 16
- **客户端**：`com.netease.x19`，版本号 `3.10.37.303431` / 引擎 `3.10.5.301327`，渲染引擎 `OpenGL`（`gfx_renderengine:0`），画质 `花式`（Fancy）
- **探针包**：`StudioProbe-01.mcpack`（SHA-256: `e8ae5b7bbe9a74c1d90f09b07431431ba4c1ae9d898fd162d7fcf1291bd98bd9`）

## 已核验真机渲染铁证

| 探测项 | 子包 | 实测现象 | 结论与 P1 架构影响 |
|---|---|---|---|
| **GLSL 方言** | `overview` | 天空每 256×256 像素左下角出现 **亮绿色** 24×24 方块 | **命中**：客户端以 **GLSL ES 3.00 (`__VERSION__ >= 300`)** 编译 `// __multiversion__` 着色器；仍保留 ES 1.00 兼容分支。 |
| **`skyplane` & `cubemap`** | `overview` | 天空染深蓝 + 6 面编号测试图清晰可见；UI/菜单/纸娃娃零误染 | **命中**：`materials/sky.material` 与 `textures/environment/overworld_cubemap/cubemap_0..5.png` 100% 可覆盖，单采样器双天空方案成立。 |
| **`selection_box`** | `selection_only` | 开启「轮廓选择」后，完整方块外框呈 **高饱和洋红 1px 细线**；**关闭「轮廓选择」时，丁香等植物仍走 `selection_box`（洋红框）** | **命中 + 关键发现**：`ui3D.material` 覆盖生效；植物/跨面异形方块在非轮廓模式下也回落到 `selection_box`，不能假设仅靠 `selection_overlay_double_sided` 覆盖花草。 |
| **`selection_overlay_opaque`** | `selection_only` | 关闭「轮廓选择」并开启十字准星后，草方块全表面出现 **每 16px 一道的红色诊断条**；条间呈暗色而非红绿渐变 | **命中 + 关键发现**：完整方块走 `selection_overlay_opaque`；`TEXCOORD_0` 非 0..1 局部面 UV，程序化加粗内描边必须基于局部 `POSITION` / 世界坐标小数部分计算，不可直接用 `TEXCOORD_0`。 |
| **`cracks_overlay`** | `overview` | 徒手挖掘草方块时，原版黑色裂纹正常显示 | **命中**：`cracks_overlay*` 与 `selection_overlay*` 独立，Cover 覆盖模式保留挖掘裂纹成立。 |
| **`entity_flat_color_line`** | `fishing_only` | 甩出鱼竿后，鱼线呈 **青色系连续坐标相位渐变 1px 细线** | **命中 + 关键发现**：鱼线确定走 `entity_flat_color_line` 且沿线具有连续 `POSITION.xyz`；原生为 1px 线图元，改色与抛物线弯曲可直接改顶点/片元，真正加粗需走 `fishing_hook.entity.json` 自定义带状几何（或双端定位方案）。 |
| **网易打包与加载机制** | 全部 | 仅写入 `world_resource_packs.json`（含 `subpack` 字段）即可正常切换子包；网易客户端会在进存档时重写 `netease_world_resource_packs.json` | 确认标准 `.mcpack` + `subpacks` 在网易 3.10.5 可用。 |

## 留待后续专项探针项（不阻塞 P1 启动）

- `sky_brightness`：亮度 0% / 50% / 100% 下的 uniform 读数带（P3 前验证）。
- `chunk_fade`：`RENDER_CHUNK_FOG_ALPHA` 对新加载区块的单调性（V2 前验证）。
- 梯子、台阶、附魔台在 `selection_only` 下的细分分支（可在 P1 Block Selection Pro 真机验效时一并覆盖）。
