# RANGE-02 · J-36 飞行试验记录台（非官方重建）

**Three.js + React + TypeScript 的 P2 构型 6-DOF 飞行演示 / 交互式飞行试验台**

一个可交互的「靶场遥测记录纸台」：把程序化 J-36 P2 外形、120 Hz 六自由度飞行动力学、ISA 大气、分层云/地形/风场、可交互相机、实时 HUD 与三通道示波纸带放进同一个运行循环。项目把**公开证据**（影像可见外形与开源报道）、**明确标注的仿真假设**（SIM）和**未验证项**分开呈现，而不是把仿真数字包装成实机性能。

**🔗 在线演示（GitHub Pages）**：<https://mzmpy.github.io/aircraft-carrier/>

> **2027-01-01 更新（云层渲染升级，当前源码状态）**
> - 云体雕刻从带剪切的 2D 噪声改为**真 3D 值噪声 + 解析梯度**，彻底去掉近景的竖向“帘幕/柱子”和斜向刷痕；轮廓由**每簇共享的云种包络**融合圆瓣云片雕出，不再是一张张独立椭圆。
> - **云种形态各异**：低层 humilis / mediocris / congestus（顺风倾斜高塔）/ stratiformis（沿风拉长层积云带）；中层 stratiformis / floccus / lenticularis（平滑荚状透镜）；高层 fibratus / uncinus（波状钩卷云）/ spissatus；由簇哈希 + 大尺度天气带确定性选择，解析入云密度与渲染同形。
> - **远近自适应**：近景 `nearFadeMeters` [1350,950,680] → [240,280,360] 不再提前消失，新增近距细节八度与 3D billow floret 法线；远景细节随距离柔化；受光/背光用**定向光学厚度 + 锐化 wrap + 蓝灰云底**强化体积感（近景云区亮度标准差约 14→30）。
> - **第二轮细化**：按包络边缘加权的侵蚀让轮廓更絮状自然；厚云芯水路径更深；日落/暮光太阳贴地平线时云底/云侧受暖色余晖照亮（不再暗成剪影），远处卷云渐隐；同时把细节噪声改为无梯度 3D 值噪声、远处跳过 billow 第二八度以降低着色成本。详见 [environment-notes.md §15.5](docs/environment-notes.md)。
> - **修复直线分界**：billow 第二八度距离阈值改为 0.25–0.45 平滑淡入（消除约 15.5 km 处的云片明暗分界）；高层卷云加入高度方向纤维/垂直噪声并在掠射角淡出（消除同高度/远地平线处薄云被压成笔直横线）；层积云带/高积云等“薄饼”云种加厚并加垂直域扭曲（消除低于云层斜看时平板边缘压成的笔直分界线）。见 [§15.6–§15.7](docs/environment-notes.md)。
> - **中层高积云重做（§15.8）**：高积云由光滑平盘改为碎块状 patchwork（新增 ~1 km 级 clump/gaps 切分、边缘柔化、细节保留到 36 km、物种概率改为 54% stratiformis / 36% floccus / 10% lenticularis、中层 12 片更小云瓣）；近处巨幅云片平滑淡出；卷云加厚并加强低仰角/远距渐隐，消除细白线残留。
> - **近景云体凝聚化（§15.9）**：低层云瓣改为 22 片 × 更小尺寸、splat 平台加宽、包络对比重映射清除游离碎屑、边缘高频侵蚀减弱、billow 法线与 crevice 明暗柔化、云内环境光下限抬高——近看不再是“棉花球/气泡 + 白色碎点”，而是连贯的花椰菜状云体（CPU 镜像 2× 近景验证；near-zoom 亮度 mean≈187 / std≈32）。
> - 详见 [environment-notes.md §15](docs/environment-notes.md) 与 [CPU 镜像预览（非 WebGL 截图）](docs/evidence/environment/cloud-realism/README.md)。验证：`tsc --noEmit`、`npm run build`、`vitest run` **45 files / 336 tests passed**、glslang 离线编译 OK；本机仍无真实 WebGL2 截图/GPU 帧时间。

