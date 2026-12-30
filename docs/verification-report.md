# RANGE-02 · J-36 飞行试验记录台 — 独立测试与验收报告（t9）

| 项 | 内容 |
|---|---|
| 文档 / 版本 | QA-VERIFY v1.0（t9 attempt 1，2026-12-29 UTC+8） |
| 执行角色 | qa-engineer（独立验证，不改产品代码与 package manifests） |
| 验证对象 | t1–t8、t12 交付的集成飞行演示（P2 唯一构型、6-DOF、程序化环境、RANGE-02 UI） |
| 参考合同 | docs/requirements.md、docs/architecture.md、docs/contracts.md、docs/visual-direction.md、docs/traceability.md、docs/research/j36-source-dossier.md、docs/integration-notes.md |
| 总体结论 | **证据收集完成；发布验收存在 BLOCKER 与 3 项 Should/合同偏差。真实浏览器/WebGL/视觉/响应式/FPS 全项 UNVERIFIED，QA 不放水标 PASS；最终 release readiness 由独立评审（t10）裁定。** |

---

## 1. 环境与复现命令

### 1.1 运行环境

- 工作区：`C:\Users\gzzhk\Documents\gitdev\blenderBuildings\aircraft-carrier`
- Node `v22.20.0` / npm `10.9.3` / Windows x64；TypeScript `5.6.3`、Vite `5.4.11`、Vitest `2.1.8`、Playwright `1.49.1`、three `0.170.0`、React `18.3.1`。
- DSH Windows 沙箱（workspace-write）：拒绝 Node piped `child_process.spawn` 与浏览器 Mojo 命名管道；项目通过 `.npmrc` + `esbuild-wasm` 适配使普通 npm scripts 可在本机执行。
- 无外部网络访问能力；15 条来源 URL 仅做静态与底稿一致性核验，HTTP 可达性未在本次验证。

### 1.2 命令与退出码（实跑日志）

| 命令 | exit | 实测输出摘要 |
|---|---|---|
| `npm run build`（含 `tsc --noEmit && vite build`） | 0 | 116 modules；`dist/assets/index-CH3k_o2P.js` 1,012.75 kB / gzip 299.59 kB；`index-DCHSUQhS.css` 489.13 kB / gzip 181.23 kB；仅 Vite >500 kB chunk advisory |
| `npm run typecheck` | 0 | `tsc --noEmit` 零错误（已由 build 内执行；单独复跑一致） |
| `npx vitest run`（基线，QA 套件加入前） | 0 | 35 files / 281 tests passed |
| `npx vitest run tests/qa` | 0 | 新增 4 files / 25 tests passed（physics 11、honesty 5、journeys 8、metrics 1），产物 `docs/evidence/verification/qa-metrics.json` |
| `npx vitest run`（最终全量，含 `tests/qa`） | 0 | 39 files / 306 tests passed，43.96 s；仅 esbuild 重复键警告（D-09） |
| `npx playwright test --list` | 0 | 7 tests / 6 files（desktop 1440×900 + mobile 390×844） |
| `npx playwright test` | **1** | `Error: spawn EPERM`（浏览器进程创建被沙箱拒绝；详见 `docs/evidence/verification/CAPTURE_BLOCKED.md`） |

### 1.3 核验产物路径

- `docs/evidence/verification/qa-metrics.json`：能量/减速板/M1 推力减半/确定性/三档几何与 CPU 步耗实测值。
- `docs/evidence/verification/CAPTURE_BLOCKED.md`：Playwright 精确报错、六张必需截图 NOT CAPTURED 状态、已目视的 CPU 几何渲染图清单与授权环境复现命令。
- `tests/qa/qa-physics.test.ts`、`tests/qa/qa-honesty.test.ts`、`tests/qa/qa-journeys.test.tsx`、`tests/qa/qa-metrics.test.ts`：独立可复跑验证脚本（不修改产品代码）。

---

## 2. 判定口径

| 标记 | 含义 |
|---|---|
| PASS | 已在 Node/jsdom/静态扫描或真实几何 CPU 渲染中由可复跑证据证实（合同要求的浏览器子判据若仍阻塞，另列 UNVERIFIED） |
| PARTIAL | 逻辑/数值层面已证实，但合同要求中的浏览器视觉或 GPU 实测子项未验证 |
| DEVIATION | 已实现且可用，但与冻结合同的具体算法/文案/权重不一致 |
| UNVERIFIED | 仅能在真实浏览器/WebGL 验证，沙箱阻塞，未声称通过 |
| NOT IMPLEMENTED | 未实现且未记录书面延期批准 |

