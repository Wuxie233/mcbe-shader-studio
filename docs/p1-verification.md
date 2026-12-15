# P1 真机验收记录 · Block Selection Pro

- **验收设备**：Xiaomi 13 (`fuxi` / `dev-bridge`)，Android 16
- **客户端**：网易 MCBE `com.netease.x19` (`3.10.37.303431` / 引擎 `3.10.5.301327`)，OpenGL 模式（`gfx_renderengine:0`），花式画质
- **测试配置**：内置预设 `neon-cyan-pro`（`mode: both`、`palette: gradient` `#00FFEC → #3080FF`、`borderWidthPx: 4`、`coverOpacity: 0.18`、`outlineBoxTint: true`、`irregularAlphaEdge: true`），游戏设置 `gfx_classic_box_selection:0`、`ctrl_interactionModel:1`

## 关键发现与修复

1. **`selection_overlay_opaque` 坐标原点铁证**：
   - 首轮实测草方块时，4px 青蓝描边出现在方块**表面十字中轴线**而非外框边缘。
   - 根因：网易 3.10.5 `selection_overlay_opaque` 提交的单位立方体局部顶点 `POSITION.xyz` 居中于 **`[-0.5, +0.5]³`**，导致 `fract(p)` 在 `p = 0`（面心）归零；而网格类变体（如 `selection_overlay_alpha` 橡木树叶）提交的 `POSITION.xyz` 已对齐 **`[0, 1]`** 方块网格。
   - 修复：在 `packages/modules/selection/src/shaders.ts` 中对 `#ifdef STUDIO_OPAQUE` 分支执行 `studio_selection_position = POSITION.xyz + vec3(0.5);`，并补充回归单测。
2. **二轮真机实测通过**：
   - **完整方块（草方块）**：四条外缘呈现清晰、恒定屏幕宽度的青蓝渐变 4px 描边 + 18% 柔和半透明填充，无中轴十字线、无深度闪烁（z-fighting）。
   - **透明镂空方块（橡木树叶）**：命中 `selection_overlay_alpha`，逐纹素 4 邻域透明轮廓检测准确勾勒树叶实体与镂空孔洞边缘。
   - **挖掘裂纹独立性**：`cracks_overlay*` 未被修改，原版挖掘裂纹保持独立渲染。

## 已知边界（留待 P2/P3 演进）

- 半砖、楼梯等非整数高度模型在网格边界处的内描边仍存在漏描可能（编译器已明确输出提示）。
- 国际版 1.18.12 OpenGL 已通过 Mesa GLSL ES 1.00 离线编译与链接验证，真机待补测。
