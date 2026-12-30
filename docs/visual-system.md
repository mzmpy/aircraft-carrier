# RANGE-02 · 视觉系统与前端基座（t7）

| 项 | 内容 |
|---|---|
| 文档 | VISUAL SYSTEM v1.0 / t7 交付 |
| 范围 | 界面壳层、设计令牌、应用状态/端口/循环基座、无障碍与响应式 |
| 关联合同 | [requirements.md](./requirements.md) · [architecture.md](./architecture.md) · [contracts.md](./contracts.md) · [visual-direction.md](./visual-direction.md) |
| 实现入口 | [src/main.tsx](../src/main.tsx) → [src/ui/AppShell.tsx](../src/ui/AppShell.tsx) |
| 状态 | 代码、types/tests/build 通过；**浏览器截图受当前 DSH 沙箱阻塞，见 [evidence/ui-shell/CAPTURE_BLOCKED.md](./evidence/ui-shell/CAPTURE_BLOCKED.md)** |

---

## 1. 方向与第一眼识别

本项目采用 `visual-direction.md` 的 **「二号靶场 · 遥测记录纸台」**（RANGE-02 Strip-Chart Desk）。它不是通用仪表盘或消费级卡片拼盘：视觉重心是一架处于工程研究中的 P2 无尾改型三角翼，周围是靶场遥测记录设备。

第一眼可见的三件套：

1. **示波纸带语言**：深碳纸底、5 s/15 s 网格、三通道（G / AoA / Mach）不同线宽/线型的图例与空纸带状态。没有真实样本时明确写 `AWAITING TELEMETRY`，不画假曲线。
2. **铣削斜切角与刻度**：所有面板采用 6–10 px 斜切角（伪元素背景实现，不裁切焦点元素），左侧/顶部有刻度尺、发丝分隔与证据脊线；边角不用大圆角药丸。
3. **SIM 45° 琥珀斜纹**：SIM 遥测章、M4 WHAT-IF、仿真假设栏、预览章、遥测舱左脊、纸张边框共同重复这一功能纹样。琥珀是主行动/主通道，氧化青是辅助通道与 B 级估计，朱红只用于限制/故障，鼠尾草绿只用于 A 级影像。

### 1.1 壳层预览阶段的三维舞台

t7 不接入 `src/model`、`src/environment` 或 `src/sim`。`ViewportStage` 是始终存在的全幅交互舞台（`tabIndex=0`、`data-flight-keys="true"`、清晰的焦点内框），其内容是**原创 SVG 的 P2 静态平面示意**与工程注记：

- 图形使用 visual-direction §8.4 的 200×200 P2 多边形和内部部件位置，稍微扩展为 440×420 的图版，带三组 2D 喷口、背部/双腹 DSI、气泡座舱与外侧开裂尾缘阴影/铰线。
- 图例、尺寸、曲线与读数均不是遥测：`stage-caption` 与 `SHELL PREVIEW / 3D + PHYSICS PORTS OFFLINE` 明确说明这是二维构型示意，不是飞行照片或实时数据。
- 当整合层设置 `runtimeAvailable: true` 并传入 `runtimeSlot` 时，`ViewportStage` 在舞台内渲染真实槽位；静态图版随之退出。没有 `viewport-canvas` 假元素；真正的 canvas 由 t8 槽位提供。
- 背景是低对比工程网格、等距刻度、细同心测距环和极低强度静态噪点（data-URI feTurbulence）；没有星点装饰、没有蓝紫渐变、没有动态闪点。

---

## 2. 文件与模块地图

### 2.1 应用层（`src/app/`）