---

## 3. 需求逐条验收矩阵（Must 49 项 + Should 3 项）

### 3.1 身份、构型、证据诚实（FR-001–FR-009）

| ID | 级别 | 状态 | 证据（命令 / 代码 / 文件） |
|---|---|---|---|
| FR-001 | Must | PASS（视觉 UNVERIFIED） | `qa-honesty` 核对中英免责声明与底稿附录 B 逐字一致；`TopInstrumentBar.tsx:3,39,66` 常驻`非官方称谓`/`SIM 遥测`无隐藏开关；`qa-journeys` 检查 `unofficial-badge`/`sim-telemetry-badge` |
| FR-002 | Must | PASS（WebGL 视觉 UNVERIFIED） | `contracts.ts:29` `AircraftVariant='P2'`；`qa-honesty` 无构型切换器；9 张 CPU 真实几何图目视证实 3×2D 喷口/背 1+腹 2 DSI/并排双轮主起/无 P1 尾槽与 caret（`docs/evidence/model/{rear-quarter,front-quarter,underside,gear-closeup}.png`）；`tests/model/handles.test.ts` |
| FR-003 | Must | PASS（视觉 UNVERIFIED） | `contracts.ts:105-108` span 19.812 m / length 18.898 m（0.954）；`tests/model/geometry.test.ts` 包围盒与无垂尾/鸭翼/外挂；目视 `top.png` |
| FR-004 | Must | PASS（视觉 UNVERIFIED） | `qa-honesty` 17 `SurfaceId`、24 `PART_PROVENANCE`、16 热点；`tests/model/articulation.test.ts`；目视 `m6-airbrake.png` 外侧上下叶片分离 |
| FR-005 | Must | PASS（WebGL 视觉 UNVERIFIED） | `tests/model/{handles,canopy-nozzle-repair}.test.ts`；目视 `canopy-closeup.png` 双 HUD + 金色 EO + 深色 RF、`gear-closeup.png` 双轮小车 |
| FR-006 | Must | PASS（WebGL 着色 UNVERIFIED） | `tests/model/dispose.test.ts` Evidence Lens 恢复原材质；`qa-journeys` L 键切换 `grade`/`off` 与图例；`qa-honesty` 24 键集一致 |
| FR-007 | Must | PASS（E2E 3s 稳定性 UNVERIFIED） | `SimEngine.ts:526-610` 全量遥测来自物理量；`qa-honesty` 扫描 `src/sim/**` 无直接覆写；`qa-journeys` M6 与手动时 HUD Mach/TAS/AoA/G 随真实状态更新；无 `--` 占位 |
| FR-008 | Must | PASS（浏览器 SVG 量测 UNVERIFIED） | `SourcesSheet.tsx:160-170` 同比例尺 x=80+m×18，19.812/18.898/21.336/27.737 m、±5–8% 编辑判断与 47% 冲突说明；`tests/ui/sheets.test.tsx`；`qa-journeys` 来源抽屉存在 `size-conflict` |
| FR-009 | Should | PASS（文案偏差） | `tests/ui/telemetryBuffer.test.ts` CSV `SIMULATION` 注释头与列一致；`AppShell.tsx:120` 导出按钮；按钮 title 写「最近 60 s」而需求写 30 s（超集，见缺陷 D-07） |

### 3.2 飞行动力学、作动器与风场（FR-010–FR-017）

