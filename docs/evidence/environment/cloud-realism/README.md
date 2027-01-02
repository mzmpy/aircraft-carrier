# 云层渲染升级：CPU 镜像预览（非 WebGL 截图）

本目录的 PNG **不是浏览器 / WebGL 截图**。本机仍无法启动无头浏览器（Edge `0x80000003`），这些图是
2027-01-01 用 Node 逐像素镜像新版 `CLOUD_VERTEX` / `CLOUD_FRAGMENT` 数学生成的形态/观感核对图：
场景实例、uniform、相机视图矩阵都由真实 `createEnvironment`（high 档、seed 20251028）导出，
再按真实绘制顺序（high → mid → low，层内远→近）做 billboard 光栅化与 NormalBlending。

| 文件 | 场景（preview 等价参数） | 说明 |
|---|---|---|
| `cpu-mirror-cloud-far.png` | `cloudfar`：alt 1500 m、90 m/s、太阳 20°、turb 0.2、FOV 52、high 档 | 远处整片云场：低层积云（起伏云顶 + 蓝灰云底）、中层高积云片、远处卷云丝；轮廓由**物种包络 + 3D 噪声**雕出而不是单张面片 |
| `cpu-mirror-cloud-near.png` | `cloudnear`：近距一个低层积云团（`cloudnear` 定位逻辑）、alt 2050 m、太阳 32°、FOV 58、high 档 | 近距离观察：不再是竖向“帘幕/柱子”，可见圆润云瓣、迎光白顶与背光蓝灰面 |
| `cpu-mirror-cloud-near-zoom.png` | 同上，FOV 26 长焦近景 | 近景细节：3D 等距云瓣、近距额外细节八度、billow 法线起伏；云底平切 + 不规则边缘 |
| `cpu-mirror-cloud-chase.png` | `chase`：alt 900 m、210 m/s、太阳 26°、turb 0.3、FOV 50 | 低空追尾视角：云顶受光、底部阴影、云种（平积云 / 浓积云塔 / 层积云带）形态差异 |
| `cpu-mirror-cloud-cirrus.png` | 以 `cirrus-fibratus` 簇为锚点、从下方 2.6 km / 9 km 外仰视，太阳 16°、t=30 s、FOV 52 | 高层卷云：风拉伸纤维带（另含 `uncinus` 钩状波动、`spissatus` 密片的物种逻辑） |
| `cpu-mirror-cloud-twilight.png` | `twilight`：alt 3500 m、230 m/s、太阳 **−1.5°**、FOV 48 | 日落/暮光云层：太阳刚落到地平线下时云底/云侧被暖色余晖照亮（underglow），而不是暗成一团剪影 |
| `cpu-mirror-cloud-mid.png` | 以中层 `altocumulus-stratiformis` 簇为锚点，相机在 5680 m 贴近中层高度看 3.2 km 外的簇，太阳 25°、FOV 55 | 中层高积云：云团被碎成带真实空隙的小云块（patchwork cloudlets），不再是光滑的薄圆盘/平板；近处巨卡淡出，远处卷云为柔和云丝 |
| `cpu-mirror-cloud-species.png` | 6 格拼图（每格 512×320，3 列 × 2 行） | ① humilis 平积云 ② congestus 浓积云塔 ③ stratiformis 层积云带 ④ altocumulus floccus 碎高积云 ⑤ altocumulus lenticularis 荚状高积云（平滑透镜叠层） ⑥ cirrus uncinus 钩卷云（波状纤维带） |

## 与真实渲染的差异
- 天空背景为简化的渐变近似（未含太阳盘/暮光带/星点）；无地形、海面、机体遮挡、云影贴图、PBR/阴影/FXAA。
- 双精度 JS 逐像素求值、在近似 sRGB 输出空间混合；GPU 为 float32 + 硬件纹理/导数（`dFdx/dFdy` footprint 在镜像中用解析像素导数等价实现）。
- 无 GPU 帧时间 / 显存 / 真实 WebGL2 编译日志。离线 `glslang` 编译（`--version 310 es`、Vulkan uniform block 包装）已通过：`cloud.vert` / `cloud.frag` / `airflow.vert` / `airflow.frag` 全部 OK，但这只是语法/类型验证。
- 最终视觉验收请在可启动浏览器的环境执行 `npm run dev` 后查看 `/env/preview.html`（或 `npx playwright test`）。

## 生成方式（临时脚本，未入库，位于被忽略的 `.workbuddy/`）
- `extract-cloud.ts`（esbuild 打包为 `extract-cloud.mjs`）：用真实 `createEnvironment` 构建场景，导出每层 billboard 的缩放/平移/seed/puff/density/**cluster/thick/form/species** 与全部 uniform、视图矩阵。
- `render-clouds3.mjs`：逐像素移植新 `CLOUD_VERTEX` / `CLOUD_FRAGMENT`（3D 值噪声及解析梯度、物种坐标/法线、云底、billow、定向光学厚度、多次散射、银边、大气透视/入云白化），经 ACESFilmic + sRGB 合成。
- `sheet.mjs`：把 6 个物种近景拼成 `cpu-mirror-cloud-species.png`。
- 旧版（2026-12-31）CPU 镜像对照图保留在 `docs/evidence/environment/flow-cloud/`。