> **2026-12-31 晚更新**
> - 气流示踪重写为**连续流线带**（层流流线 + 双侧翼尖涡丝 + 尾流紊流示踪，湍流越强摆动/琥珀色越明显）；云层重写为**更多更小云瓣**（每簇 14/9/5）+ 无硬切边的体积感着色。详见 [environment-notes.md §14](docs/environment-notes.md) 与 [CPU 镜像预览说明](docs/evidence/environment/flow-cloud/README.md)。
> - 修复高速时手动 SAS 的俯仰振荡/上下摇动：改为载荷因数→俯仰角速度→杆量级联 + 外环增益随动压/速度调度（覆盖到 420 m/s 以上与默认湍流；[flight-model.md §8.3](docs/flight-model.md)）。
> - **高马赫 WHAT-IF（M7）**：按“最高速度可达 7 马赫”增补组合循环增推假设（M1.9 以上渐入、M6.85 以上渐出；M≤1.9 逐位不变），满加力在 14–16 km 可加速到约 **M7.0**（软上限随高度 M7.0–7.3）；`mach-high` 告警门限改为 M7.0。这是 SIM WHAT-IF，不是 J-36 实测/公开能力（[flight-model.md §8.5](docs/flight-model.md)）。
> - 键盘细杆量：按住 `Shift` 再按姿态键 = **0.2 小杆量**（`Shift+S/↓` 拉杆抬头、`Shift+W/↑` 推杆低头、`Shift+A/D` 滚转），普通键仍为满杆 ±1，帮助面板已同步。
> - 本轮验证：`tsc --noEmit` exit 0、`vite build` exit 0、`vitest run` **44 files / 333 tests passed**、新 shader 通过 glslang 离线编译。本机无法启动无头浏览器（Edge `0x80000003`），**无本轮真实 WebGL2 截图 / GPU 帧时间**（见 §14.4）；下方 t16 评审与旧测试数字为历史记录。

| 最终状态（t16 独立评审） | 证据 |
|---|---|
| **verdict: PASS** — 49 项可验证 Must：30 PASS / 19 PARTIAL（仅浏览器专属子判据）/ **0 FAIL**；3 项 Should 全部 PASS | [review-report.md](docs/review-report.md) · [final-report.md](docs/final-report.md) |
| 全量测试 **40 files / 315 tests passed**（`tests/ui` 16 / 115；含 QA 独立套件） | [evidence/integration/TEST_RESULTS.md](docs/evidence/integration/TEST_RESULTS.md) |
| 生产构建 exit 0；`npx playwright test --list` 8 tests / 6 files | [release-notes.md](docs/release-notes.md) · [evidence/final/README.md](docs/evidence/final/README.md) |
| **浏览器视觉/E2E：本沙箱仍 UNVERIFIED**（无最终 WebGL 截图、无真实 FPS；8 条 E2E 未执行） | [evidence/integration/CAPTURE_BLOCKED.md](docs/evidence/integration/CAPTURE_BLOCKED.md) |

---

## 先读：范围、命名与诚实边界

- **「J-36」为媒体惯称的非官方称谓**，未获任何政府或厂商确认；本作品与相关机构、厂商无关联，也未被其认可。当前公开原型只有外形/布局证据；模型为 **P2 构型（2025-10 公开影像）的非官方程序化重建**，不提供 P1 三维切换，也没有 P1 的尾槽/串列轮/caret 混入。
- **所有飞行性能、推力、气动导数、惯量、TVC 律与机动结果均为 SIM 仿真假设**（见 `SA-01..SA-20`、[flight-model.md](docs/flight-model.md)），不是 J-36 实测；超巡、升限、过载、航程、RCS 等无公开实测值，不应当作事实引用。M1/M2/M5 等徽标写明 C/D 级证据，**M4 三处明确写 WHAT-IF**；只有 M6「开裂式减速进场」的行为有公开影像支持，参数仍是仿真。
- 公开尺寸互相冲突（卫星估计 65/62 ft vs ≥70 ft vs 约 91 ft）。默认 `span=19.812 m / length=18.898 m` 是 blockout 编辑选择；界面用三说比例尺冲突图与 ±5–8% 判断区间呈现，不假装官方精确值。
- **当前交付的视觉验证边界**：DSH Windows 沙箱无法启动浏览器（`npx playwright test` → `Error: spawn EPERM`；Edge/Chrome headless 的 Mojo 命名管道被拒；CUA 审批不可用/超时）。因此 **没有最终 WebGL 截图、没有真实 GPU FPS/渲染器计数、没有执行浏览器 E2E**。仓库里的 12 张 PNG 是 **CPU 软件光栅的真实几何渲染图（t12 时点，非浏览器截图、也不含环境/HUD）**。可运行源码、jsdom 集成测试、单测、QA 物理/诚实性测试和 t16 独立评审是本轮可验证的证据。