| ID | 级别 | 状态 | 证据 |
|---|---|---|---|
| FR-010 | Must | PASS | `tests/sim/atmosphere.test.ts` ISA 锚点与 11/20 km 连续性；`qa-physics` 全程有限高度 |
| FR-011 | Must | PASS | `SimEngine.ts:462-520` 经典 RK4 四元数积分；`qa-physics` 10,000 步 aggressive 输入四元数模长误差 <1e-6 且状态有限；无欧拉姿态积分 |
| FR-012 | Must | PASS | `qa-honesty` 扫 `src/sim` 0 处 `positionWorldM/velocityWorldMps/orientationWorld =`；`SimEngine.ts:662-830` 仅经 `ControlInput → allocateControl → actuators → RK4`；`qa-physics` M4 单步位移比 ≤1.0 |
| FR-013 | Must | PASS | `qa-physics` 拉杆 `tvcPitchDeg<0` 且不超 ±15°/±10°、`thrustVectorBodyN` 与 `thrustN` cos 损失一致；`tests/sim/aero-propulsion.test.ts`；`tests/model/articulation.test.ts` 喷口枢轴非零 |
| FR-014 | Must | PASS | `qa-metrics` 15 s 开/关减速板对照：50° 张角，比动能差 5,354.8 J/kg（>400）、空速差 58.59 m/s（>3）；`tests/sim/maneuvers.test.ts` 差动偏航符号 |
| FR-015 | Must | PASS | `qa-physics` 起落架全行程 8.5–11.5 s（标称 10 s）、`aglM` 与 `sampleTerrainHeightM` 误差 <0.05 m；`tests/sim/sim-engine.test.ts` 软地面接触 |
| FR-016 | Must | PASS（E2E 键位 UNVERIFIED） | `qa-physics` `setPaused` 后 120 步状态严格相等、`reset()` 与全新实例逐值一致；`qa-journeys` S 抬升俯仰、P 暂停、R 归零；`tests/ui/inputManager.test.ts` 松手回中/油门保持 |
| FR-017 | Must | PASS | `qa-honesty` `Math.random(` 0 处；`qa-physics` 同配置两实例 M4 20 s 逐值相等；`tests/env/pure-atmosphere.test.ts` 与 `tests/sim/sim-engine.test.ts` 风场共享与方向一致 |

### 3.3 研究型机动目录（FR-018–FR-025）

| ID | 级别 | 状态 | 证据 |
|---|---|---|---|
| FR-018 | Must | PASS | `qa-honesty` 精确匹配 6 个 `badgeZh`；`qa-journeys` 存在 `maneuver-card-M6` 且不存在 M7；`contracts.ts` `MANEUVER_IDS` |
| FR-019 | Must | PASS | `tests/sim/maneuvers.test.ts` 全 M1–M6 闭环状态机、NaN 注入中和、progress 单调与终态；`qa-physics` M1–M6 全段有限 |
| FR-020 | Must | PASS | `qa-metrics` M1 60 s 基准 430.34 m/s vs 推力减半 362.40 m/s（差 67.94 m/s >10）；`tests/sim/maneuvers.test.ts` 不加力 |
| FR-021 | Must | PASS | `qa-physics` M2 峰值俯仰 ≥32° 且 G<4.8、高度上升；M3 G≤7.2 且速度衰减；`tests/sim/maneuvers.test.ts` 无推力滑翔比机械能不增 |
| FR-022 | Must | PASS（three places 浏览器 UNVERIFIED） | `qa-honesty` M4 `badgeZh` 与 `uncertaintyZh` 含 `WHAT-IF`/`非 J-36 已验证性能`；`qa-physics` M4 AoA≥20° 且 TVC≥3°；`tests/ui/modes.test.tsx` 卡片/横幅/摘要三处 WHAT-IF |
| FR-023 | Must | PASS | `qa-physics` M5 roll 峰值 ≥+35° 与 ≤−35°、阶段数 ≥3；`tests/sim/maneuvers.test.ts` β 有界且无瞬移 |
| FR-024 | Must | PASS | `qa-physics` M6 `stabilized-decel` 平均开裂角 25–55°、AoA 5–16°、`gearPosition≥0.99`；`qa-metrics` 15 s 减速板能量对照 |
| FR-025 | Must | PASS | `qa-journeys` 开始→暂停→复位→开始→中止改出；`tests/sim/maneuvers.test.ts` 75° 坡度/30° AoA 后 30 s recovery 至 AoA<12°、roll<25° |

### 3.4 大气、云、地形与气流（FR-026–FR-030）

| ID | 级别 | 状态 | 证据 |
|---|---|---|---|
| FR-026 | Must | PARTIAL（3 张天空截图 UNVERIFIED） | `tests/env/pure-atmosphere.test.ts` 18 km 天顶散射显著低于 2 km、暮光/正午光色与星点系数；`qa-journeys` 太阳滑杆 −2° 生效；PMREM 纹理释放计数未在浏览器实测 |
| FR-027 | Must | PARTIAL（视觉 UNVERIFIED） | `tests/env/terrain.test.ts` 9 km 盐湖 40 m、东侧海盆 <0、有限值域；`qa-physics` `handle/terrain` 共享采样误差 <1e-6；UI 非真实地理标签见 `SourcesSheet.tsx:228` |
| FR-028 | Must | PARTIAL（云视觉/HUD 对比 UNVERIFIED） | `qa-metrics` 云层 high/medium 3 层、low 2 层（§12.1 允许），云实例 1085/495/160；`tests/env/clouds.test.ts` 入云因子 >0.5 与晴空 <0.1；亮云 scrim 0.92 见 `tokens.css` |
| FR-029 | Must | PARTIAL（气流画面 UNVERIFIED） | `tests/env/pure-atmosphere.test.ts` / `tests/env/clouds.test.ts` 相对风场方向与 TAS 一致性；`qa-journeys` `airflow-toggle` 状态同步；`qa-metrics` 气流条带 1600/900/400 |
| FR-030 | Must | PARTIAL + DEVIATION（浏览器 DPR UNVERIFIED） | `qa-metrics` 三档单调预算全部达标；`qa-journeys` 切档不丢物理、自适应慢帧降档；自适应算法偏离 §12.2（缺陷 D-02） |

