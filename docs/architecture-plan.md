# MCBE Visual & PvP Shader Studio 技术架构

**推荐定位：开源的基岩版视觉资源包工作室。** 用户在浏览器里调整效果，实时观察第一人称、第三人称及不同场景下的表现，最后导出一个已经完成冲突检查的 `.mcpack`。

首发集中做 **方块选中、鱼线、行走轨迹、天空盒** 四个模块。核心竞争力是效果质量、自由组合、可复现的兼容性和完全开放的制作能力。

## 一、技术基线与已确认事实

我读取了你提供的 [B站调研摘要]( /wuxie/tmp/bili-mcbe-research/research-summary.md )，并额外检查了本机缓存的网易客户端 [base.apk](/wuxie/cache/netease-1.21.50/base.apk)，版本为 **3.10.5.301327**。这使得部分黑盒问题已经可以缩小到具体材质和着色器。

| 已从 APK 静态确认 | 对架构的影响 |
|---|---|
| 全局存在 137 个 `shaders/glsl/` 文件 | 可以建立真实的网易 GLSL 基线 |
| `selection_box` 使用 `primitiveMode: Line`，只有 Position | 原生选框不能直接通过片元着色器任意加粗 |
| `selection_overlay` 与 `cracks_overlay` 是独立材质 | Cover 保留挖掘动画有明确切入点 |
| `entity_flat_color_line` 使用 `position.vertex` | 鱼线应优先探测该材质 |
| `skyplane` 和 `cubemap` 分开定义 | 天空渐变和天空盒应分开实现 |
| `RENDER_CHUNK_FOG_ALPHA` 出现在原版地形着色器中 | 区块加载动画存在有价值的候选驱动信号 |
| 网易玩家实体有 526 个动画别名，普通 vanilla 有 72 个 | 必须按目标版本合并玩家实体 |
| 原版使用 `// __multiversion__` 机制 | 保留引擎预处理流程，以 GLSL ES 1.00 能力为下限 |

以上是**文件级证据**，尚未证明对应材质在实际游戏中的调用情况、资源包覆盖权限和运行时变量取值。国际版 1.18.12 的原始客户端文件本次未取得。