| 文件 | 职责 |
|---|---|
| `store.ts` | `createInitialAppState`、纯 `appReducer`、`createAppStore`；全部 35 种 `AppAction`，返回原引用表示无变化。 |
| `controller.ts` | `createAppController(store, flight, scene)`；先纯派发再执行 contracts F.4 端口副作用表；不递归。 |
| `ports.ts` | `createStubFlightRuntimePort` / `createStubScenePort`；`available=false`、getter 返回 null，变更方法记录 `{method,args}` 到 `calls`，可 `clearCalls()`。getter 不记录，避免预览轮询无限增长。 |
| `loop.ts` | `createFlightLoop`：固定步累加器、Gaffer `prev/curr/alpha`、暂停 alpha=1、`maxSubsteps` 上限、0.25 s 阈值丢弃并累计 `droppedSimTimeS`、注入 clock/requestFrame/cancelFrame。 |
| `preferences.ts` | 本地键 `j36-flight-lab:prefs:v1`；只存 quality/adaptiveQuality/timeScale/motionPreference/hudVisible，`v:1`，所有 IO 包裹 try/catch。 |
| `telemetryBuffer.ts` | 轻量环形快照缓冲（默认 4096）与 `buildTelemetryCsv`；CSV 前三行注释以 `SIMULATION OUTPUT` 开头并说明非实测，列包含时间、位置、空速/Mach/α/β/G、姿态、燃油、起落架、TVC、推力、17 个舵面与 sbr 均值。 |

### 2.2 UI 层（`src/ui/`）

| 组件 | 对应表面/职责 |
|---|---|
| `TopInstrumentBar.tsx` | 品牌 R2 / RANGE-02 / J-36 + 非官方章、四模式按钮组（`aria-pressed`）、SIM 遥测斜纹章、暂停/倍率/仿真钟/来源/帮助/设置；紧凑宽度下把次要入口收进同一按钮的可展开菜单。 |
| `ProvenanceSubbar.tsx` | 第二行诚实子条：非官方称谓 · P2 · 非官方重建；三项 A 级 P2 外形；尺寸冲突入口；程序化地形声明。 |
| `ViewportStage.tsx` | 全幅舞台、静态/运行槽位分支、M4 WHAT-IF 与 M3 物理研究横幅、暂停徽标、光学层挂载点。 |
| `StagePreview.tsx` / `P2PlanformSvg.tsx` | 原创矢量图版、刻度/同心环、图注、构型规格条、非官方重建水印（`data-testid="provenance-watermark"`）。 |
| `HudOverlay.tsx` | 靶场光学叠加：极细十字/36 px 环、航向刻度、俯仰弧；**只在有真实 FlightState 时**按合同公式绘制速度矢量点；hudVisible 只控制这一层；Evidence Lens 图例与关闭按钮。 |
| `TelemetryBay.tsx` | `hud-root` 的内容：SIM 舱头、preview 章、Mach 主读数、TAS/ALT/AGL/V/S、2×2 气动姿态、TVC 图/油门 20 格/起落架/减速板/燃油；有遥测时数值与单位按真实状态更新，无遥测时为 `--`。 |
| `EnvironmentControls.tsx` | 太阳高度、气流/云层/云影、湍流、东风/北风、画质档位、自适应画质；每个滑杆/开关有名称、状态与 `aria-pressed`。 |
| `CameraControls.tsx` | 五种机位按钮组、六向微调/缩放（通过 ScenePort.nudgeCamera）；不直接操作 Three。 |
| `ManeuverRail.tsx` | 模式相关左轨：M-LAB 六张测试卡（选定展开）、Audition 镜头导览、Manual 辅助/配平、Inspector 台架；`ManeuverDetail` 含入口参数、阶段轨、主行动、终止摘要、证据 vs 假设双栏。 |
| `InspectionPanel.tsx` | 24 部件按钮（`part-option-<id>`）、provenance 详情/来源外链/定位、起落架/座舱盖/TVC 滑杆、六个控制面预设、TVC/线框/热点/涂装、重置。 |
| `StripChartCanvas.tsx` | 空状态为刻度纸带与通道图例；有 ≥2 条真实样本时用 DPR 感知 canvas 按仿真时间 60 s 窗口绘制 G 粗实线、AoA 长虚线、Mach 细实线；jsdom 不调用 canvas context。 |
| `TouchFlightControls.tsx` | 紧凑手动模式：140 px 摇杆热区（拖动/松开回中）、油门滑杆、偏航/减速板/起落架按钮；通过 FlightRuntimePort.setManualInput 输出，不在 UI 内做飞行动力学。 |
| `Sheet.tsx` + `SourcesSheet.tsx` / `HelpSheet.tsx` / `SettingsSheet.tsx` | 模态抽屉基座（焦点圈闭、Esc、背景 inert、归还焦点）与证据账本/操作卡/动态设置。 |
| `hooks.ts` | `useAppState`（useSyncExternalStore）、`useThrottledTelemetry`（默认 ≤20 Hz）、`useManeuverRun`（≤4 Hz）。 |
| `states/LoadingOverlay.tsx` | 「校准记录纸」加载：真实 progressbar、原创线稿、当前阶段、常驻本地生成说明、双语免责声明。 |
| `states/ErrorOverlay.tsx` | FAULT REPORT：故障码、标题、正文、诊断表、复制诊断/降档重试/复位/来源入口，原创错误线稿。 |
| `states/ErrorBoundary.tsx` / `PausedBadge.tsx` | 渲染异常兜底、暂停状态徽标。 |