### 3.5 体验模式、相机、检视与仪器界面（FR-031–FR-036）

| ID | 级别 | 状态 | 证据 |
|---|---|---|---|
| FR-031 | Must | PARTIAL（空白/黑屏视觉 UNVERIFIED） | `qa-journeys` attract→maneuver→inspect→attract 切换且 `runtimeAvailable=true`、无 SHELL PREVIEW 字样 |
| FR-032 | Must | PARTIAL（防穿视觉 UNVERIFIED） | `tests/ui/cameraRig.test.ts` 10 项覆盖 5 机位与地面/机体净空；`qa-journeys` C 键循环 5 机位 |
| FR-033 | Must | PARTIAL（raycast 视觉 UNVERIFIED） | `qa-journeys` 16 热点契约、部件列表选 `canopy` 显示 `PART_PROVENANCE`、L 证据透视、退出清 `gearOverride01`/`surfaceOverridesDeg`；`tests/ui/modes.test.tsx` 台架覆盖与重置 |
| FR-034 | Must | PARTIAL（canvas 像素/≤20 Hz UNVERIFIED） | `qa-journeys` HUD Mach/TAS/AoA/G 与单位（`<em>°</em>`/`<em>g</em>` 同位槽）非空；`TelemetryBay.tsx` 全字段；`tests/ui/telemetryBuffer.test.ts` 60 s 纸带样本；`tokens.css:--font-mono` Sometype Mono |
| FR-035 | Must | PARTIAL（计算样式/截图 UNVERIFIED） | `qa-honesty` CSS 含 Chakra Petch / Sometype Mono / Noto Sans SC，无 Inter/Roboto/Arial，无紫色渐变，`:focus-visible` 与 `safe-area-inset` 规则存在 |
| FR-036 | Must | PASS（外链 HTTP 可达性 UNVERIFIED） | `qa-honesty` S1–S15 15 条与底稿 URL 完全一致；中英免责、WS-10C「未经任何官方或实测证实」、禁止声称清单均在 `SourcesSheet.tsx`；`qa-journeys` 15 锚点 `target=_blank rel=noopener noreferrer` |

### 3.6 响应式、无障碍、加载与异常（FR-037–FR-042）

| ID | 级别 | 状态 | 证据 |
|---|---|---|---|
| FR-037 | Must | UNVERIFIED（浏览器布局） + DEVIATION | 六视口溢出/触控 44 px/画布占比只能浏览器量测；CSS 断点规则静态存在；768–1023 沿用放大 compact bottom-sheet 而非 232 px 胶囊（t7 已登记） |
| FR-038 | Must | PARTIAL（计算对比度/焦点环 UNVERIFIED） | `qa-journeys` skip-link→`#flight-controls`、键盘模式与弹层 Esc、`hud-root aria-live="off"`、按需播报；`tests/ui/a11y-shell.test.tsx` 8 项；浏览器计算对比度 ≥4.5 与 `:focus-visible` 视觉未测 |
| FR-039 | Must | PARTIAL（emulateMedia/10s 运镜 UNVERIFIED） | `qa-journeys` `motionPreference='reduce'` → `reducedMotionEffective=true`、`data-reduced-motion="true"`；`responsive.css:292-307` 禁动画并将 transition 设为 0.01ms；无 <3 Hz 闪烁关键帧（静态扫描） |
| FR-040 | Must | PARTIAL + DEVIATION（首屏 500 ms/CPU 节流 UNVERIFIED） | `tests/ui/states.test.tsx` 阶段与 `role="progressbar"`；`orchestrator.ts:693-828` 阶段间 `await yieldFrame()`、单调进度；阶段数值与 §10.1 略有偏差（缺陷 D-04） |
| FR-041 | Must | PARTIAL + DEVIATION（context-lost GPU 路径 UNVERIFIED） | `qa-journeys` 运行时 `triggerErrorForTest` → 含内联 SVG 的 FAULT 面板 → `error-reset-flight` 恢复；真实 WebGL2 缺失 → `webgl-unavailable` 面板与来源抽屉仍可打开；标题/「可恢复 否」与 §10.2 不一致（缺陷 D-03）；`WEBGL_lose_context` 未验 |
| FR-042 | Must | PASS（浏览器路由拦截 UNVERIFIED） | `qa-honesty` `src/public` 无第三方图片/HDR、`dist/index.html` 仅本地 `/assets/*`、无 eval/new Function/TextureLoader；`tests/model`、`tests/env` Node 环境工厂构建通过 |

