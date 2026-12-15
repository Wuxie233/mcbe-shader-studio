# P2 验收记录与 P3 前置真机探针铁证

- **验收设备**：Xiaomi 13 (`fuxi` / `dev-bridge`)，Android 16
- **客户端**：网易 MCBE `com.netease.x19` (`3.10.37.303431` / 引擎 `3.10.5.301327`)，OpenGL 模式（`gfx_renderengine:0`）

## 一、P2 工程与真机验收（Walk Trail Pro + Selection 图案覆盖）

1. **编译器与模块测试**：
   - `pnpm -r --if-present typecheck`（6/6 工作区）零错误；`pnpm test` 122/122 通过（1 skipped 仅依赖本机 Mesa 可选编译用例）；`pnpm build` 通过。
   - 网易 526 别名无损合并：通过 `--base-player-entity` 读入本地 `vanilla_netease/entity/player.entity.json`，保留全部 526 个网易动画别名与脚本顺序，仅追加命名空间化 `studio_walk_trail` 条目；未导入底版时输出开源精简骨架并给出明确中文提示。
   - Selection 覆盖图案（`grid`、`checker`、`corner_brackets`、`custom_pixel` 8×8/16×16 像素画）全部编译为无新增采样器的 GLSL ES 1.00 / 3.00 代码，P1 四个既有预设 ZIP SHA-256 保持逐字节不变。
2. **网易 3.10.37 真机实测发现与修复**：
   - 修正 `animation.studio_walk_trail` 时间轴推进与粒子透明度表达式：改用 `query.anim_time + query.delta_time * math.max(query.modified_move_speed, 0.0) * 4.3` + `0.05` 非零关键帧，粒子 alpha 改用 Bedrock 1.10.0 兼容的单行 `math.clamp` 表达式。
   - **网易热更包优先级边界（实测铁证）**：在网易 3.10.37 客户端上，若设备已下发官方内置动画热更包 `3.10_v_animation_*`（自带 `entity/player.entity.json` 与 `player.animation_controllers.json`）或穿戴 4D 皮肤，其加载优先级高于普通世界资源包 `world_resource_packs.json`，会压住世界包的 `entity/player.entity.json`；且将测试包直接写入 `global_resource_packs.json` 会触发网易客户端进档异常。Walk Trail Pro 在标准 Bedrock 资源包堆栈（国际版 1.18+ 与未覆写 `player.entity.json` 的网易环境）遵循完整规范；文档中需明确标注此网易皮肤/热更包覆写边界。

## 二、P3 前置黑盒真机探针铁证（为 P3 定界）

| 探针项 | 实测方法 | 真机实测现象 | P3 架构裁决 |
|---|---|---|---|
| **`sky_brightness`** | `StudioProbe-01` `sky_brightness` 子包，同视角同游戏时间下通过设置滑块切换 `亮度：0` vs `亮度：94`，逐像素比对 `cubemap` / `skyplane` 读数条 | `CURRENT_COLOR`、`FOG_COLOR`、`DARKEN` 与 alpha 通道在亮度 0% 与 94% 之间均无变化（差值 ≤ 4/255 压缩噪声）；同时证实 `cubemap` pass 的 `CURRENT_COLOR.rgb` 恒为 `(1,1,1)`，真实昼夜色由 `FOG_COLOR.rgb` 提供 | **不伪造亮度滑块切换天空**；Skybox Pro 交付导出期六面天空定制 + 单采样器昼夜双天空（以 `FOG_COLOR` 亮度驱动 `daylight` 混合因子）+ 天空盒连续旋转 |
| **`fishing_hook` 自定义带状几何加粗** | 静态核查 `fishing_hook.entity.json` / `fishing_hook.geo.json` + 真机 `fishing_probe` 抛竿验证 | `fishing_hook` 局部坐标系原点在鱼钩处，渲染管线不向实体 shader/Molang 暴露抛竿者第一/第三人称手持鱼竿尖端的 3D 世界坐标，多人场景无法绑定归属玩家；而 `entity_flat_color_line` 100% 命中鱼线且沿线有连续 `POSITION.xyz` | **不把无法双端精确定位的伪加粗交付为真机能力**；Fishing Line Pro 诚实交付已验证的 `entity_flat_color_line` 色彩系统（纯色/渐变/彩虹/流光/呼吸）+ 抛物线下垂/弹性曲线，网页预览与真机能力保持严格一致 |
| **`chunk_fade` (`RENDER_CHUNK_FOG_ALPHA`)** | `StudioProbe-01` `chunk_fade` 子包，刚进存档（t=0s）与加载稳定后（t=+2s）双帧对比 | 新加载地形区块在 t=0s 呈红紫色（`RENDER_CHUNK_FOG_ALPHA ≈ 1.0`），2 秒内平滑过渡为鲜绿色（`≈ 0.0`），证实为逐区块独立单调递减信号 | **证实可行**：可在 P3 作为独立实验开关（`chunkFade`）开放，仅作用于非实体地形 pass，默认关闭，明确标注实验状态 |