### 2.3 样式层（`src/styles/`）

- `tokens.css`：冻结颜色/字体栈/动效/尺寸变量。
- `fonts.css`：只 @import 本地 @fontsource CSS（九个权重）。
- `app.css`：reset、按钮/输入五态、切角背景、头部、舞台、卡片、面板、抽屉、加载/故障。
- `hud.css`：遥测舱、环境控件、相机坞、HUD 光学层、纸带。
- `responsive.css`：中屏变量、紧凑底部抽屉全套（与 tablet 共享核心 chrome）、tablet 专用头部/232 px 胶囊/112 px 横向卡片条/曲线 tab、触摸控件、动效关键帧与减少动态规则。

---

## 3. 字体与排版

全部字体来自项目本地 npm 包并由 Vite 打包；无 Google Fonts/外链字体：

| 角色 | 字体 | 导入权重 | 使用 |
|---|---|---|---|
| 拉丁展标/编号 | Chakra Petch | 500/600/700 | R2、J-36、M1–M6、面板英文眉题 |
| 数字/代码 | Sometype Mono | 400/500/600 | Mach/ALT/AoA、时间、证据章、按钮英文短码、尺寸注记 |
| 中文 | Noto Sans SC | 400/500/700 | 中文标题、正文、说明、按钮 |

CSS 变量（唯一允许的四条栈）：

```css
--font-display: 'Chakra Petch', 'Noto Sans SC', sans-serif;
--font-mono: 'Sometype Mono', 'Noto Sans SC', monospace;
--font-zh: 'Noto Sans SC', sans-serif;
--font-ui: 'Sometype Mono', 'Noto Sans SC', sans-serif;
```

排版：主读数 Mach 使用 52 px（紧凑遥测 46 px）等宽 600；J-36 26 px；M 编号 30 px；读数始终 `font-variant-numeric: tabular-nums lining-nums` 并留 `min-width` 字符槽；**不对数字做补间 count-up**，20 Hz 更新只替换文本。中文正文 11–15 px，标签 9–11 px 仅用于短码/刻度说明；长的不确定度全文不截断，由所在抽屉滚动阅读。

---

## 4. 令牌

`tokens.css` 直接写入 visual-direction §3.2 的十六进制值，例如：

```
--bg-void #0C0F0E   --bg-deck #141917   --bg-panel #1B221F   --bg-plate-hi #232C28
--ink-primary #EDE7DA  --ink-secondary #B8BDB2  --ink-muted #97A298
--accent-amber #FFB000 --accent-amber-hover #FFBE2E --accent-amber-press #E09B00
--channel-cyan #64D2C8 --limit-vermilion #FF6247
--evidence-a #9ED18B --evidence-b #64D2C8 --evidence-c #E09055 --evidence-d #C7B8A7 --evidence-sim #FFB000
```

材质：`--hatch-amber` 45° 功能斜纹、`--scrim-hud` 84% 深色底衬、`--shadow-structural` 结构暗影、细发丝线 `--line-hair`、交互边界 `--line-strong`。切角用 `clip-path: polygon(...)` 只在 `:before/:after` 视觉底片上；交互控件保留闭合矩形焦点框。证据徽标同时带字母、符号、边框线型与 `data-evidence-grade`，并作为纯文本标签重复，不能仅靠色相区分。

---

## 5. 响应式布局

`useLayout()` 按 `window.innerWidth` 在 `wide ≥1280` / `medium 1024–1279` / `compact <1024` 之间切换，并监听 resize；同时用 CSS 断点固定所有几何。纯状态默认 `attract` 与 `createInitialAppState` 不变。

### 5.1 wide（1440×900 基准）