### 3.7 非功能需求（NFR-001–NFR-010）

| ID | 级别 | 状态 | 证据 |
|---|---|---|---|
| NFR-001 | Must | PASS（含测量注记） | `qa-physics` 精确时钟 `(i/fps)*1000` 下 30/60/144 Hz 10 s 仿真时间差 <0.017 s、位置差 <0.05 m；`tests/ui/loop.test.ts` 插值与 `notifyStateDiscontinuity`；见缺陷 D-08 浮点累计时钟注记 |
| NFR-002 | Must | PARTIAL + DEVIATION | `qa-physics` 220×32ms 帧触发 high→medium→low，单帧 120ms 尖峰不降档；浏览器 High ≥55 FPS / p95 预算 UNVERIFIED；算法偏离 §12.2（D-02） |
| NFR-003 | Must | PASS（浏览器 20× GPU 计数 UNVERIFIED） | `qa-metrics` high/medium/low 机体 118,318/50,524/17,112 tris 与 71/67/42 draws，均 ≤150k/90k/45k 与 130/85/45；`tests/model/dispose.test.ts` 20× create/dispose 零资源净增长 |
| NFR-004 | Must | PARTIAL | 静态派生组合（模型+环境不含阴影）high≈215,688 tris/81 draws、low≈50,648/51（`docs/evidence/integration/derived-tier-composition.json`）在预算内；真实 `renderer.info`（含阴影通道）与 3× 挂载/销毁 DOM 计数 UNVERIFIED |
| NFR-005 | Must | PARTIAL | `qa-metrics` 热身 1,000 步后 5,000 步平均 **0.0153 ms/步**（≤1.5 ms）；物理步不触发 React setState（`orchestrator.ts` 循环结构）；浏览器 5 s HUD ≤115 次渲染 UNVERIFIED |
| NFR-006 | Must | PARTIAL | JS gzip 299.59 kB ≤1.8 MB，字体本地打包；浏览器首屏 ≤500 ms 与 ready ≤6 s（CI ≤20 s）三次冷启动中位数 UNVERIFIED |
| NFR-007 | Must | PASS | `npm run build` 严格 `tsc --noEmit` 0 错误；`tests/smoke/module-boundaries.test.ts` 递归边界检查通过 |
| NFR-008 | Must | PASS（浏览器拦截 UNVERIFIED） | `qa-honesty` 无 eval/new Function/远程资源加载器；外链仅显式 `<a>`；`dist` 无外链 |
| NFR-009 | Should | PASS | `tests/ui/preferences.test.ts`（`j36-flight-lab:prefs:v1`、损坏 JSON 容错、无免责隐藏字段） |
| NFR-010 | Should | **NOT IMPLEMENTED** | `src/ui` 中无键盘可聚焦术语说明按钮或 `<abbr>` 定义弹层；仅 `title` 悬停属性；`docs/integration-notes.md` 未记录队长书面延期批准。见缺陷 D-05 |

---

## 4. 集成用户旅程（UJ-1–UJ-8）

