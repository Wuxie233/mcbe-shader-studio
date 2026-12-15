# P3 里程碑验证报告（Skybox Pro + Fishing Line Pro + Experimental Chunk Fade）

## 1. 本阶段交付内容

- **`@studio/skybox`（`packages/modules/skybox`）**：
  - 4 套程序化 3D 连续天空预设（`clear_day_starry_night`、`sunset_nebula`、`cyber_aurora`、`pastel_clouds`）+ 自定义 6 面正方形 PNG 导入（5–512px）。
  - 单采样器上下拼接昼夜双天空（`W × 2W` PNG），每半图内置 2px 边缘复制 padding 防止双线性采样接缝串色。
  - 基于 P3 前置真机探针实证：`cubemap` 阶段 `CURRENT_COLOR.rgb` 恒为 `(1,1,1)`，因此昼夜因子由 `FOG_COLOR.rgb` 亮度驱动（`smoothstep(0.10, 0.48, dot(FOG_COLOR.rgb, vec3(0.299, 0.587, 0.114)))`）；天空旋转基于网易基线 `uniformInterFrameConstants.h` 中的 `TOTAL_REAL_WORLD_TIME`。
  - 诚实边界：不伪造游戏内亮度滑块切换天空能力（前置真机探针已证伪）。
- **`@studio/fishing`（`packages/modules/fishing`）**：
  - 覆盖 `materials/entity.material` 的 `entity_flat_color_line` 节点，提供 5 种调色模式（`solid`、`gradient`、`rainbow`、`breathe`、`flow`）、鱼漂锚定抛物线下垂曲线（`d = 0` 处位移为 0）与透明度控制。
  - 诚实边界：不伪造未证实的带状几何加粗参数（`fishing_hook` 实体无抛竿者第一/第三人称手部 3D 坐标），浏览器预览与真机能力保持一致。
- **`@studio/chunk`（`packages/modules/chunk`，独立实验开关）**：
  - 默认关闭（`enabled: false`），基于前置真机探针实证单调递减的 `RENDER_CHUNK_FOG_ALPHA` 提供 `rise` / `fade` / `tint` 三种加载动画，仅作用于 `#ifndef AS_ENTITY_RENDERER` 地形分支，严守 `depthFunc: "LessEqual"`，零透视/去遮挡逻辑。
- **`@studio/compiler` 多材质零冲突合并**：
  - 支持 `materials/{ui3D,sky,entity,terrain}.material` 独立合并与确定性排序，所有路径与着色器均受白名单与反透视护栏约束。
  - **真机捕获并修复的关键引擎协议差异**：
    1. `materials/sky.material` 必须采用 MCBE 遗留扁平根对象（`{"cubemap":...,"skyplane":...}`），不可包裹 `{"materials":{"version":"1.0.0",...}}`。
    2. `materials/common.json` 仅索引 `sky.material` 与 `ui3D.material`；`entity.material` 通过 `materials/rngl.json` 独立注册，`terrain.material` 独立加载，绝不写入 `common.json`。
- **`apps/web` 3D 实时工坊**：
  - 接入 Skybox Pro 6 面昼夜双天空球、昼夜模拟滑块与实时旋转；接入 Fishing Line Pro 抛竿与共享 `@studio/glsl` 抛物线鱼线预览；接入实验区块加载动画开关。

## 2. 真机实测证据（Xiaomi 13 `fuxi` / 网易 MCBE 3.10.37 OpenGL）

- **测试包**：`all-in-one-pvp`（四模块同时启用：Block Selection Pro + Walk Trail Pro + Skybox Pro `cyber_aurora` + Fishing Line Pro `flow`），合并网易 526 别名 `player.entity.json`，SHA-256 `b410b6c57d6f01aa25f5c1d9b698c59c33dfbe05e4d046228b0c125d14b934ff`。
- **实测结果**：
  - **四模块共存进服**：零崩溃、零 GLSL 编译/链接错误，HUD、快捷栏、伙伴按钮与聊天框零误染。
  - **Block Selection Pro**：草方块与树叶透明镂空边缘均正确渲染青紫流光选中效果。
  - **Fishing Line Pro**：抛竿后鱼线呈现青紫流光与平滑抛物线下垂曲线，鱼漂锚点准确。
  - **Skybox Pro**：抬头透过树冠清晰可见 `cyber_aurora` 天顶深靛蓝紫色（`#282078`）与青色极光过渡，无接缝闪烁。
  - **Walk Trail Pro**：玩家实体动画完好无冲突。

## 3. 自动化校验结果

- `pnpm -r --if-present typecheck`：9/9 工作区零错误。
- `pnpm test`：158 passed（2 skipped 外部网易头文件/Mesa 可选测试；含外部头文件与 `glslangValidator` 时 160/160 全部通过，GLSL ES 100/300 编译链接 72/72 通过）。
- `pnpm build`：Vite 生产构建零报错。