- 头部 grid 两行：64 + 28 = 92 px；顶栏品牌 / 模式组 / SIM 章 / 状态簇；证据子条独占第二行。
- 净空舞台：`left:312 right:336 top:92 bottom:172` → **772×636 px**；P2 平面图在净空区居中。
- 左轨：`left:20; top:104; width:292; bottom:188`；内部纵向滚动，**选中测试卡自动滚到顶部**（`scrollIntoView` 的等价 rect 计算）。
- 右遥测舱：`right:20; top:104; width:316; bottom:188`；内部滚动，固定 SIM 斜纹 3 px 脊线；包含 `TelemetryBay` 的环境段（窄高时滚动而非裁掉关键值）。
- 相机坞：位于净空区右上角的 `scrim-hud` 紧凑板（不占右舱内容高度）。
- 底部记录带：`left:332; right:336; bottom:16; height:156` → **772×156**；内部分 2.12fr:1fr：三通道纸带 + SIM 实况注释/导出/播报/叠加开关。
- 证据子条长尺寸入口 `尺寸：卫星估计 span≈19.81 m · 三说冲突 ›` 在宽屏显示。

### 5.2 medium（1024–1279）

CSS 变量覆盖为：头部 56+26=82、左轨 248、右舱 288、净空 `left:264 right:304 bottom:148`、底带 `left:268 right:316 height:132`。品牌 kicker 与部分次级特征文字收起，尺寸入口缩短为“尺寸有冲突 ›”；右舱仍完整分区块；底带压缩为纸带 +（隐藏正文的）SIM 操作列，避免与中屏净空冲突。模式标签、按钮显示名称、`aria-pressed` 保持。

### 5.3 compact（<1024，390×844 基准；768–1023 用同一底部抽屉族但放大字号和容器）

- 头部两行：52 + 24 = 76；网格 `"brand modes status" / "sim sub sub"`：SIM 章移动至第二行左，子条余下显示 `P2 · 非官方重建` + 尺寸冲突短入口；模式为四个等宽两字按钮（≥44×44），右侧暂停/菜单各 44，`unofficial-badge` 仍留在第一行品牌内可见。
- Status 次要入口（倍率、时钟、来源、帮助、设置）不是被移除，而是放进 `mobile-menu-toggle` 展开的同一 DOM 菜单（`aria-expanded`、Esc 关闭）。点击任一入口后菜单自动收起。
- 底部堆叠：`maneuver-chips`（仅 `maneuver` + half 档显示，高 48 px，按钮 44 px，selected 自动横向滚入视野）+ `compact-sheet`。
- 三档由 `AppState.mobileDetent` 驱动：`mobile-detent-0/1/2` 三枚原生按钮，`aria-pressed`。
  - 0 收起：sheet `calc(96px + env(safe-area-inset-bottom))`；显示四值 mini 带 + 状态 + “展开 ›”（不显示主内容/Tab）。
  - 1 半屏：sheet 34vh +（maneuver 时）48 px 芯片条；390×844 下总底部 334.96 px，净空 `844−76−334.96 = 433.04 px`（≈51.3%），满足不遮飞机的预算。sheet 内依次为 44 px grab/档位条、44 px 四个分段（试验/遥测/环境/部件）、可滚动内容。
  - 2 展开：sheet 76vh；隐藏独立芯片条，提供显眼的“收起查看飞机”按钮返回 half；净空约 126.56 px。
- 净空预算规则在 CSS 中由 `data-detent` / `data-chips` 驱动；`stage-clear` 相应收缩，使静态图版/真实 canvas 的可见中心保持在剩余净空区。
- Tab 内容：`试验` = 模式相关 rail（选中机动详情、演出导览、手动辅助）、`遥测` = `TelemetryCore` + 紧凑纸带（此处的 `hud-root` 带 `aria-live="off"`）、`环境` = EnvironmentControls + CameraControls、`部件` = InspectionPanel（切到 `inspect` 时自动选中）。所有移动主按键/模式/tab/detent/滑杆/开关最小 44×44；使用 `env(safe-area-inset-bottom)`。
- 手动模式下（非 expanded），在净空区下方叠加 `TouchFlightControls`：摇杆 140×140 热区、48 px 帽、油门与偏航/减速板/起落架按钮；expanded 时隐藏以便看飞机。
- 768–1023 不再是“放大 compact”；`layoutForWidth` 的 `tablet` 分支见 §5.4（t13 已实现，原偏差关闭）。