| 旅程 | 状态 | 等效验证证据 |
|---|---|---|
| UJ-1 首次进入与开场演出 | PARTIAL | `qa-journeys` boot→ready/attract/cinematic/skip-intro/C 五机位；`tests/ui/states.test.tsx` 加载遮罩；真实浏览器首帧/运镜观感 UNVERIFIED |
| UJ-2 M6 减速进场 | PARTIAL | `qa-journeys` 选卡/开始/25 s 真实推进/暂停/复位/中止；`qa-physics`/`qa-metrics` 减速板能量因果；浏览器画面 UNVERIFIED |
| UJ-3 M1/M3/M4 研究机动 | PARTIAL | `qa-physics` M1 推力对照、M3 衰减、M4 AoA/TVC；`tests/ui/modes.test.tsx` 三处 WHAT-IF；浏览器横幅与曲线观感 UNVERIFIED |
| UJ-4 辅助手动飞行 | PARTIAL | `qa-journeys` S 抬升俯仰、= 油门、P/R；`inputManager.test.ts`；移动端触控摇杆真实指针拖动 UNVERIFIED |
| UJ-5 机体检视与证据透视 | PARTIAL | `qa-journeys` 暂停/部件选择/证据透视/覆盖清零；CPU 几何图目视；浏览器热点投影与滑杆观感 UNVERIFIED |
| UJ-6 大气/云/地形/画质 | PARTIAL | `qa-journeys` 太阳−2°/气流/画质/自适应；`qa-metrics` 三档预算；浏览器天空/入云/地平线与 FPS UNVERIFIED |
| UJ-7 来源核对与全键盘 | PARTIAL | `qa-journeys` 15 链接/免责/尺寸冲突/帮助 Esc；`tests/ui/a11y-shell.test.tsx`；浏览器真实 Tab 焦点圈闭与焦点环 UNVERIFIED |
| UJ-8 异常与优雅降级 | PARTIAL | `qa-journeys` 运行时错误恢复 + webgl-unavailable 面板与内联 SVG；`WEBGL_lose_context` 与真实 GPU 重建 UNVERIFIED |
---

## 5. 物理与真实性独立抽检结果

全部数值来自 `docs/evidence/verification/qa-metrics.json`（由 `npx vitest run tests/qa/qa-metrics.test.ts` 生成）：

1. **能量行为**：无动力滑翔 20 s 比机械能初始 136,673.15 J/kg，最大仍为 136,673.15 J/kg（相对增益 0），无非物理增能；15 s 减速板对照（相同进入态 740 m/91 m/s/油门 0.5）全开组开裂角 50°，空速 62.10 m/s vs 关闭组 120.69 m/s，比动能差 **5,354.8 J/kg**、速度差 **58.59 m/s**，真实呈现压差/型阻耗散。
2. **推力—阻力因果**：M1 60 s 基准 430.34 m/s，仅将 `dryThrustPerEngineN` 减半后 362.40 m/s（差 **67.94 m/s**），证明速度由推力/阻力平衡产生而非脚本曲线。
3. **限制行为**：10,000 步满杆/滚转/偏航输入下四元数模长误差 <1e-6、全部核心量有限；手动包线保护下 30 s 峰值 G<9、|AoA|<35°；M3 G≤7.2；M1/M2 无加力与过载上限符合合同。
4. **确定性与固定步**：两实例 M4 20 s 后 `getState()` 逐值相等；`setPaused(true)` 后 120 步状态严格不变；`reset()` 与全新实例 N 步逐值相等；30/60/144 Hz 精确时钟 10 s 位置差 <0.05 m；M4 单步位移比 ≤1.0（无瞬移）。
5. **直接覆写与硬编码遥测搜索**：`src/sim/**` 中 `positionWorldM =` / `velocityWorldMps =` / `orientationWorld =` 命中 0；`src/app/**`、`src/ui/**` 无模拟遥测常量对象；`Math.random(`、`eval(`、`new Function(`、`TextureLoader/FileLoader/ImageLoader` 命中 0；`HudOverlay.tsx` 仅由 `FlightState` 推算速度矢量与姿态刻度。
6. **证据与文案一致性**：15 条来源 URL/标题/访问日期与底稿逐条一致；中英免责与底稿附录 B 逐字一致；M1–M6 精确 `badgeZh` 与 CAP-02 一致；`WS-10C` 段落同句标注「未经任何官方或实测证实」；`WHAT-IF · P2 TVC 假设` 与「非 J-36 已验证性能」出现在 M4 卡片、横幅与摘要；无「官方确认的第六代」「J-36 已服役」肯定句；外链均为 `target="_blank" rel="noopener noreferrer"`，应用不主动 fetch 外链。

---

## 6. 视觉 / UX 实测与未验证项

### 6.1 QA 实际目视（CPU 软件光栅真实几何图，**不是**浏览器截图）

QA 读取并目视了 `docs/evidence/model/` 下 9 张 PNG（详见 `docs/evidence/verification/CAPTURE_BLOCKED.md` §3）：