## 关键视觉证据 — 12 张 CPU 几何渲染图（不是浏览器截图）

以下图片由 `tools/model-preview/render-software.mjs` 的确定性 CPU z-buffer + PCF 软件光栅器，对真实 Three.js 场景几何渲染；**不是浏览器 WebGL 截图**，也不含程序化天空/地形/云、HUD 或交互界面。它们用于对照公开影像的可见外形特征（无尾大三角、三喷口、DSI、尾缘舵面与起落架），**不**能证明最终运行时 WebGL 视觉、FPS 或响应式像素。

| 视图 | 预览 | 文件 |
|---|---|---|
| 俯视 / 改型三角与三喷口 | ![top](docs/evidence/model/top.png) | [top.png](docs/evidence/model/top.png) |
| 后 3/4 / 三喷口与开裂尾缘 | ![rear-quarter](docs/evidence/model/rear-quarter.png) | [rear-quarter.png](docs/evidence/model/rear-quarter.png) |
| 座舱盖特写（t12 修复后） | ![canopy-closeup](docs/evidence/model/canopy-closeup.png) | [canopy-closeup.png](docs/evidence/model/canopy-closeup.png) |
| M6 减速板构型 | ![m6-airbrake](docs/evidence/model/m6-airbrake.png) | [m6-airbrake.png](docs/evidence/model/m6-airbrake.png) |

其余 8 张（同一 CPU 渲染批次，均可点击查看）：[front.png](docs/evidence/model/front.png) · [front-quarter.png](docs/evidence/model/front-quarter.png) · [rear.png](docs/evidence/model/rear.png) · [side.png](docs/evidence/model/side.png) · [underside.png](docs/evidence/model/underside.png) · [canopy-open.png](docs/evidence/model/canopy-open.png) · [nozzle-closeup.png](docs/evidence/model/nozzle-closeup.png) · [gear-closeup.png](docs/evidence/model/gear-closeup.png)。

渲染统计与来源：[software-render-manifest.json](docs/evidence/model/software-render-manifest.json)、[render-stats.json](docs/evidence/model/render-stats.json)、[model-notes.md](docs/model-notes.md)。High 档 118,318 tris / 71 draw estimate，Medium 50,524 / 67，Low 17,112 / 42（模型 lane 实测，不含环境与阴影 pass）。

## 一分钟功能导览

