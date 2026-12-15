# mcbe-shader-studio · P0

本阶段面向网易 Android **3.10.5.301327** 的 OpenGL ES 路径。交付物为[静态基线索引](profiles/netease-3.10-gl/profile.json)和可本地生成的 [StudioProbe-01.mcpack](probes/dist/StudioProbe-01.mcpack)。真机测量步骤见[截图清单](docs/probe-01-checklist.md)，设计依据见[架构计划第九节](docs/architecture-plan.md#九黑盒验证计划)。

## 从本地基线生成

需要 Python 3.10+，使用标准库。准备自有的解包目录，根下有原始 `_baseline_manifest.json`、`resource_packs/`、`shaders/`。基线目录放在仓库外。两条构建命令均先校验固定的清单 SHA-256 及清单中 449 个文件的大小和 SHA-256。清单重新排版也会被判为不匹配。

```sh
export MCBE_BASELINE=/wuxie/tmp/mcbe-baseline-netease-3.10.5
python3 profiles/extract_profile.py --baseline "$MCBE_BASELINE" --out profiles/netease-3.10-gl/profile.json
python3 probes/build_probe_01.py --baseline "$MCBE_BASELINE" --out probes/dist/StudioProbe-01.mcpack
python3 -m unittest discover -s probes -v
```

测试在临时目录构建两次并比较全部字节。若 PATH 中有 `glslangValidator` 或 `glslang`，还会实际编译、链接 GLSL ES 100/300，覆盖骨骼、MSAA、雾和渐变宏组合。缺少编译器时该项显示 skipped，仍执行静态检查。网易骨架分支仅测试与原生顶点输出匹配的 UV 接口。ZIP 采用固定 UUID、时间、权限、路径顺序和 DEFLATE 参数。比较散列时使用相同的 Python 和 zlib 环境。

## 索引与资源包边界

- `files` 按相对路径记录摘要和大小。`materials` 按文件保留三层材质的父子关系和探针相关接口。`shaders` 记录直接 include、跨条件分支的宏、属性、uniform 和数组长度。`player_entities` 记录脚本挂点和数量。索引不推定运行时的覆盖次序、宏开启情况或 uniform 取值。
- 根目录只有 [format 2 清单](https://learn.microsoft.com/en-us/minecraft/creator/reference/content/addonsreference/packmanifest?view=minecraft-bedrock-stable)。五个[子包](https://learn.microsoft.com/en-us/minecraft/creator/documents/buildingsubpacks?view=minecraft-bedrock-stable)分别登记自身材质。按基线 `common/sad/fancy` 及网易 `rngl` 索引选择条目。客户端能否逐项叠加、是否允许切换和覆盖均待实测。
- 包内材质的 `shaders/<文件>` 对应各子包的 `shaders/glsl/<文件>`。安卓探针省略 VR 几何阶段。选中根节点展开共享父材质，避免重定义裂纹的父节点。网易骨架选中仅替换片元，依赖客户端的 `entity_for_skeleton` 父材质。地形仅展开 `terrain_opaque`，合入网易的 FOG 定义和原版深度配置。
- 图集、光照等 `TEXTURE_n` 由客户端绑定。天空盒路径是[架构计划 §6.1](docs/architecture-plan.md#61-昼夜双天空)的候选约定。六面图由代码绘制。无 UI、玩家实体、模型或原版贴图覆盖，无行为包。

## 许可

本仓库自研代码按 [GPL-3.0-only](LICENSE) 发布。原版资源权利归各自权利人。请勿提交客户端文件、完整原版材质或着色器转储。生成包包含基于本地输入的最小材质补丁，仅用于本地验证，`probes/dist/` 已忽略。