- **构型符合 P2**：无尾大改型三角、背部 DSI 鼓包 + 两个腹侧 DSI（下唇前掠）、三组横向排布矩形 2D 喷口、每翼 5 片尾缘段、外侧上下开裂叶片在 `m6-airbrake.png` 中清晰分离；无 P1 尾槽、caret、串列主轮或垂尾/鸭翼/外挂。
- **细节**：`canopy-closeup.png` 后缘闭合、双浅青 HUD、两侧金色 EO 与深色 RF 孔径可见；`gear-closeup.png` 与 `underside.png` 可见并排双轮主起与前起双轮、锯齿舱门缝；`nozzle-closeup.png` 三组扁平喷口带暗色内道与细齿。
- **无空白画布/裁剪**：9 张几何图均有完整机体与背景，未见模型部件缺失或明显穿模；软件光栅背景为纯色渐变，其阴影/高光与真实 WebGL 不同。
- **待浏览器复核观察**：`top.png`、`side.png`、`front-quarter.png`、`m6-airbrake.png` 上翼面出现数块纯白矩形亮斑（与 `formation-light-strip` 自发光 `#D8EFE2` 或软件高光一致），在真实光照与色调映射下是否显得突兀需目视确认；座舱盖后缘修复在整合光照下的透明观感仍需浏览器复核。

### 6.2 六张必需浏览器截图（全部 NOT CAPTURED）

overview、机体近景/后部、云+地形/地平线、大机动实时遥测、完整控制/HUD UI、mobile 390×844 —— 均因 `npx playwright test` `Error: spawn EPERM` 未能捕获，状态详见 `docs/evidence/verification/CAPTURE_BLOCKED.md`。以下判据全部 **UNVERIFIED**：空白/黑屏画布、面板遮挡与重叠、亮云上 HUD 可读性、字体实际渲染、11 种 HUD 槽与单位的可视排版、移动端触控目标像素尺寸与横向溢出、4 段电影镜头与 5 机位不撞机/不钻地、WebGL 控制台/着色器错误。

---

## 7. 性能、画质与可访问性

- **Node 物理 CPU**：热身 1,000 步后 5,000 步平均 **0.01534 ms/步**（NFR-005 硬上限 1.5 ms）；固定 120 Hz 下 2 子步/60 Hz 帧的 CPU 占比极低。
- **几何/绘制预算（Node 遍历真实网格）**：

| 档 | 机体 tris / draws | 环境 tris / draws | 云层 / 云实例 | 气流条带 |
|---|---|---|---|---|
| high | 118,318 / 71（≤150k / 130） | 97,370 / 10（≤450k / 65） | 3 / 1,085 | 1,600 |
| medium | 50,524 / 67（≤90k / 85） | 63,006 / 10（≤240k / 45） | 3 / 495 | 900 |
| low | 17,112 / 42（≤45k / 45） | 33,536 / 9（≤120k / 30） | 2 / 160 | 400 |

- **自适应**：220 帧 ×32 ms 输入 high→medium→low 且保持 `adaptiveQuality=true`；单帧 120 ms 尖峰后 40 帧 16 ms 不触发降档。
- **浏览器 GPU 性能 UNVERIFIED**：真实 `renderer.info.render.calls/triangles`（含阴影通道）、DPR 上限、FPS/p50/p95、PMREM 重建纹理增量、冷启动时间均未测得。jsdom orchestrator 中的 `37/116948/128/64` 为固定 fake renderer 计数，**不能**作为性能证据。
- **可访问性**：静态与 jsdom 验证 skip link、aria-pressed、aria-live="off"、按需播报、reduced-motion 属性与 CSS、键盘完成 M6/inspect/help/Esc 与 t7 的 8 项 a11y 单测；浏览器真实焦点环可见性、计算对比度 ≥4.5:1、抽屉焦点圈闭与读屏播报 **UNVERIFIED**。

---

## 8. 缺陷清单（不因评审通过而抑制）

