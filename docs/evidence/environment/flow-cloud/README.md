# 气流流线 + 云层升级：CPU 镜像预览（非 WebGL 截图）

本目录的 PNG **不是浏览器/WebGL 截图**，而是 2026-12-31 晚在没有可启动的无头浏览器时，
用 Node 端 JavaScript 逐像素镜像新 shader 数学后生成的预览图，用于核对形态与观感：

| 文件 | 场景（preview 等价参数） | 说明 |
|---|---|---|
| `cpu-mirror-clouds-chase.png` | `chase`：alt 900 m、210 m/s、太阳 26°、turb 0.3、high 档、相机 (0,16,62) 看前 30 m | 仅云层 + 天空渐变（无地形/机体/云影贴图） |
| `cpu-mirror-clouds-cirrus.png` | `cirrus`：alt 9900 m、260 m/s、太阳 14°、turb 0.2、high 档、相机 (0,30,130) 看前 500 m | 高空卷云/高积云视角（无地形） |
| `cpu-mirror-airflow-chase.png` | 同 `chase`、turb 0.3、high（1600 条） | 气流流线带：两束浅青白翼尖涡 + 层流青线 + 少量琥珀尾流；仅天空背景（无云/地形/机体） |
| `cpu-mirror-airflow-turb0.png` | 同 `chase`、turb 0（1600 条） | 零湍流：纯层流 + 翼尖涡，无琥珀色 |
| `cpu-mirror-airflow-low-turb08.png` | 同 `chase`、turb 0.8、low 档（400 条） | 高湍流：流线摆动更大、更多琥珀色紊流示踪；仍保留翼尖涡 |

## 生成方式（临时脚本，未入库，位于被忽略的 `.workbuddy/`）
- `extract-cloud.mjs`：用真实 `createEnvironment` 在 Node 中构建场景，导出每层 billboard 的实例（缩放/平移/seed/puff/density）、uniform、相机视图矩阵；气流导出 `aSeed/aKind` 与 uniform。
- `render-clouds.mjs`：按真实绘制顺序（high→mid→low、层内远→近）做透视 billboard 光栅化；逐像素移植 `CLOUD_VERTEX/FRAGMENT`（含 `envHash12/envNoise2/envFbm3`、噪声侵蚀、边界淡出、弦长自阴影、环境/太阳/银边/雾/距离细节衰减），再经 ACESFilmic + sRGB 合成。
- `render-airflow.mjs`：移植 `airflowCenter` 解析流场（层流/涡丝/紊流三种 `aKind`），对每条流线 64 段采样、按视角宽度画软边粗线并用与 shader 相同的配色/脉冲/透明度规则混合；用 CPU 线段光栅避免把同一像素多次累加。
- 与真实渲染的差异：天空未含太阳盘/暮光带/星点；地面为简化渐变；无地形遮挡、无云影贴图、无 PBR/阴影/FXAA；云与气流是分开的两张图（真实运行时同一画面叠加）；线条盖在机体透明件的排序等未覆盖。推导为双精度 JS 而非 GPU float32，颜色混合在近似输出空间。

## 真实 WebGL 验证状态
- 新 shader 已用 `glslang`（`@webgpu/glslang` 0.0.15，`--version 310 es` + Vulkan uniform block 包装）离线编译通过：`cloud.vert / cloud.frag / airflow.vert / airflow.frag` 全部 OK。
- 本机 `msedge.exe --headless=new` 仍以 `0x80000003` 退出（沙箱命名管道受限），无法在真实 WebGL2 驱动中编译/截图；CUA 启动 Edge 的授权请求超时，未继续重试。
- 因此**本轮没有任何真实 WebGL2 截图或 GPU 帧时间**；上面的图只用于形态核对。请在可启动浏览器的环境执行 `npm run dev` 后查看 `/env/preview.html`（或运行 `npx playwright test`）做最终视觉验收。