国际版兼容性可参考 [Newb Shader 的旧版 GLSL 实现](https://github.com/devendrn/newb-shader-mcbe)。网易材质机制可参考[中国版开发文档镜像](https://mcwiki.easecation.net/mcguide/16-%E7%BE%8E%E6%9C%AF/7-%E6%9D%90%E8%B4%A8%E4%B8%8E%E7%9D%80%E8%89%B2%E5%99%A8/1-%E6%9D%90%E8%B4%A8%E4%BB%8B%E7%BB%8D%E4%B8%8E%E7%9D%80%E8%89%B2%E5%99%A8%E5%85%A5%E9%97%A8.html)。

---

## 二、MVP 与 V2 模块矩阵

| 模块 | MVP 交付目标 | V2 | 技术风险 |
|---|---|---|---|
| **Block Selection Pro** | 非图片加粗、纯色/渐变/流光、Cover、PNG 覆盖、裂纹兼容、异形适配 | 动态图集、复杂多层描边、图案编辑器 | 中高 |
| **Fishing Line Pro** | 颜色、粗细、抛物线下垂、端点校准 | 悬链线、动态张力、多段渐变 | 极高 |
| **Walk Trail Pro** | 矿物方块视觉、上传贴图、步距、淡出、尺寸 | 六面立体粒子组合、复杂运动曲线 | 中 |
| **Skybox Pro** | 六面天空导入、昼夜双天空、旋转、亮度切换候选 | 四时段、天气混合、多套天空 | 中高 |
| Chunk Animation | 独立实验开关，探针通过后提供 | 完整分层加载动画 | 高 |
| 资源包编译器 | 模块自由组合、确定性构建、预设分享 | 第三方资源包兼容分析与迁移 | 中 |

**优先级：选中 > 轨迹 > 天空 > 鱼线 > 区块动画。**

鱼线虽然排第四，但应在第一阶段立即验证，避免产品建立在无法实现的顶点拓扑假设上。

目前调研中的选中包存在梯子细节争议，网页定制器也已有闭源实现。真正值得超越的是**异形方块适配质量、多个功能同时开启的正确性，以及用户能否完整掌控自己的资源包**。

参考：[加粗选中](https://www.bilibili.com/video/BV1goCCzKEtd)、[网页生成器](https://www.bilibili.com/video/BV16vCXz3E1e)、[Cover](https://www.bilibili.com/video/BV1KSUFzSE6J)、[鱼线](https://www.bilibili.com/video/BV1EVCQzqENU)、[行走方块](https://www.bilibili.com/video/BV1Q1CjzZELH)。

---

## 三、Block Selection Pro

### 3.1 原版渲染路径

网易 APK 中的 `vanilla/materials/ui3D.material` 已确认以下结构。

```text
selection_box
  └─ selection_box.vertex + current_color.fragment
     Position / Line / LINE_STRIP

block_overlay
  ├─ selection_overlay
  │  ├─ selection_overlay_level
  │  ├─ selection_overlay_alpha
  │  ├─ selection_overlay_block_entity
  │  ├─ selection_overlay_opaque
  │  └─ selection_overlay_double_sided
  └─ cracks_overlay
     ├─ cracks_overlay_alpha_test
     └─ cracks_overlay_tile_entity
```

**主方案采用选中面的程序化内描边。** 先验证触屏高亮、准星选中、不同游戏设置实际提交哪些面，再决定可用路径。

### 3.2 非图片加粗

在已确认能够获得真实面坐标的三角形绘制路径中，计算片元到最近边界的距离。

```glsl
float edgeDistance(vec2 faceUV) {
    vec2 d = min(faceUV, 1.0 - faceUV);
    return min(d.x, d.y);
}
```

支持 `GL_OES_standard_derivatives` 时，实现近似恒定屏幕像素宽度。

```glsl
float borderMask(vec2 p, float widthPx) {
    vec2 d = min(p, 1.0 - p);
    vec2 g = sqrt(dFdx(p)*dFdx(p) + dFdy(p)*dFdy(p));
    vec2 px = d / max(g, vec2(0.00001));
    return 1.0 - smoothstep(
        widthPx - 0.75, widthPx + 0.75, min(px.x, px.y)
    );
}
```

- 无导数扩展时使用模型空间宽度，提供独立的距离衰减参数。
- `faceUV` 必须来自验证过的局部坐标或面投影。原始 `TEXCOORD_0` 可能属于图集，不能默认等于 `0..1`。
- 保留原版投影、深度测试和已有偏移，采用单次面内着色，避免叠加共面几何。
- 颜色效果共用一个 `palette(position,time)`，支持固定色、空间渐变、彩虹、呼吸和流光。

依据：[Khronos GLSL ES 1.00](https://registry.khronos.org/OpenGL/specs/es/2.0/GLSL_ES_Specification_1.00.pdf)、[标准导数扩展](https://registry.khronos.org/OpenGL/extensions/OES/OES_standard_derivatives.txt)。

### 3.3 Cover 与挖掘裂纹

原版 `selection_overlay` 采用 `DestColor / SourceColor` 混合，`cracks_overlay` 采用 `DestColor / Zero`。

实施原则：

1. 只替换选中材质的 shader 引用及必要混合参数。
2. 原样保留 `cracks_overlay*`、`destroy_stage_0..9.png`、原版 stencil 和深度行为。
3. 描边与内部覆盖在同一个选中片元中合成，避免重复绘制。
4. 根据实际绘制顺序选择乘色覆盖或低透明度混合，逐阶段验证裂纹对比度。
5. 若选中路径复用了破坏纹理或二者共享不可分离的状态，则关闭该路径的 Cover。

不得通过提升渲染层级、关闭深度测试或强制最前深度实现覆盖。

### 3.4 异形方块适配

这是整个项目最值得投入的技术壁垒。

| 几何类型 | 推荐策略 |
|---|---|
| 石头等完整立方体 | 局部面坐标距离场 |
| 半砖、雪层、附魔台 | 使用实际面范围，禁止强制归一成立方体高度 |
| 梯子、铁轨 | 原版面边界 + 透明纹理轮廓 |
| 花草、树苗 | 保留交叉面与双面渲染，根据 alpha 计算轮廓 |
| 栅栏、楼梯 | 按原版提交的子面描边，检查内部接缝 |
| 箱子等方块实体 | 保留对应 skinning、法线和骨骼变换变体 |

对绑定原始纹理的透明物体，采用 **alpha 边缘检测**：

```text
inside = alpha(uv) >= cutoff
edge   = inside && 任一邻域采样低于 cutoff
```

提供 4/8 方向采样质量档，采样半径根据有效纹理尺寸计算，限制在已知图集区域内。

网易原版 `texture_cutout.fragment` 已有 `TEXTURE_0` 与 `alpha < 0.5` 的裁切逻辑，这是优先验证的入口。

**能力边界：** 如果引擎只提交梯子的外包围盒，且没有对应纹理或真实几何，shader 无法凭空恢复每根梯档。此时只能声明支持外框。

### 3.5 自定义图片覆盖

- 导入 PNG → 裁剪/缩放/旋转 → RGBA 规范化 → 编译贴图。
- 提供拉伸、等比、平铺、透明度和描边叠加模式。
- 优先验证已有选中专用纹理槽或可替换纹理路径。
- 如果没有可绑定的独立 sampler，为小尺寸像素画提供调色板常量生成方案，限制颜色数和 shader 指令量。
- 需要保留原纹理 alpha 的异形方块，必须同时具有原始遮罩和用户图案数据来源。

仅在 `.material` 增加 `samplerStates` 不会自动完成新纹理绑定，这是该功能的关键探针。

---

## 四、Fishing Line Pro

### 4.1 最大的不确定性是原始几何

网易 APK 已确认：

```text
entity_flat_color_line
  vertexShader   = shaders/position.vertex
  fragmentShader = shaders/current_color.fragment
  primitiveMode  = Line
  vertexFields   = [Position]
```

`color.vertex` 则由多个天空、UI、阴影等材质共同使用，不能直接全局修改。

先通过专用材质染色确认鱼线实际入口，同时区分鱼钩实体 `fishing_hook` 与鱼线。

### 4.2 技术路线比较

| 方案 | 能力 | 结论 |
|---|---|---|
| 修改 `color.fragment` | 改变已有片元颜色 | 无法扩大光栅覆盖范围 |
| 修改线段顶点 | 已有中间分段时可改变曲线 | 需要稳定参数化 |
| `gl_LineWidth` | 宿主控制线宽 | 普通资源包无可靠控制入口 |
| `gl_VertexID` | 能辅助识别顶点 | GLSL ES 1.00 不提供 |
| Geometry Shader | 可将线扩成四边形 | 超出目标运行时 |
| 已有三角带 | 可稳定加粗和弯曲 | **优先寻找** |
| 鱼钩附加自定义几何 | 可生成自己的多段带状网格 | 需要解决双端定位 |
| 粒子串 | 可形成近似虚线 | 无法保证连续和双端准确 |

依据：[OpenGL ES 2.0 光栅化规范](https://registry.khronos.org/OpenGL/specs/es/2.0/es_full_spec_2.0.pdf)。

### 4.3 如果存在可控带状几何

定义起点 `A`、鱼钩终点 `B`、段参数 `t`、下垂量 `s`。

```glsl
vec3 ropePoint(vec3 A, vec3 B, float t, float s) {
    vec3 p = mix(A, B, t);
    p.y -= 4.0 * s * t * (1.0 - t);
    return p;
}
```

通过相邻曲线点投影计算屏幕切线、法线，再偏移带状几何左右两侧。

```glsl
vec2 tangent = normalize((ndcB - ndcA) * viewport);
vec2 normal = vec2(-tangent.y, tangent.x);
clip.xy += normal * side * halfWidthPx
         * 2.0 / viewport * clip.w;
```

这里的 `viewport`、`side`、`t`、`A/B` 都是算法输入，必须由探针证明能够获得。

### 4.4 如果原生只提交 GL_LINES

第二路线是通过 `fishing_hook.entity.json` 的自定义几何与 render controller，附加预细分的 24～48 段带状网格，用 UV 编码 `(t,side)`。

验证以下问题：

- 鱼钩局部空间能否恢复抛竿者手部坐标。
- 第一、第三人称是否具有独立且稳定的定位方式。
- 能否准确识别所属玩家。
- 原生鱼线能否单独隐藏且不影响其他线条。
- 远距离裁剪、收竿和多人场景是否正确。

若以上条件不成立，仅发布已经验证的颜色或曲线能力。**不能把网页里的可调粗鱼线当作真机功能交付。**

---

## 五、Pure-RP Walk Trail Pro

这是最适合优先完成端到端导出的模块。

### 5.1 资源包触发链路

```text
entity/player.entity.json
  ├─ description.particle_effects
  ├─ description.animations
  └─ scripts.animate
       ↓
animation_controllers/studio_trail.json
       ↓
animations/studio_walk.json
       ↓
particles/studio_mineral.json
       ↓
textures/particle/studio_mineral.png
```

采用动画控制器判断移动状态，动画时间轴触发一次性粒子。Render controller 仅在需要额外模型时使用。

移动条件候选：

```molang
query.is_on_ground
&& query.modified_move_speed > 0.05
&& !query.is_riding
&& !query.is_swimming
&& !query.is_invisible
```

网易原版玩家动画已经出现 `modified_distance_moved`、`modified_move_speed` 等查询。完整组合仍需逐端验证。

### 5.2 按步距发射

- `idle → walking` 时进入行走动画。
- 通过累计移动距离驱动动画时间，按距离触发粒子事件。
- 每 0.5～0.9 格生成一次，避免按帧发射导致高速设备效果过密。
- 若距离驱动在目标版本行为不稳定，使用运动状态控制的定频 emitter。
- 停步后停止新生成，历史粒子继续自然淡出。

### 5.3 世界空间残留

| 粒子组件 | 建议值 |
|---|---|
| `emitter_local_space` | position / rotation / velocity 全 false |
| `emitter_rate_instant` | 1 |
| `particle_initial_speed` | 0 |
| `particle_lifetime_expression` | 0.5～1.5 秒 |
| `particle_appearance_billboard` | 自定义贴图、尺寸、固定朝向 |
| `particle_appearance_tinting` | 生命周期透明度曲线 |
| material | `particles_blend` |

透明度采用 `1 - smoothstep(0.35, 1.0, age/lifetime)` 等价曲线，编译为目标版本支持的 Molang 或 gradient。

三种外观：

1. 地面矿物贴片，性能最低。
2. 预渲染等距立方体贴图，作为默认视觉。
3. 六个固定方向粒子组合成立体方块，放入 V2 验证。

多人场景默认只启用经验证的本地玩家触发方式。无法区分本地玩家时，限制为明确支持的单人场景，避免无意标记其他玩家的位置。

参考：[微软实体粒子集成](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/particlesreference/particleentityintegration?view=minecraft-bedrock-stable)、[1.18.10 粒子规范存档](https://bedrock.dev/docs/1.18.0.0/1.18.10.4/Particles)、[同期 Molang 查询](https://bedrock.dev/docs/1.18.0.0/1.18.10.4/Molang)。

---

## 六、Skybox Pro 与区块动画

### 6.1 昼夜双天空

网易原版 `sky.material` 已确认绑定关系：

| 材质 | Vertex | Fragment |
|---|---|---|
| `skyplane` | `sky.vertex` | `color.fragment` |
| `cubemap` | `uv.vertex` | `texture_ccolor.fragment` |
| `stars` | `color.vertex` | `stars.fragment` |
| `sun_moon` | `uv.vertex` | `texture_ccolor.fragment` |

天空盒优先测试标准的 `textures/environment/overworld_cubemap/cubemap_0..5.png` 路径。[资源包目录参考](https://wiki.bedrock.dev/documentation/pack-structure)

**单采样器双天空方案**：将每个面的白天图和夜晚图上下拼接为一张图片，无需增加新的纹理绑定。

```glsl
vec2 dayUV   = vec2(uv.x, uv.y * 0.5);
vec2 nightUV = dayUV + vec2(0.0, 0.5);
vec3 day   = texture2D(TEX, dayUV).rgb;
vec3 night = texture2D(TEX, nightUV).rgb;
vec3 sky   = mix(night, day, daylight);
```

编译期增加边缘 padding，处理六面方向、上下翻转、过滤串色和接缝。

- 昼夜因子优先从实际天空 pass 的 `CURRENT_COLOR`、`FOG_COLOR` 等信号校准。
- `TIME` 可以驱动旋转，不能直接作为游戏昼夜时间。
- 连续旋转需要可用天空方向与跨面采样能力。单面纹理独立绑定时，仅提供经过验证的旋转方式。
- 保留日月星辰各自的原版绘制路径。

### 6.2 亮度滑块切换天空

[B站案例](https://www.bilibili.com/video/BV1KQCxz1EQz) 表明该交互值得验证。

但我在本次网易 APK 的 uniform 头文件中**没有找到直接名为 `GAMMA` 或 `BRIGHTNESS` 的变量**。

探测方案：

1. 固定游戏时间、天气、视角，分别设置亮度 0%、25%、50%、75%、100%。
2. 将天空 pass 可用的候选变量编码为颜色，记录变化。
3. 与昼夜、天气、视距、菜单开关进行交叉实验，排除伪相关。
4. 只有找到稳定且可区分的信号，才通过阈值区间映射天空预设。
5. 保留亮度原始作用，明确预设切换与亮度调整的耦合。

禁止修改 `ui.material` 或菜单全景使用的 `uv_time_rotate.vertex`。未找到可靠信号时，首发提供导出时选择天空及原生昼夜混合。

### 6.3 Chunk Load Animation

网易原版 `renderchunk.vertex` 已确认存在：

```text
CHUNK_ORIGIN_AND_SCALE
RENDER_CHUNK_FOG_ALPHA
FOG
ALLOW_FADE
```

首先探测 `RENDER_CHUNK_FOG_ALPHA` 是否随每个新加载区块独立、单调变化。

若成立，在非 `AS_ENTITY_RENDERER` 的地形分支中，于世界坐标计算之后、视图投影之前进行位移：

```glsl
float progress = calibratedChunkProgress;
float ease = 1.0 - pow(1.0 - progress, 3.0);
worldPos.y -= height * (1.0 - ease);
```

仅在不会产生地形空洞、暴露遮挡内容或破坏深度关系的条件下启用。优先提供原位置的渐显、色彩过渡效果。

若该变量只是静态雾参数，无法靠全局 `TIME` 推导区块首次出现时间，完整加载动画留在实验区。

---

## 七、无冲突模块化 `.mcpack` 编译器

### 7.1 编译流水线

```text
Preset + User Assets + Target Profile
                 ↓
        Schema / Capability Check
                 ↓
           Module Resolver
                 ↓
       Typed Patch Intermediate Representation
          ┌──────┼────────┐
       GLSL    Material   RP JSON
          └──────┼────────┘
                 ↓
        Validation + Virtual FS
                 ↓
          JSZip → .mcpack
```

核心规则：**模块只能声明修改意图，最终文件统一由编译器生成。**

### 7.2 模块契约

```ts
interface StudioModule {
  id: string
  version: string
  requires: Capability[]
  dependencies: string[]
  patches: Patch[]
  assets: AssetSpec[]
}

type Patch =
  | ShaderHookPatch
  | MaterialPatch
  | EntityPatch
  | AnimationPatch
  | ParticlePatch
  | TexturePatch
```

目标版本独立维护 `netease-3.10-gl` 和 `intl-1.18.12-gl` 两套 profile，记录文件摘要、材质继承关系、可用属性、uniform、纹理槽、宏变体及探针结果。

### 7.3 GLSL 合成

采用**受控模板 + GLSL AST 校验**，保留原版预处理指令，避免使用正则替换 `main()`。

| Hook | 用途 |
|---|---|
| `declarations` | 精度、varying、已验证 uniform |
| `vertex.afterLocalPosition` | 局部几何处理 |
| `vertex.beforeProjection` | 世界空间曲线与动画 |
| `vertex.afterProjection` | 屏幕空间偏移 |
| `fragment.afterBaseSample` | 纹理遮罩 |
| `fragment.beforeOutput` | 描边、Cover、颜色组合 |

- 拓扑排序模块依赖，固定同层顺序。
- 函数和变量统一添加模块命名空间。
- 同一个 shader 最终只能存在一个 `main()`。
- 材质专用 shader 优先分流，避免修改共享 `color.vertex`。
- 冲突写入必须拥有明确组合规则，否则阻止导出。

### 7.4 Material 与 JSON 合成

| 文件 | 合并规则 |
|---|---|
| `ui3D.material` | 按材质 ID、父材质、变体合并 |
| `entity.material` | 保留既有定义，仅调整验证过的目标节点 |
| `sky.material` | 支持原版顶层材质表结构 |
| `player.entity.json` | 按 identifier 合并，保留原版脚本顺序 |
| `scripts.animate` | 追加命名空间动画并去重 |
| `particle_effects` | 按别名合并，重复且不同定义时报错 |
| `manifest.json` | 编译器唯一生成 |

特别处理 `.material` 的 `+defines`、`-defines`、`+states`、`variants`、带注释 JSON 以及数组顺序。

原版素材由用户本地导入或使用自主编写的兼容模板。公开仓库保存自研代码、差异描述和原版文件摘要，不直接打包整套客户端资产。

### 7.5 确定性与验证

- 文件路径统一为 POSIX 格式，检查大小写碰撞、重复路径、非法路径。
- 同一预设、资产摘要、编译器版本及目标 profile 生成相同结果。
- 固定 UUID 派生策略、ZIP 时间戳、文件顺序和压缩参数。
- `manifest.json` 位于 ZIP 根目录，使用 format 2、独立 header/module UUID、`resources` 类型。
- 检查 GLSL 编译与链接、varying 匹配、采样器预算、JSON 引用、动画和纹理可达性。
- 禁止产出 `.material.bin`、行为包、脚本及改变可见性规则的材质补丁。

参考：[Manifest 官方规范](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/addonsreference/packmanifest?view=minecraft-bedrock-stable)、[JSZip 文件参数](https://stuk.github.io/jszip/documentation/api_jszip/file_data.html)。

**无冲突保证范围**为 Studio 内置模块之间。外部资源包若也覆盖同一玩家实体或材质，需要额外的冲突检测，不能承诺任意叠包兼容。

---

## 八、前端与仓库架构

### 8.1 技术栈

| 层 | 选型 |
|---|---|
| 应用 | TypeScript、Vite、React |
| 3D | Three.js、RawShaderMaterial |
| 参数状态 | Zustand + 可撤销命令 |
| 参数验证 | Zod |
| 编译 | TypeScript Web Worker |
| 资源包 | JSZip、IndexedDB |
| 测试 | Vitest、Playwright、GLSL 离线校验 |
| 发布 | GitHub Pages / Cloudflare Pages 静态站 |
| 开源 | GPL-3.0-only |

```text
mcbe-studio/
├── apps/web/                 # 编辑器、预览、导出
├── packages/
│   ├── schema/               # 预设和模块协议
│   ├── compiler/             # 依赖解析、补丁、虚拟文件系统
│   ├── glsl/                 # 公共函数、模板、静态验证
│   ├── preview/              # Three.js 场景与引擎适配
│   ├── assets/               # PNG、图集、天空处理
│   └── modules/
│       ├── selection/
│       ├── fishing/
│       ├── trail/
│       ├── skybox/
│       └── chunk/
├── profiles/                 # 两套客户端兼容配置
├── probes/                   # 最小真机探针生成器
├── fixtures/                 # 自制几何与测试资源
└── docs/                     # 渲染证据、兼容矩阵
```

### 8.2 预览保真

**同一套效果算法，两套运行环境适配。**

```text
Shared GLSL Effect
  ├─ MCBE adapter → legacy GLSL ES + material
  └─ Web adapter  → Three.js attributes + uniforms
```

当前 [Three.js WebGLRenderer](https://threejs.org/docs/pages/WebGLRenderer.html) 使用 WebGL 2，另外建立原生 WebGL 1 校验上下文，专门检查 GLSL ES 1.00 可编译性。

预览应包含：

- 第一人称准星、挖掘进度、第三人称、抛竿和行走循环。
- 石头、半砖、梯子、花、附魔台等标准测试场景。
- FOV、屏幕分辨率、视距、昼夜与天气控制。
- 原版/修改后分屏对比，逐帧暂停。
- 明确展示「真机验证」「算法模拟」「实验功能」三种状态。

禁止预览调用目标客户端不具备的能力后，直接将效果标记为可导出。

### 8.3 预设分享

```text
#p=v1.<base64url(deflate(canonical-json))>
```

预设包含模块版本、目标版本、参数、资产 SHA-256。小型内置素材可直接复现，自定义大图片通过本地 `.mcstudio` 工程包分享。

全部处理在浏览器完成，图片和原版客户端文件无需上传。

---

## 九、黑盒验证计划

### 9.1 编码前提取清单

网易本机 APK 的实际资源根为 `assets/assets/`，不能只搜索 `resource_packs/vanilla/shaders/`。

**A. 全局 `shaders/glsl/`**

```text
selection_box.vertex
uv_selection_overlay.vertex
position.vertex
color.vertex / color.fragment
current_color.fragment
uv.vertex / uv_scale.vertex
texture.fragment / texture_cutout.fragment
texture_ccolor.fragment
sky.vertex / stars.fragment
uv_time_rotate.vertex
renderchunk.vertex / renderchunk.fragment
color_uv.vertex / color_texture.fragment
vertexVersion{Simple,Centroid,CentroidUV}.h
fragmentVersion{Simple,Centroid,CentroidUV}.h
uniformMacro.h / util.h
uniform{World,PerFrame,InterFrame,Shader}Constants.h
uniform{RenderChunk,Entity,Animation}Constants.h
```

递归提取上述文件的所有 `#include` 依赖。

**B. `resource_packs/{vanilla,vanilla_base,vanilla_netease}/`，按实际存在提取**

```text
manifest.json
materials/common.json
materials/fancy.json / sad.json / rngl.json
materials/ui3D.material / ui.material
materials/entity.material / particles.material
materials/sky.material / terrain.material
entity/player.entity.json
entity/fishing_hook.entity.json
models/entity/humanoid.custom.geo.json
models/entity/fishing_hook.geo.json
animations/player*.json
animation_controllers/player.animation_controllers.json
render_controllers/player.render_controllers.json
render_controllers/fishing_hook.render_controllers.json
particles/{basic_smoke,mobflame,conduit,fish_hook}.json
textures/environment/destroy_stage_0..9.png
textures/entity/fishhook.png
textures/items/fishing_rod_{cast,uncast}.png
textures/blocks/{stone,ladder,flower_dandelion,enchanting_table_top}.png
textures/{terrain_texture,textures_list,flipbook_textures}.json
```

额外提取网易 `vanilla_netease/shaders/glsl/` 下的 `netease_renderchunk.*`、`renderchunk_micro_block.*`、`renderchunk_water_*` 和相关头文件。

本机基线 `ui3D.material` SHA-256 前缀为 `a435c5c08a509116`，网易玩家文件为 `d1d5bc83324ddd9a`。

国际版独立提取同类文件及其版本化 vanilla 资源层，逐项建立差异表。未找到的路径记录为缺失。

### 9.2 第一个最小探针 `StudioProbe-01.mcpack`

只做渲染路径辨识，不包含完整产品效果。

```text
manifest.json
materials/
  ui3D.material
  entity.material
  sky.material
shaders/glsl/
  studio_probe.vertex
  studio_probe.fragment
  studio_probe_uv.vertex
  studio_probe_uv.fragment
```

基于各自原版材质生成最小补丁，保留原本顶点声明、深度、混合、宏和骨骼分支。

| 探测对象 | 可观察标记 | 需要确认 |
|---|---|---|
| GLSL 方言 | `__VERSION__` 分支输出不同颜色 | 100 / 300 与预处理流程 |
| `selection_box` | 洋红色 | 哪种选中设置调用原生线 |
| `selection_overlay*` | UV 红绿渐变 | 面范围、透明物体、坐标连续性 |
| `cracks_overlay*` | 保持原版 | Cover 与挖掘是否独立 |
| `entity_flat_color_line` | 青色 | 是否命中鱼线及其他线条 |
| `skyplane` | 蓝色标记 | 是否命中世界天空 |
| `cubemap` | 六面编号测试图 | 贴图路径、方向、采样方式 |
| uniform | RGB 编码候选数值 | 时间、雾色和亮度关联 |

同一探针源码支持一次只启用一个诊断通道，避免多个标记互相影响。区块和粒子分别作为后续独立探针。

### 9.3 真机验收矩阵

| 测试 | 通过条件 |
|---|---|
| 两个客户端导入 | 原版客户端直接加载，无额外安装包修改 |
| 选中 | 近远距离稳定，异形无明显穿插和闪烁 |
| 挖掘 | 十阶段裂纹可见，停止挖掘正确恢复 |
| 鱼线 | 第一、第三人称及多人收放竿端点稳定 |
| 轨迹 | 停步停止生成、历史自然消失、无实体残留 |
| 天空 | 昼夜正确、无明显接缝、菜单和 HUD 正常 |
| 模块组合 | 四模块全部 16 种开关组合完成构建检查 |
| 性能 | 固定场景同设备 A/B 测量帧时间及 P95 |

着色标记可以确定材质覆盖和部分属性语义。精确的 draw mode、顶点数量及拓扑，仍需在允许图形调试的测试环境中观察实际绘制调用。无法取得时保持 `UNKNOWN`。

---

## 十、推荐实施顺序

| 阶段 | 交付物 | 进入下一阶段条件 |
|---|---|---|
| P0 | 两端原版基线、探针、能力矩阵 | 明确选中、鱼线、天空可行路径 |
| P1 | 编译器骨架、3D 测试场景、选中 MVP | 导出的选中包真机正确 |
| P2 | Cover、异形、图片、行走轨迹 | 多模块共存且裂纹正常 |
| P3 | 天空与已验证的鱼线方案 | 双端分别通过验收 |
| P4 | 预设分享、组合回归、开源发布 | 可复现构建、兼容报告完整 |
| V2 | 区块动画、立体轨迹、复杂天空 | 对应引擎能力已证实 |

**最终建议：第一件事做 `StudioProbe-01`，第二件事做 Block Selection Pro 的浏览器与真机闭环。** 这两步将决定其余模块的实际技术上限。

本次已完成调研摘要核对、网易 APK 静态检查和架构设计。尚未生成或运行探针，也未完成国际版原包与真机验证。上述鱼线加粗、亮度切换、图片绑定和异形精确描边均保留明确的验证条件。