### 5.4 tablet（768–1023，t13 已实现）

- `layoutForWidth(width)` 导出四档：≥1280 wide、1024–1279 medium、**768–1023 tablet**、<768 compact；AppShell 的 tablet 分支不渲染左右 side rail/telemetry bay。
- 头部：**56 px 单行**（brand + 四个短模式按钮 + SIM 章 + 暂停/术语/来源图标(aria-label=来源与说明)/菜单）；provenance subbar 隐去，免责/非官方仍由 brand badge、SIM 章与来源入口承担。
- 右上 `tablet-capsule`：宽 **232 px**、top 56+12、right 12；默认折叠为 **Mach / ALT / G** 三值条（`aria-expanded=false`，按钮可 Tab 聚焦）；展开显示可滚动 TelemetryCore + EnvironmentControls + CameraControls，`max-height:46vh`；toggle `aria-controls` 指向常驻 body 容器。
- 机动模式（detent 0/1）显示 `.tablet-rail-wrap` 横向卡片条：高 **112 px**、左右 12 px、`maneuver-chips` 单卡 **168×88 px**、`overflow-x:auto` + mandatory snap、z-index 在底部 sheet 上；`data-chips=true` 时 stage-clear 额外扣掉 112 px。
- 底部 sheet 复用 compact 组件族（grab/三档按钮 96 px、34vh、76vh；五列 tabs），tablet 增加第 5 个 **曲线** 子标签，内嵌实时 StripChartCanvas（第三轨可 Mach/高度切换，并显示当前数值）；detent 0 无 chip 时 768×1024 的净空 `1024−56−96=872 px`（约 85vh，≥50vh）；半屏 34vh 也在可见区。
- 手动模式沿用触控摇杆/油门；卡片、胶囊、tab、detent 的触控目标按 44 px 设计。CSS 先复用 `:is([data-layout="compact"], [data-layout="tablet"])` 的 compact chrome，再由末尾的 tablet 规则覆盖尺寸/布局；详细接线见 integration-notes.md §4。
- **t15 补充**：tablet 胶囊新增常驻「P2 · 非官方重建」行（`tablet-provenance`，折叠/展开可见）；compact 的「术语」入口移入 `.status-extra` 菜单（关闭菜单不可聚焦，打开后可达），并隐藏装饰性 R2 章使 360–414 px 顶栏预算降至约 353 px；compact 纸带通道按钮与 glossary 关闭/菜单内触发均 ≥44×44 px。e2e/mobile.spec.ts 已加 390/360 的 boundingBox inside-viewport + 非重叠断言（浏览器未执行）。

200% 缩放到约 720 CSS px 时落在 compact 档，不会出现水平文档滚动（根容器 overflow hidden；宽表/尺寸 SVG 在各自内部 `overflow-x:auto` 区域滚动，不撑宽文档）。

---

## 6. 证据与不确定性界面

- `SourcesSheet` 是唯一“资料与声明”入口，标题、访问日期 2026-12-29、七段目录（锚点按钮）、中文/英文完整免责声明、P1/P2 只读表、证据等级说明、禁止声称清单、版权/研究限制、S1–S15 全部来源原文标题/出版方/作者/日期/访问日/URL/establishesZh。
- **尺寸三说冲突**：`viewBox="0 0 680 250"` 的纯 SVG，`x=80+meters×18`；三根 `rect[data-bar]` 宽度严格为 `18.898×18=340.164`、`21.336×18=384.048`、`27.737×18=499.266` px；轨道柱每 2 m 小刻度、每 10 m 标注，文字明确 ±5–8% 是编辑判断不是来源误差条、最大差约 47%、卫星图原型归属不明。移动端在自身容器内横向滚动阅读。
- **P1/P2**：当前三维固定 P2，不提供 P1 切换；P1 只存在本抽屉的只读表，不与 P2 互混（CAP-01）。
- 提及 WS-10C 的列表项同一 `<li>` 同时含“未证实”和“传闻”；S14 有“反面示例（未证实自媒体说法，不作事实依据）”；S15 标注信息有限。
- 所有来源锚点 `target="_blank" rel="noopener noreferrer"`；不嵌 iframe、不打包第三方图片。仅用户点击后打开链接。
- 证据徽标在 DOM 中统一 `data-evidence-grade`；SIM badge/样张使用 `data-sim="true"`。所有固定诚实文案（舱头、M4 横幅、M3 提示、结算脚注）逐字来自 requirements §8.1。