- **Opening Attract**：真实 6-DOF 引擎的闭环自驾巡航；四段电影机位（地面长焦 → 尾后 3/4 → 云上侧影 → 俯视改型三角，共 48 s），可 `跳过运镜` 切追尾，不重置飞行。
- **Maneuver Lab M1–M6**：选卡、开始/暂停/复位/中止；阶段、进度、HUD、纸带都由同一 SimEngine 的 `FlightState` 与真实 `ManeuverRunState` 驱动。M4 三处 WHAT-IF；M3 物理研究提示；M6 为唯一 A 级影像支持行为。
- **Assisted Manual**：键盘（W/S/A/D/Q/E、油门、加力/减速板/起落架）或触控摇杆/油门；引擎提供 SAS、姿态辅助、自动协调与包线保护；输入只产生 `ControlInput`，没有位姿覆写。
- **Airframe Inspection**：24 部件清单 + 16 个真实投影热点 + 画布 raycast 拾取；5 组可聚焦 range 滑杆（左右减速板、左右升降副翼、中央组）、起落架、座舱盖、TVC 覆盖与预设；选择时 App 层叠加琥珀色高亮 + 轮廓，退出/取消清理；Evidence Lens 着色与恢复。
- **Environment / Quality**：7 种可切换天气预设（晴朗、多云、阴天、雾、降雨、降雪、雷暴）联动天空、云量、雾、降水、闪电、积雪与风场；云、云影、气流开关，太阳高度、风、湍流；high/medium/low 档位；自适应画质用真实帧时间 **3.0 s 滑窗、p75 > 24 ms、≥8 s 冷却**（`hidden` 与 `autoLoop=false` 时段不入窗）。
- **RANGE-02 台架 UI**：本地 Chakra Petch / Sometype Mono / Noto Sans SC、深碳/骨白/琥珀/氧化青、切角面板、刻度与 SIM 斜纹。桌面 1440×900、平板 768–1023（232 px 可折叠遥测胶囊 + 112 px 横向卡片条 + 曲线 tab）、手机 390/360。
- **Telemetry / Strip / CSV**：HUD 20 Hz 节流读同一 FlightState；纸带 60 s 仿真时间窗，三轨可把第三轨切 Mach/高度并显示每轨当前值与单位；CSV 从同一遥测环形缓冲导出。
- **Sources / Help / Settings / Glossary**：15 条来源（访问日期 2026-12-29）、P1/P2 只读对照、三说尺寸冲突、禁止声称清单、尺寸编辑区间、术语 popover（AoA、β、n_z、TAS、Mach、AGL/MSL、TVC、DSI、SAT）。
- **异常与恢复**：WebGL2 不可用/上下文丢失/构建失败/着色器失败/数值非有限都有可读面板；`retry-boot`（必要时 reload）、`retry-quality`、`reset flight` 与 `dispose` 生命周期已接线；无 WebGL 权限时仍可开来源资料。

## 快速开始（在本仓库根目录执行）

环境：**Node ≥22.12.0、npm ≥10**（本工作区实测 Node v22.20.0 / npm 10.9.3；Windows）。所有字体、模型、贴图均在本地，不下载外部运行时资源。

```powershell
npm ci                      # 按 package-lock.json 可复现安装（等同首次 npm install）
npm run dev                 # Vite 开发服：默认 http://127.0.0.1:5173/
npm run build               # tsc --noEmit && vite build → dist/
npm run preview             # 预览 dist/：默认 http://127.0.0.1:4173/
npm run typecheck           # tsc --noEmit（build 内也会执行）
npx vitest run              # 全部单测/集成/QA：见下方验证结果
npx playwright test --list  # 列出 8 条 E2E（6 文件），不需要启动浏览器
```

**E2E（需要可用浏览器进程/授权；本沙箱被阻止）**：

```powershell
npx playwright install chromium   # 或使用系统 Chrome/Edge 的 channel
npx playwright test               # 配置自动启动 127.0.0.1:4173 dev server；8 tests
# 或 npm run test:e2e（先 build）；npm run test:all（build + vitest + playwright）
```

当前沙箱中运行 `npx playwright test` 的实际结果是 `exit 1: Error: spawn EPERM`（Mojo 命名管道/审批被拒）；`--list` 已成功。授权终端补拍/复现步骤见 [evidence/integration/CAPTURE_BLOCKED.md](docs/evidence/integration/CAPTURE_BLOCKED.md) 与 [release-notes.md](docs/release-notes.md)。

### 最终验证结果（t11 最终交付，当前树）

| 命令 | exit | 结果 |
|---|---|---|
| `npm run build` | 0 | `tsc --noEmit` + vite build；产物哈希/大小见 [release-notes.md](docs/release-notes.md)；仅 Vite >500 kB 体积提示 |
| `npx vitest run` | 0 | **40 files / 315 tests passed**（`tests/ui` 16/115；含 t9 QA 套件、t13/t15 修复回归） |
| `npx playwright test --list` | 0 | **8 tests / 6 files**：boot-attract、maneuver-lab、manual-flight、inspection、environment-sheets、mobile（含 390/360 header boundingBox） |
| `npx playwright test` | 1（阻塞） | `Error: spawn EPERM`；**未运行、未声称通过**；无最终浏览器截图 |

完整实测记录、构建产物大小与链接校验：[docs/evidence/final/README.md](docs/evidence/final/README.md) · [final-results.json](docs/evidence/final/final-results.json)。

### 部署（GitHub Pages）