| ID | 严重度 | 问题 | 复现 / 证据 | 建议修复 |
|---|---|---|---|---|
| D-01 | **Blocker（环境阻塞，非产品代码）** | 浏览器与 Playwright 无法启动，7 个 E2E 与 6 张必需截图、全部 WebGL/GPU/像素视觉判据未验证 | `npx playwright test` exit 1 `Error: spawn EPERM`；`docs/evidence/verification/CAPTURE_BLOCKED.md` | 在已授权浏览器/非受限终端按 §9 命令重跑 E2E 并补拍六类截图与真实 `getRenderStats()`，再由评审裁定 |
| D-02 | Medium | 自适应画质算法与需求 §12.2 不符：实现用 60 帧窗口 p95（25/22 ms）+30 样本冷却，合同要求 3.0 s 窗口 p75>24 ms + ≥8 s 冷却 | `src/app/qualityController.ts:38-74`；`qa-physics` 逻辑本身正常降档且无抖动 | 统一实现与需求 §12.2，并同步更新 `docs/integration-notes.md` §6 |
| D-03 | Medium | `webgl-unavailable` 面板文案/恢复标记偏离 §10.2：标题为「当前环境无法启用 WebGL2」而非建议的「当前环境无法启用三维加速」，且显示「可恢复 否」（§10.2 标为 recoverable=true） | `qa-journeys` 无 testDeps 挂载实测 DOM 文本；`src/ui/states/ErrorOverlay.tsx` | 对齐 §10.2 固定标题与可恢复标记，明确「重试初始化」路径 |
| D-04 | Low | 加载阶段进度数值与 §10.1 权重表不一致（boot 0.02/0.06 vs 0.05；world 0.68 vs 0.70；shaders 0.90 vs 0.95；warm-up 0.97 vs 1.0），虽单调且阶段真实 | `src/app/orchestrator.ts:693-828` | 对齐合同阶段完成进度或修订 §10.1 并留批准记录 |
| D-05 | Medium | Should 需求 NFR-010（航空术语键盘可聚焦中英说明）未实现且未登记队长书面延期批准 | `src/ui/**` grep 无术语说明按钮/`<abbr>`，仅 `title` 悬停；`docs/integration-notes.md` 无对应延期说明 | 补键盘可聚焦术语说明组件，或书面批准延期并在发布说明显式列出 |
| D-06 | Low | 768–1023 tablet 沿用放大 compact bottom-sheet，未实现 §11 的 232 px 遥测胶囊（t7 已登记偏差，持续存在） | `docs/integration-notes.md` §9.9；`src/styles/responsive.css` | 实现 tablet 专用遥测胶囊或在验收中书面豁免 |
| D-07 | Low | CSV 导出按钮 title 写「最近 60 s」，FR-009 Should 写「最近 30 s」（功能为超集但文案不符） | `src/ui/AppShell.tsx:120`；`src/app/telemetryBuffer.ts` | 统一窗口口径与文案 |
| D-08 | Low | NFR-001 位置差 <0.05 m 判据对累加浮点时钟敏感：使用 `nowMs += 1000/fps` 累计 10 s 时 30 Hz 与 60/144 Hz 可差 1 个固定步（约 1.69 m @200 m/s）；用绝对时钟 `(i/fps)*1000` 则通过 | `qa-physics` 独立对照实测；`src/app/loop.ts:39-55` 累加器 | 在需求/测试中明确时钟语义或加入一步量化容差说明 |
| D-09 | Low | `tests/ui/cameraRig.test.ts:44-46` 产生 esbuild 警告「Duplicate key "flight" in object literal」 | `npx vitest run` 尾部警告 | 删除对象字面量重复键（测试文件清理） |
| D-10 | Low（视觉观察） | CPU 几何渲染中上翼面出现纯白矩形亮斑（疑编队灯自发光或软件高光）；真实 WebGL 观感未验 | `docs/evidence/model/{top,side,front-quarter,m6-airbrake}.png`；`src/model/materials.ts:106` | 授权浏览器复核，若过亮则调低 `formation-light-strip` emissive |
| D-11 | Info | 15 条来源外链仅做静态与底稿一致性校验，HTTP 可达性未测；研究期部分域名超时（底稿已记录） | `qa-honesty`；`docs/research/j36-source-dossier.md` §1 | 在联网环境点检 S1–S15 可用性 |

---

## 9. 复跑步骤（可复现）

```powershell
# 从工作区根目录执行
npm run build                          # tsc --noEmit && vite build，期望 exit 0
npx vitest run                         # 全仓单测（含 tests/qa），期望 exit 0
npx vitest run tests/qa                # 仅 QA 独立套件，生成 docs/evidence/verification/qa-metrics.json
npx playwright test --list             # 列出 7 tests / 6 files，期望 exit 0
npx playwright test                    # 本沙箱 exit 1: Error: spawn EPERM
```

授权浏览器环境补验：

```powershell
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
npx playwright install chromium
npx playwright test
# 按 docs/evidence/integration/CAPTURE_BLOCKED.md 与 docs/evidence/verification/CAPTURE_BLOCKED.md 清单补拍并记录 getRenderStats()
```

**QA 结论**：证据收集已完成；Node/jsdom/静态与真实几何渲染层面的物理、诚实、核心旅程与几何预算均可复跑证实。因浏览器沙箱阻塞，六张必需截图与所有像素/GPU/响应式/对比度判据仍为 UNVERIFIED，NFR-010 未实现且自适应算法与错误文案存在合同偏差。QA 不将未验证项标为 PASS，发布准入由独立评审决定。