---

## 7. 状态、端口与整合接线

### 7.1 已交付的契约出口

- `src/app/store.ts` → `createInitialAppState` / `appReducer` / `createAppStore`（以及辅助 `reducedMotionEffectiveFor`）。
- `src/app/controller.ts` → `createAppController`。
- `src/app/ports.ts` → `createStubFlightRuntimePort` / `createStubScenePort`，并导出可由测试读取的 `calls` 与 `clearCalls`。
- `src/app/loop.ts` → `createFlightLoop`。
- `src/app/preferences.ts` → `loadPreferences` / `savePreferences`。
- `src/app/telemetryBuffer.ts` → `buildTelemetryCsv` 与 `createTelemetryRingBuffer`。
- `src/ui/hooks.ts` → `useAppState` / `useThrottledTelemetry` / `useManeuverRun`；`src/ui/AppShell.tsx` → `AppShell`；`src/main.tsx` → `createPreviewSession` / `App` / `mountApp`。

### 7.2 AppShell Props（t8 接入点）

```ts
export interface AppShellProps {
  controller: AppController;       // 真实端口 + 真实/同一 store
  flight: FlightRuntimePort;       // HUD/遥测/触控通过它读取与下发
  scene: ScenePort;                // 相机/环境/检视副作用经 controller 或微调直达
  runtimeSlot?: ReactNode;         // t8 的真实 <canvas data-testid="viewport-canvas">
  samples?: readonly FlightState[]; // 真纸带数据（也用于 CSV 导出条件）
  onExportCsv?: (samples: readonly FlightState[]) => void;
  onRetryBoot?: () => void;        // 不提供时走壳层恢复（loading/降档/复位）
  onResetFlight?: () => void;
  onRetryQuality?: (quality: QualityTier) => void;
}
```

t8 应把一个 `<canvas data-testid="viewport-canvas"` 的 React 节点作为 `runtimeSlot` 传入，并在 store 中先派发 `RUNTIME_AVAILABILITY true`（或由编排器在 ready 时置位）；`ViewportStage` 会用槽位替换静态图版。`useThrottledTelemetry` 每 50 ms 从 `flight.getSimState()` 取快照（仅当 `flight.available` 为 true 才启动计时器），HUD 数字立即替换；`useManeuverRun` 每 250 ms 取 `getManeuverRun()` 供摘要 metrics 与当前阶段。t8 可把遥测缓冲的最近 60 s 快照传入 `samples` 让纸带画真实曲线并启用 CSV；无样本时导出按钮 disabled（title 说明等待真实遥测），不会生成空/假下载。

### 7.3 预览会话

`src/main.tsx` 的默认页面是 **t7 shell preview**：

- `createPreviewSession()` 使用 `createAppStore({boot: ready, runtimeAvailable:false, ...preferences, systemReducedMotion: matchMedia(...)})` 与两个 stub 端口，controller 同上。
- 顶栏 `sim-telemetry-badge` 常驻；遥测舱有 `shell-preview-badge`（“SHELL PREVIEW · 物理未接入”），所有 HUD 数值为 `--`；纸带显示 `AWAITING TELEMETRY`；静态舞台明确标注离线。**预览不生成任何假飞行数值。**
- 任何点击都会经过真实 reducer/controller；stub 记录调用但不伪造结果。例如 `开始试验` 后状态显示运行中/暂停按钮，但正文仍说明物理端口未返回数据；`重置`/`中止改出` 等状态转换与 t8 相同。
- 便利参数：`?preview=maneuver|manual|inspect` 可在预览里直接以该模式打开（供截图/QA）。它只影响预览 session 的初始 overrides；`createInitialAppState()` 纯默认仍是 `mode:'attract', cameraMode:'cinematic'`。`?test=1` 的 J36TestApi 属 t8，未在本层安装。
- 字体/样式在 `AppShell` 中导入，因此无论经 main 还是测试直接渲染 AppShell，样式依赖都在同一模块图内。README/最终发布若接入普通浏览器，无外部网络字体请求。