推送到 `main` 会触发 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)：`npm ci` → `npm run build`（`VITE_BASE_PATH=/aircraft-carrier/`）→ 上传 `dist/` → `actions/deploy-pages` 发布。线上地址：<https://mzmpy.github.io/aircraft-carrier/>。本地 `npm run dev` / `npm run build` 未设置该变量时仍使用 `base: '/'`。

## 操作与交互

| 范围 | 输入 | 行为 |
|---|---|---|
| 舞台聚焦 | `W/S` 或 `↑/↓` | 推杆低头 / 拉杆抬头（满杆 ±1）；有效杆量先切到 assisted manual，再送 `ControlInput` 物理管线 |
| 舞台聚焦 | `Shift+W/S`（或 `Shift+↑/↓`）、`Shift+A/D` | **小杆量 0.2（20%）**：推/拉或左/右滚，按住保持；SAS 下 pitch 0.2 = 目标过载 1.5 g。触控摇杆拖到 20% 等效 |
| 舞台聚焦 | `A/D` 或 `←/→`；`Q/E` | 左/右滚；左/右偏航 |
| 全局（非文本/下拉/可编辑；抽屉打开时不接管） | `=`/`PageUp`；`-`/`PageDown` | 油门 ±0.45/s（按住），clamp 0–1 |
| 全局 | `X` / `B` / `G` | 加力 / 减速板 / 起落架命令切换（加力仍受 85% MIL 门限） |
| 全局 | `P` / `R` | 暂停继续（inspect 忽略 P）；R：maneuver → RESET，否则回 attract |
| 全局 | `C` / `L` / `M` / `O` | 循环机位（cinematic→chase→flyby→orbit→nose）；Evidence Lens；手动接管；气流示踪 |
| 全局 | `H`/`?`、`Esc` | 帮助开关（compact/tablet 的术语在状态菜单里）；Sheet/术语优先关最上层；无弹层且机动 running/paused 时 Esc 中止并改出（`recover=true`） |
| 聚焦/触控 | 滑杆、按钮、热点、抽屉、摇杆 | 全部可 Tab/Enter/Space/方向键操作；危险/暂停/成功状态有 aria；触控目标 ≥44 px |
| Orbit | 空白舞台拖动/滚轮、camera nudge | 检视模式绕选中部件；防穿机体 + 地形净空；可见区 view offset 适配面板 |
| 暂开壳层预览（开发用） | `?shell=1` | 只挂 stub 端口、保持 `--`，不是实装飞行；正常入口没有 SHELL PREVIEW 占位 |

## 项目结构

```
README.md                     # 本入口
index.html                    # Vite 入口（#root）
src/main.tsx                  # 生产 auto-mount → mountFlightExperience（?shell=1 → preview）
src/app/                      # orchestrator / store / controller / loop / qualityController / inputManager / cameraRig / testHooks / ports / preferences / telemetryBuffer / RuntimeApp.tsx
src/sim/                      # SimEngine 6-DOF、ISA、气动/推进、控制分配、M1–M6 控制器、guidance、safety
src/model/                    # P2 程序化机体、枢轴、喷口、起落架、材质、LOD、Evidence Lens、dispose
src/environment/              # 昼夜天空/PMREM、4 环地形/海面、三层实例云/云影、shared-wind 气流
src/shared/                   # 冻结合同常量/类型、math、PRNG、terrain、wind、interpolate
src/ui/                       # AppShell + 遥测/机动/检视/环境/设置/来源/帮助/HUD/纸带/热点/Glossary
src/styles/                   # tokens / fonts / app / hud / responsive（含 tablet/compact）
tests/{smoke,sim,model,env,ui,qa}/ # 单测、合约与模块边界、jsdom 集成、QA 物理/诚实性套件
e2e/                          # 8 条 Playwright 旅程（含 mobile 390×844 与 header 390/360 断言）；沙箱未执行
docs/                         # 需求/架构/合同/研究底稿/lane 说明/评审/QA/交付索引/最终报告/发布说明
docs/evidence/                # 12 CPU 模型渲染、环境/集成/QA 证据、capture blocker、final 索引
tools/model-preview/          # CPU 软件光栅渲染与（授权后可用的）WebGL/CDP 截图脚本
playwright.config.ts / vite.config.ts / vitest.config.ts / tsconfig.json
```

