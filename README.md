# MCBE Shader Studio

面向 **Minecraft 基岩版（MCBE）** 的免费开源、零冲突、模块化视觉增强与资源包工坊：浏览器端 3D 实时预览 + 一键编译 `.mcpack` + URL 预设直连分享。

- **在线工坊（免登录即用，支持手机端）**：https://shader.wuxie233.com/
- **所属组织 / 源码仓库**：[NEMC Studio](https://github.com/nemc-studio)（[`nemc-studio/shader-studio`](https://github.com/nemc-studio/shader-studio)）
- **开源协议**：[GPL-3.0-only](LICENSE)
- **安全边界**：100% 合法视觉 / PvP 美化，编译器内置静态与材质白名单，严格禁止 `DisableDepthTest`、透视、矿透或任何反作弊绕过。
- **版权规范**：仓库仅包含自研代码与程序化素材，绝不提交原版贴图、完整原版 JSON/GLSL 转储或二进制 `.mcpack`。

---

## 核心功能模块

| 模块 | 状态 | 能力说明 | 诚实边界 |
|---|---|---|---|
| **Block Selection Pro**（方块选中增强） | 真机已验证 | 描边 / 覆盖 / 混合模式，纯色 / 渐变 / 彩虹 / 呼吸 / 流光，树叶等不规则透明镂空边缘，网格 / 棋盘 / 四角框 / 自定义 8×8 或 16×16 像素画覆盖；独立于挖掘裂纹 | 描边按方块网格计算，半砖/楼梯非整数边界可能漏描 |
| **Walk Trail Pro**（纯资源包行走轨迹） | 真机已验证 | 无需行为包或脚本；6 种程序化矿物方块（钻石/绿宝石/金/红石/紫水晶/下界合金）+ 自定义 PNG 上传，等距立体方块 / 地面贴片，停步立即停止发射并自然淡出，支持导入本地 `player.entity.json` 无损合并网易 526 动画别名 | 若服务端/热更新包或 4D 皮肤自带高优先级 `player.entity.json`，可能覆盖世界包玩家动画挂点 |
| **Skybox Pro**（天空盒增强） | 真机已验证 | 4 套程序化 3D 连续天空预设（晴空星空 / 晚霞星云 / 赛博极光 / 粉彩云海）+ 自定义 6 面 PNG 导入，单采样器上下拼接昼夜双天空（内置 2px 防接缝 padding），以 `FOG_COLOR` 亮度平滑混合昼夜并支持连续旋转 | 实机探针证实游戏内亮度滑块不改变天空 uniform，不伪造亮度滑块切天空 |
| **Fishing Line Pro**（鱼线增强） | 真机已验证 | 基于 `entity_flat_color_line` 实现纯色 / 渐变 / 彩虹 / 呼吸 / 流光配色、鱼漂锚定抛物线下垂曲线与透明度调节 | `fishing_hook` 无抛竿者手部 3D 坐标，不伪造未证实的带状几何加粗 |
| **Low Fire & 彩火 PvP**（低火防遮挡） | 全版本通用纯贴图 | 程序化生成 32 帧 `16×512` 动画 `fire_0/1.png`，可压低第一人称火焰至 20%–100% 并切换 6 种火色（橙/灵魂蓝/霓虹青/暗影紫/翡翠绿/自定义） | 纯资源包贴图替换，零着色器冲突，网易 3.10 与国际版通用 |
| **Enchant Glint Pro**（附魔流光） | 全版本通用纯贴图 | 程序化生成 `128×128` 无缝斜向 `enchanted_item_glint.png`，支持纯色 / 双色渐变 / 七彩虹光 / 纯净去附魔光与亮度调节 | 纯贴图替换，零着色器冲突 |
| **Crosshair Pro**（自定义准星） | 全版本通用纯贴图 | 程序化生成 `16×16` 高对比 `cross_hair.png`（十字 / 中心点 / 圆环 / T 型 / 斜十字 / 左右括弧），支持自定义颜色、臂长、间距、中心点与黑色描边 | 纯 HUD 贴图替换，零着色器冲突 |
| **Chunk Load Animation**（区块加载动画） | 实验开关（默认关闭） | 基于真机探针证实单调递减的 `RENDER_CHUNK_FOG_ALPHA`，提供上升浮现 / 雾化淡入 / 高光染色，严守 `depthFunc: LessEqual` | 仅作用于非实体地形 pass，默认关闭，按需手动开启 |
| **零冲突 `.mcpack` 编译器 & 分享** | 全 16 组合回归通过 | 4 大核心模块 $2^4 = 16$ 种开关组合全部确定性构建（同配置字节级一致 SHA-256）、`#p=v1.` URL Hash 预设分享与浏览器端离线打包 | 仅面向 OpenGL ES 路径，不含 RenderDragon `.material.bin` |

---

## 目标端兼容矩阵

| 客户端 / 渲染路径 | 支持状态 | 说明 |
|---|---|---|
| **网易 MCBE 3.10 OpenGL 模式**（Android） | **主力支持（真机已验证）** | 已在 Xiaomi 13（`fuxi`，网易 3.10.37 / 引擎 3.10.5）完成全模块共存与逐项实测 |
| **国际版 MCBE 1.18.12 OpenGL 模式** | 兼容导出 | 采用兼容 GLSL ES 1.00/3.00 布局；`localPlayerOnly` 自动降级并给出中文提示 |
| **RenderDragon（`.material.bin`）** | 不在 MVP 范围 | 明确拒绝输出 `.material.bin` |

---

## 本地开发与 CLI 打包

环境要求：Node.js 20+、`pnpm@10.33.2`。

```bash
# 安装依赖
pnpm install

# 启动浏览器 3D 实时工坊（默认 http://localhost:5173）
pnpm dev

# 类型检查 + 全量单元测试（含 16 种模块组合回归）+ 生产构建
pnpm -r --if-present typecheck
pnpm test
pnpm build

# 命令行一键编译内置预设 .mcpack（可选挂载本地网易 player.entity.json 无损合并）
pnpm compile:pack all-in-one-pvp ./all-in-one-pvp.mcpack \
  --base-player-entity /path/to/vanilla_netease/entity/player.entity.json
```

内置预设列表：`neon-cyan-pro`、`rainbow-flow-pvp`、`clean-white-border`、`crimson-cover`、`diamond-trail-pro`、`all-in-one-pvp`、`pvp-ultimate`。

---

## 静态部署（Cloudflare Pages / GitHub Pages）

`apps/web` 为纯静态前端应用（编译器与 ZIP 打包完全在浏览器本地运行，零后端依赖）：

- **Cloudflare Pages**：
  - Build command：`pnpm install --frozen-lockfile && pnpm build`
  - Build output directory：`apps/web/dist`
- **GitHub Pages**：
  - 构建 `apps/web/dist` 后直接发布到 `gh-pages` 分支或通过 GitHub Actions Pages 部署（若部署在子路径，构建时设置 `VITE_BASE=/shader-studio/` 或在 `vite.config.ts` 配置 `base: './'`）。

---

## 仓库结构与文档

```text
apps/web/                  Vite + React + Three.js 3D 实时工坊
packages/schema/           Zod 预设协议、URL Hash 编解码、纯 TS PNG 编解码
packages/glsl/             Web 预览与导出包共享的 GLSL 着色与静态校验器
packages/compiler/         零冲突模块化 .mcpack 编译器与 CLI
packages/modules/
  selection/               Block Selection Pro
  trail/                   Walk Trail Pro
  skybox/                  Skybox Pro
  fishing/                 Fishing Line Pro
  chunk/                   Experimental Chunk Load Animation
profiles/                  网易 3.10.5 能力基线静态索引
probes/                    StudioProbe-01 黑盒探针构建与校验脚本
docs/                      架构计划与 P0–P3 真机验证记录
```

- 架构设计：[docs/architecture-plan.md](docs/architecture-plan.md)
- 真机验证记录：[P0 探针](docs/probe-01-results.md) · [P1 Selection](docs/p1-verification.md) · [P2 Walk Trail](docs/p2-verification.md) · [P3 Skybox & Fishing](docs/p3-verification.md)