### 7.4 键盘、触控与 t8 边界

- t7 实现了所有控件的原生键盘可操作性：Tab 顺序、Enter/Space 激活按钮、Esc 关模态、方向键不在滑杆/选择框外被劫持（因为 preview 没有全局飞行键监听）。`HelpSheet` 记录完整的统一键位表（W/S/A/D/Q/E、=/-、X/B/G、P/R/C/L/M/O/H/Esc），其 **inputManager 与 `window.__J36_TEST__` 属 t8**，未在 t7 冒充已接线。
- `TouchFlightControls` 的杆量/油门/按钮直接调用 `flight.setManualInput`；t8 的 InputManager 可接管合并/焦点保护，不需要重写视觉组件。
- 验收 API：`menu` 展开后来源/帮助/设置入口仍保留原 testid；模态打开期间 `AppShell` 对 `.app-background` 设 `inert` 与 `aria-hidden`，关闭时移除并把焦点还给触发元素。

---

## 8. 无障碍决定

- **地标**：唯一 `<header>` 是头部（包含顶栏 + 证据子条）；内部各组件头使用 `div`，不再产生额外 banner。舞台、遥测 `hud-root`、rail `complementary`、各 region 均有可读 label。
- **原生元素**：按钮都是 `<button type="button">`、滑杆为原生 range（明确 aria-label/min/max/step/输出）、下拉为原生 select；模式组/图层组/相机组使用 `role="group"` + `aria-pressed`，不用看不见的 tabpanel 陷阱。
- **焦点**：全站统一 `:focus-visible` 2 px 琥珀外框 + 4 px 深色晕；`skip-link` 是应用第一个可聚焦元素，点击/回车聚焦 `#flight-controls`（tabIndex=-1 的模式组）。面板底片 via 伪元素，焦点控件不带 clip-path；滚动容器增加 padding 并在芯片按钮使用内嵌焦点环，避免焦点被 clip。  
- **模态**：`Sheet` 保存触发前焦点、初始聚焦关闭按钮（`data-autofocus`）、Tab/Shift+Tab 在可聚焦集内循环（含隐藏/禁用过滤）、Esc 关闭、body 滚动锁定、卸载时移除 inert 并异步归还焦点；点击遮罩关闭。
- **实时区域**：页面只有两个隐藏 polite atomic 区：`global-live-region` 用于加载阶段/模式/机动状态/暂停/阶段变化；`telemetry-live-region` 仅在点击“播报遥测”时更新。HUD 容器 `aria-live="off"`，普通 telemetry 更新不进入 live region。播报文本在 preview 如实说未接入。
- **非颜色编码**：A 实线实心圆、B 双线双环、C 虚线菱形、D 点线空心框、SIM 虚线 + 45° 斜纹 + 字样；每枚徽标都带可见文字与 `data-evidence-grade`。告警常亮不闪，操作反馈只换底色/内框。
- **减少动态**：store 派生 `reducedMotionEffective`；AppShell 用 matchMedia 监听系统偏好并派发 `SYSTEM_REDUCED_MOTION`；根节点 `data-reduced-motion` 让所有入场/抽屉位移动画关闭、过渡近 0、滚动自动；ATT: 减少动态默认机位为 chase，Attract 导览给出固定机位说明。CSS 同时带 `@media (prefers-reduced-motion: reduce)` 兜底。没有 infinite 装饰动画、无数字递增。
- **触控尺寸**：compact 的模式按钮、暂停、菜单、detent、tab、状态菜单入口、chips、主要行动、滑杆热区、预设、触控按钮等均 ≥44×44；桌面是鼠标密度更高的 30–44 px 小控件，重要主行动为 44–48 px。
- **对比度**：严格引用冻结调色板，正文/标签/单位用 ink-primary/secondary/muted，交互边界用 line-strong；HUD 浮动牌自带 `--scrim-hud`。极淡网格、同心环与刻度为纯装饰且 `aria-hidden`。
- **动态偏好保存**：见 `preferences.ts`，只保存五个偏好，不保存“已读免责”。

---

## 9. 动效