## 方法：从公开证据到可运行物理

1. **研究**：15 条公开来源（The War Zone、Air & Space Forces、Defense News、Naval News 等；访问 2026-12-29）→ [j36-source-dossier.md](docs/research/j36-source-dossier.md)。每条按 A（影像事实）/B（可信报道/卫星估计）/C（推断）/D（猜测）标注；不可得页面或未目视照片的限制如实记录。模型/UI 的 24 部件 evidence provenance 和 6 机动徽标直接来自这些等级。
2. **物理**：真实方程（刚体 6-DOF、四元数、RK4、ISA、力/力矩、标准重力）配上 SIM 参数（`SA-01..20`）；控制只产生 `ControlInput`，经作动器限速/混控后积分，没有位姿覆写；QAs 检查能量因果（滑翔/减速板/推力减半）、确定性、暂停冻结、30/60/144 Hz 跨帧率、地面约束。详见 [flight-model.md](docs/flight-model.md)。
3. **外形**：P2 唯一 shape language——无尾大三角、背 1+腹 2 DSI、3×2D TVC、每翼 5 站位尾缘含外侧开裂叶、并排双轮主起、双座双 HUD、EO/RF；尺寸、曲线、内部细节为 blockout/SIM，公开照片不打包。详见 [model-notes.md](docs/model-notes.md)。
4. **环境/相机/UI**：大气/云/地形共享同一世界；相机仅读真实渲染位置并做地形/机体碰撞保护；HUD、纸带、CSV、纸带当前值都读同一 `FlightState` 环形缓冲。详见 [environment-notes.md](docs/environment-notes.md)、[visual-system.md](docs/visual-system.md)、[integration-notes.md](docs/integration-notes.md)。
5. **验证**：lane 单测 + `tests/qa` 独立套件 + `tests/ui/orchestrator.test.tsx`（真实 sim/model/env + jsdom 渲染 stub）+ 三轮独立评审（t10 → t14 → t16 PASS）。**`docs/verification-report.md` 是 t9 历史快照，不代表最终状态**；最终状态以 [review-report.md](docs/review-report.md) 与 [final-report.md](docs/final-report.md) 为准。

## 已知限制与未验证项（必须如实阅读）

- **浏览器专属未验证**：无最终真实 WebGL 截图、GPU FPS/`renderer.info`/DPR、计算对比度/实际焦点环/Tab 顺序/px 布局、真实上下文丢失恢复、8 条 Playwright E2E 执行。`qa-journeys` 的 37/116948/128/64 是 fake renderer 固定计数，**不是性能证据**。19 项 Must 的 code/单测部分通过，但因含这些浏览器子判据，评审为 PARTIAL（UNVERIFIED），不计作 PASS。
- **补拍入口**：在授权浏览器环境按 [CAPTURE_BLOCKED.md](docs/evidence/integration/CAPTURE_BLOCKED.md) 的清单先 `npm run build` / `npm run preview`，执行 `npx playwright test`；确认 6 类最终截图和真实 `getRenderStats()` 后再关闭 UNVERIFIED。当前 `docs/evidence/integration`、`docs/evidence/ui-shell` 没有 PNG。
- **视觉证据不是最终截图**：12 张 PNG 是 CPU 软件光栅模型渲染，无环境/HUD，未覆盖真实 WebGL 交互；3D 高亮、tablet 排版、glossary 定位、亮云 HUD 可读性的最终观感仍待浏览器复核。
- **已知非阻塞注记**：FR-009 CSV 按钮 title 写「60 s」而 Should 文案为 30 s（实现窗口 60 s，评审注记）；t7 的 `app.css` 尾部已从 pre-t13 build CSS 恢复为压缩块（功能/测试通过，源码可维护性待整理）；t9 QA 报告历史快照中的旧 D-xx 不是当前 open finding。
- **不是飞行训练/作战工具**；无官方数据或型号确认；数值为演示/研究用途。无 WebGL2 的环境会显示可读错误面板并保留来源/术语资料。

## 文档索引

| 文档 | 用途 |
|---|---|
| [docs/index.md](docs/index.md) | 全部交付物、证据与评审的导航索引 |
| [docs/final-report.md](docs/final-report.md) | 最终交付报告：范围、验收、修复链、证据与遗留项 |
| [docs/release-notes.md](docs/release-notes.md) | 最终版本说明、构建/测试数字、已知限制与补拍步骤 |
| [docs/review-report.md](docs/review-report.md) | t16 独立终审（round 3）：**PASS**；RV-09/O-07/O-08/O-09 关闭；Must 矩阵 |
| [docs/verification-report.md](docs/verification-report.md) | t9 QA 历史快照（含当时浏览器阻塞）；**非最终状态** |
| [docs/requirements.md](docs/requirements.md) · [architecture.md](docs/architecture.md) · [contracts.md](docs/contracts.md) · [visual-direction.md](docs/visual-direction.md) | 冻结需求/架构/接口/视觉方向（`stripThirdChannel` additive 已同步 contracts F.1–F.4） |
| [docs/traceability.md](docs/traceability.md) | 52 项 FR/NFR → 实现/测试/证据 → 最终评审状态（2026-12-30 t11 刷新） |
| [docs/integration-notes.md](docs/integration-notes.md) | 运行接线、控制、相机、自适应、启动/错误、RV-01..09 修复与 §12 t15 |
| [docs/flight-model.md](docs/flight-model.md) · [model-notes.md](docs/model-notes.md) · [environment-notes.md](docs/environment-notes.md) · [visual-system.md](docs/visual-system.md) | 各 lane 的模型/视觉/限制 |
| [docs/research/j36-source-dossier.md](docs/research/j36-source-dossier.md) | 公开证据底稿与来源访问日期、禁声称清单 |
| [docs/evidence/final/README.md](docs/evidence/final/README.md) | 最终证据索引、命令输出、工件清单与链接校验 |
| [docs/evidence/integration/TEST_RESULTS.md](docs/evidence/integration/TEST_RESULTS.md) · [derived-tier-composition.json](docs/evidence/integration/derived-tier-composition.json) | 实测测试结果 / 派生静态成本（明确非浏览器性能） |
| [docs/evidence/model/software-render-manifest.json](docs/evidence/model/software-render-manifest.json) · [docs/evidence/environment/README.md](docs/evidence/environment/README.md) | CPU 模型渲染批次的来源/档位统计 / 环境成本与阻塞说明 |
| [docs/evidence/integration/CAPTURE_BLOCKED.md](docs/evidence/integration/CAPTURE_BLOCKED.md) · [ui-shell CAPTURE_BLOCKED](docs/evidence/ui-shell/CAPTURE_BLOCKED.md) · [verification CAPTURE_BLOCKED](docs/evidence/verification/CAPTURE_BLOCKED.md) | 浏览器阻塞的精确错误、补拍入口与检查单 |

## 许可、来源与致谢

- **代码与程序化资产**：项目自写源代码、程序化几何/材质/纹理/地形/云/UI；不打包任何第三方照片或受版权保护图像；外部研究只以文字摘要、数值与原文链接引用。15 条来源、访问日期及引用限制见 [docs/research/j36-source-dossier.md](docs/research/j36-source-dossier.md) 与 `SOURCE_CITATIONS`。
- **字体**：Chakra Petch（Cadson Demak）、Sometype Mono（Ryoichi Tsunekawa / Dharma Type）、Noto Sans SC（Google/Adobe）经 `@fontsource` 本地包提供（MIT 包元数据；字体家族按 SIL OFL 1.1）。无 Google Fonts 网络加载。
- **开源依赖**：Three.js（MIT）、React（MIT）、Vite / Vitest / TypeScript（MIT / Apache-2.0 按各包）、Playwright（Apache-2.0）、Testing Library / jsdom（MIT）等；版本锁定见 [package.json](package.json) 与 [package-lock.json](package-lock.json)。
- **致谢**：公开报道与影像作者/分析者（见底稿来源列表），以及所有审阅者（t10/t14/t16 独立评审、t9 QA、各 lane）。**J-36 非官方称谓，未获任何官方或厂商认可；模型与数值仅供研究演示，不代表真实飞机性能。**