令牌：`--ease-instrument cubic-bezier(0.2,0.8,0.2,1)`、`--dur-fast 120ms`、`--dur-med 220ms`、`--dur-drawer 280ms`。入场为头部/左轨/右舱/底部（延迟 60–180 ms）的 opacity+最多 6 px 位移，总长 260 ms；抽屉右滑 opacity/translate 280 ms；没有弹跳放大；没有告警闪烁；所有实时数字直接替换。减少动态下上述 animation/transition 全部禁用或 0.01ms（仅剩内容立即到位），滚动用 auto。

---

## 10. 验证记录与缺口

已通过（最后一次代码变更后已复跑）：

- `npm run build` → `tsc --noEmit && vite build` exit 0。
- `npx vitest run tests/ui` → **11 files / 77 tests passed**；setup 对任何 `console.error` 直接失败。
- `tests/ui` 文件：`store.test.tsx`、`controller.test.tsx`、`loop.test.ts`、`preferences.test.ts`、`telemetryBuffer.test.ts`、`shell.test.tsx`、`sheets.test.tsx`、`modes.test.tsx`、`compact.test.tsx`、`states.test.tsx`、`a11y-shell.test.tsx`；`setup.ts` + `fixtures.ts` 支撑。
- `tests/smoke/module-boundaries.test.ts` 三通道扫描通过（captain 修复其目录解析器后）；app/ui 无 sim/model/env 导入。
- `src/shared/contracts.ts` 未被本任务修改；新增代码读取 `MANEUVER_CATALOG`、`SOURCE_CITATIONS`、`PART_PROVENANCE`、`TEST_IDS` 等冻结常量。
- 完整仓库 `npm test` 在 t7 最后复跑时：35 个测试文件、257 个测试全部通过（含并行 lane 的 sim/model/env 测试）。t7 的合同验收命令是 `npm run build` + `npx vitest run tests/ui`，二者见上。

**未通过/阻塞：**

- 浏览器级截图与目视检查：**未完成**。当前 DSH shell 的命名管道/Mojo 限制使 Edge/Chrome headless 子进程崩溃，CUA Edge/Chrome 审批超时；captain 明确要求停止重试。已保留 `docs/evidence/ui-shell/capture-shell.mjs` 与 blocker 说明 `CAPTURE_BLOCKED.md`，待 QA/用户授权后补拍 1440×900 与 390×844。没有 PNG 被伪造或声称为已检查。
- 上述缺口意味着 CSS 的实际像素布局/字体替换仍待真实浏览器目视确认；当前能保证的是类型、组件行为、语义、状态、CSS 令牌/断点规则与构建。
-  Tablet 768–1023 已在 t13 实现独立 232 px 胶囊/112 px 卡片条/曲线子标签（§5.4）；真实像素布局仍属浏览器 UNVERIFIED，无截图。

---

## 11. 人工复核（补拍截图后）的检查单

1. 1440×900：无横向滚动；净空区约 772×636；中心平面图完整；右舱滚动条不遮读数和开关；M6 卡展开并自动出现在左轨顶部；bottom 纸带 3 条 legend、空样本标记不似假曲线。
2. 390×844：顶栏 4 个模式按钮与暂停/菜单 44 px；subbar 可读 SIM/P2/非官方；半屏选中 M6 芯片可见（自动滚入）、标题/徽标/琥珀开始按钮在首屏；sheet 高度与 clear-area 数值约 433 px；无横向文档溢出。
3. 用 DevTools computed style 确认 `Chakra Petch`、`Sometype Mono`、`Noto Sans SC` 生效；无回退到被禁默认字体。
4. 键盘 Tab：可见焦点不被裁切；打开来源→焦点进入抽屉→Tab 循环→Esc→焦点归回来源按钮；背景 inert。
5. 开启系统 "减少动态"（或设置→减少动态）：重载后无位移动画、相机默认 chase、无闪烁/自动轮播。
6. 语言/文案：M4 三处 WHAT-IF；M3 提示；S1–S15 链接精确且 rel 正确；WS-10C 项同含未证实/传闻；尺寸 SVG 比例/刻度文字。

---

*本文件由 t7（frontend-lead）编写；未编写或修改 `src/sim/**`、`src/model/**`、`src/environment/**`、`docs/research/**`。*
