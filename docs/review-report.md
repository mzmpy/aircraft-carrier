# RANGE-02 · J-36 飞行试验记录台 — 独立评审报告（t10 复审 · round 3 · 终审）

| 项 | 内容 |
|---|---|
| 评审者 / 任务 | reviewer-2 · t16（attempt 1，attempt_id `0fbe12d0-5d7e-4f90-9fb8-2c27e891cd56`）；接续 t14（round 2）的 needs_revision |
| 被评审对象 | t15 repair-round-3（基于 t13 + t8 整合 + t12 小修）；全产品面 |
| 日期 | 2026-12-30（UTC+8） |
| 依据 | `docs/requirements.md`、`docs/architecture.md`、`docs/contracts.md`、`docs/traceability.md`、`docs/research/j36-source-dossier.md`、`docs/verification-report.md`、`docs/integration-notes.md`、`docs/evidence/**`、**实际源码** |
| 评审改动范围 | 仅本文件 `docs/review-report.md`；未修改 `src/`、`tests/`、`package*.json`、`docs/verification-report.md`。 |

## 0. 终审结论

**verdict = `pass`（status = completed）。**

经过 t10（round 1）、t14（round 2）两轮 needs_revision，全部可验证的 Must 缺陷已修复并经我独立复核；本轮 t15 修复了最后一轮的唯一 fail（RV-09）以及三个低优先项（O-07、O-08、O-09），未引入新的可验证 Must 回归。我独立复跑 `npm run build` exit 0、`npx vitest run` **40 files / 315 tests passed**、`npx playwright test --list` **8 tests / 6 files**。

**通过的含义（重要）**：本结论表示「全部可在本环境验证的 Must 判据成立，且浏览器专属判据已被如实单列为 UNVERIFIED 并附可复现的补拍步骤」。它**不**表示真实 WebGL 画面、GPU FPS、像素级响应式/对比度或 8 条 Playwright E2E 已经通过——这些因 DSH 沙箱阻塞（`npx playwright test` → exit 1 `Error: spawn EPERM`；CUA `getApp('MSEdge')` → `APP_APPROVAL_UNAVAILABLE`）仍未验证，见 §5。

### 0.1 三轮 gate 结果

| 轮次 | 任务 | verdict | 关键 findings |
|---|---|---|---|
| round 1 | t10 | needs_revision | RV-01…RV-08（自适应算法、Esc 中止、检视高亮/分组滑杆、纸带通道/当前值、webgl 元数据、加载权重、tablet 布局、NFR-010） |
| round 2 | t14 | needs_revision | RV-01…RV-08 全部关闭；新发现 RV-09（紧凑顶栏宽度预算溢出）+ O-07…O-09 |
| round 3 | t16 | **pass** | RV-09 关闭（353 ≤ 360）；O-07/O-08/O-09 关闭；无新 Must 缺陷 |

---

## 1. 本轮我独立执行的验证

| 命令 / 动作 | 结果 |
|---|---|
| `npm run build`（tsc --noEmit && vite build） | **exit 0**；JS `index-DJUxiCVB.js` 1,023.93 kB / gzip 303.77 kB；CSS `index-CdcCrn8l.css` 501.82 kB / gzip 182.68 kB；built in 3.38 s；仅 Vite >500 kB advisory |
| `npx vitest run` | **exit 0**；Test Files 40 passed，Tests **315** passed（15.60 s）。per-file 计数核对：repair-round2 5、qualityController 6、inputManager 9、orchestrator 8、qa-physics 11、qa-journeys 8、qa-honesty 5、qa-metrics 1、tests/ui 合计 115 |
| `npx playwright test --list` | exit 0；**8 tests / 6 files**（新增 `mobile compact header fits viewport without overlaps at 390 and 360…`） |
| `npx playwright test` | **exit 1；`Error: spawn EPERM`**（复现阻塞） |
| `docs/evidence/**` PNG 计数 | 12 张，全部是 `docs/evidence/model/*.png`（CPU 几何渲染，t12 时点）；`docs/evidence/integration` 与 `ui-shell` **仍无任何截图** |
| 源码核对 | TopInstrumentBar（Glossary 移入 `.status-extra`）、AppShell（tablet-provenance）、app.css / responsive.css（brand-mark 隐藏、44 px 触控、glossary 菜单样式）、docs/contracts.md / traceability（O-08）、tests/ui/repair-round2.test.tsx（5 条，4 条恢复 + 新 budget 测试）、e2e/mobile.spec.ts（新增 header boundingBox 测试） |
| 独立宽度预算复算 | 用本地 Chakra Petch 700 的 hmtx/cmap 度量（`J-36` = 2.237 em → 19 px 字号 42.5 px + 1.52 px 字距）+ CSS 盒值，见 §2.1 |

我未修改实现或测试；`docs/verification-report.md` 未改。

---

## 2. 本轮 findings 复核

### 2.1 RV-09（high，FR-037）— **已修复**

**修复内容（我读代码确认）**
- `src/ui/TopInstrumentBar.tsx:94-118`：`GlossaryControl` 从 `.status-controls` 直接子节点移入 `.status-extra`。wide/medium 下 `.status-extra` 是内联 flex（`app.css:117`），术语按钮仍可见；compact/tablet 下 `.status-extra` 是点击菜单后才显示的绝对定位弹层（`responsive.css:75-76`），关闭时 `display:none` 不占顶栏宽度。
- `src/styles/responsive.css:379-385`：compact 下 `.brand-mark { display:none }`（aria-hidden 的装饰性 R2 方块）；`.status-extra .glossary-trigger { width:100%; min-width:0; min-height:44px; … }`；`.status-extra .glossary-control { width:100% }`。app.css 旧的 compact `.glossary-trigger{width:44px}` 规则被 specificity 更高的新规则覆盖（(0,3,0) < (0,4,0)）。

**我的独立宽度预算复算（390×844 与 360×800）**
| 列 | 组成 | px |
|---|---|---|
| 品牌（auto，max-content） | padding-left 8 + 隐藏 mark 后的 brand-text 77（Chakra Petch 700 `J-36`@19px = 2.237em×19 = 42.5 + letter-spacing 0.02em×4 ≈ 1.5 → 44；gap 3；`.unofficial-badge` 8px×3 汉字 24 + padding 4 + border 2 = 30） | **85** |
| 模式（minmax(0,1fr)，内容最小宽） | 4 × min-width 44 | **176** |
| 状态（auto） | 暂停 44 + 菜单 44 + padding-right 4（tablet-source-button 与 status-extra 在 compact 为 display:none） | **92** |
| 合计 |  | **353** |

- 390 px：1fr 列 = 390 − 85 − 92 = **213 ≥ 176**，余 37 px；360 px：360 − 177 = **183 ≥ 176**，余 7 px。均不再溢出/重叠。
- 与 round 2 的 426 px 相比，减少的 73 px = 术语按钮移出顶栏（44）+ 隐藏 mark（24 + gap 5）。
- 仍存在的限制：320 px 宽（不在 FR-037 六视口内）预算 177+176=353 > 320，会溢出——不属于验收视口，记录为已知边界。

**测试**：`tests/ui/repair-round2.test.tsx:145-167` 新增第 5 条测试——断言 CSS 规则存在、390/360 下 `app-root` 为 compact、`.status-controls > .glossary-control` 为 null、`.status-extra .glossary-control` 存在、并断言 85+176+92 ≤ 360/390/414。注：该算术断言是「意图记录」，不是真实布局测量（真实测量由新增的 Playwright 测试承担，当前仍被阻塞）。`e2e/mobile.spec.ts:6-79` 新增：`headerControlRects()` 取可见 header 控件，`expectHeaderRectsFit()` 断言每个控件 boundingBox 在视口内且两两不重叠（overlap > 0.5px 即失败），并检查 scrollWidth、菜单内 glossary 可达/打开/Esc 关闭；在 390×844 与 360×800 两个视口运行。该测试 **UNVERIFIED（浏览器阻塞）**，但内容真实、断言具体。

**RV-09 关闭。**

### 2.2 O-07（tablet 身份）— **已修复**
`src/ui/AppShell.tsx:352` 在 tablet 胶囊内新增常驻 `<span className="tablet-capsule__provenance" data-testid="tablet-provenance">P2 · 非官方重建</span>`（在折叠/展开两种状态下都渲染，位于 toggle 按钮之后、body 之前）。tablet 顶栏的 `provenance-bar` 仍隐藏（符合 §11 56 px 单行头），但可见的「P2 · 非官方重建」已在胶囊中恢复。修复测试断言见 repair-round2。**O-07 关闭**（真实排版 UNVERIFIED）。

### 2.3 O-08（合同文档同步）— **已修复**
`docs/contracts.md` 已同步：F.1 `AppState` 新增 `stripThirdChannel: 'mach' | 'altitude'`（line 898），F.2 默认值 `'mach'`（1366），F.3 简单 action 列表（1383）与 F.4 action 表（1409）加入 `SET_STRIP_THIRD_CHANNEL`，no-op 列表（1391）同步，action 数 35→36；`docs/traceability.md:184` FR-034 行记录 additive 变更。`src/shared/contracts.ts` 与文档字段名/类型一致。**O-08 关闭。**

### 2.4 O-09（触控目标）— **已修复**
`app.css:422-423`：compact 与 tablet 的 `.strip-channel-switch button` 均为 `min-width:44px; min-height:44px`；`app.css:434` `.glossary-close { min-width:44px; min-height:44px }`；`responsive.css:384` compact/tablet 菜单内 `.glossary-trigger { min-height:44px }`。**O-09 关闭。**

### 2.5 回归检查

- 全量 315 测试通过，per-file 计数与 round 2（314）+ 新 budget 测试 = 315 一致；t13 的 4 条被截断测试已原样恢复（测试名与我 round 2 读到的 4 条一致），qualityController 6 / inputManager 9 / orchestrator 8 / qa 25 全部仍在。
- `tests/ui/repair-round2.test.tsx` 现为 5 tests；`e2e/mobile.spec.ts` 8 tests/6 files 可列出。
- 我核对了 `.status-extra` 在 wide/medium 仍为 `display:flex`，glossary 在桌面仍内联可达（round 2 的 glossary 测试默认 1440 宽，通过）。
- 未发现新的可验证 Must 回归。

---

## 3. 残余观察项（非阻断；不改变 pass）

- **R-01 · 菜单 Esc 与运行中机动的优先级（low，边界）**：`AppShell.tsx:198` 的菜单 Esc 监听未 `stopPropagation()`。compact/tablet 下 `.status-extra` 菜单打开且机动 running/paused 时按 Esc，会同时关闭菜单（AppShell）并触发 `MANEUVER_ABORT recover:true`（inputManager）。§9.3 要求「优先关闭打开的抽屉/弹层；若无弹层…才中止」。发生条件窄（需外接键盘 + 菜单打开 + 机动运行），不影响主路径；建议后续在菜单 Esc 分支调用 `event.stopPropagation()`（或在 inputManager 判断 `aria-expanded` 的菜单）。
- **R-02 · `app.css` 尾部仍为压缩格式**：第 406 行为 16.8 k 字符的压缩 CSS（round 2 从构建产物恢复的尾部）；花括号平衡、未混入 responsive/hud 规则、构建与测试通过。仅可维护性问题。
- **R-03 · `docs/verification-report.md`（t9）未更新**：仍把 D-02…D-06 列为未决偏差。t13/t15 的修复记录在 `docs/integration-notes.md` §11/§12 与本报告；最终交付（t11）应更新或明确以本报告取代旧 QA 结论，避免交付物内部表述不一致。
- **R-04 · jsdom 宽度预算测试是算术断言**（`expect(85+176+92).toBeLessThanOrEqual(360)`），不是布局测量；真实量测依赖被阻塞的新 Playwright 测试。我在 §2.1 用字体度量独立复算了同一预算。
- **R-05 · 首轮观察项仍在**（均非 Must 失败）：FR-036 判据文字「`<a>` 数量为 15」vs 实现 30 个锚点（每条来源两个链接）；`tests/ui/cameraRig.test.ts:44-46` 重复键 esbuild 警告；`orchestrator.ts` 的 `frameFailureGuard` 死代码；CPU 渲染图上翼面白色亮斑需真实 WebGL 复核；CSV title「60 s」vs Should 文案「30 s」；NFR-001 时钟语义注记。

---

## 4. 逐条 Must 需求终审矩阵（49 项）

图例：**PASS** = 可验证部分成立且无保留；**PARTIAL** = 可验证部分成立，但该条包含的浏览器专属子判据仍 UNVERIFIED（不算通过）；本轮无 FAIL。

| 需求 | 判定 | 依据（三轮累计） |
|---|---|---|
| FR-001 | PASS | 顶栏常驻 `非官方` + `SIM 遥测`；来源抽屉中英免责；tablet 胶囊新增可见 `P2 · 非官方重建`（O-07 修复） |
| FR-002 | PASS | `AircraftVariant` 仅 `'P2'`、无切换器；CPU 几何渲染目视（3×2D 喷口/背1+腹2 DSI/并排双轮/无 P1 特征）；tests/model |
| FR-003 | PASS | 包围盒/无垂尾/无外挂 tests；top/side 目视 |
| FR-004 | PASS | 17 SurfaceId 句柄/排序/缝隙 tests；m6-airbrake 目视 |
| FR-005 | PASS | 双 HUD、EO/RF、并排双轮、锯齿舱门 tests + 目视 |
| FR-006 | PASS | Evidence Lens 着色/恢复/释放 tests |
| FR-007 | PASS | 每帧 `interpolateFlightState` → telemetryBuffer/HUD；无硬编码遥测（源码 + QA 扫描） |
| FR-008 | PASS | 三说 SVG 比例精确；±5–8%/47%/冲突文案 |
| FR-009 (Should) | PASS（文案偏差） | CSV `SIMULATION` 头与列 tests；按钮 title 60 s vs 30 s（低） |
| FR-010–FR-017 | PASS | ISA 锚点、RK4 四元数（误差 <1e-6）、仅初始化边界写 core、TVC 符号/限幅/cos 损失、减速板能量因果、起落架 10 s、暂停/复位、风场确定性；QA 物理与 315 tests |
| FR-018–FR-025 | PASS | 6 徽标精确、M1–M6 闭环、M1 推力减半对照、M2/M3 限制、M4 WHAT-IF 三处、M5 滚转峰、M6 稳定减速带、recovery；Esc 中止已补（RV-02） |
| FR-026–FR-029 | PARTIAL | 纯函数/单元/风场 tests 通过；天空/云/地形/气流画面浏览器 UNVERIFIED |
| FR-030 | PARTIAL | RV-01 修复：3.0 s 时间窗 p75>24 ms、≥8 s 冷却、hidden/autoLoop 排除（我实跑复现）；浏览器 DPR 实值 UNVERIFIED |
| FR-031, FR-032 | PARTIAL | 模式切换/相机 5 机位/净空 tests 通过；真实画布非黑/观感 UNVERIFIED |
| FR-033 | PARTIAL | RV-03 修复：3D 高亮 + 5 组滑杆（tests 通过）；浏览器热点投影/高亮观感 UNVERIFIED |
| FR-034 | PARTIAL | RV-04 修复：通道切换 + 当前值（tests 通过）；纸带非空像素/≤20 Hz 渲染计数 UNVERIFIED |
| FR-035 | PARTIAL | 字体栈/令牌/无紫渐变/focus-visible/safe-area 静态成立；计算样式/截图 UNVERIFIED |
| FR-036 | PASS | 15 条来源（我首轮 web_fetch 15/15 可达）、双语免责、WS-10C 未证实同句、禁止声称清单、只读 P1/P2、30 锚点均 `noopener noreferrer` |
| FR-037 | PARTIAL | RV-07 tablet 布局 + RV-09 顶栏预算修复（353≤360，我复算）成立；六视口真实溢出/触控/画布占比/对比度浏览器 UNVERIFIED |
| FR-038 | PARTIAL | 键盘路径/aria/焦点圈闭/跳转链接/jsdom a11y tests 通过；真实焦点环/计算对比度 UNVERIFIED |
| FR-039 | PARTIAL | reduced-motion 状态/CSS 静态通过；真实 emulateMedia/10 s 运镜 UNVERIFIED |
| FR-040 | PARTIAL | RV-06 修复：权重 0.05/0.40/0.70/0.95/1.0（测试断言）；4× CPU 节流浏览器 UNVERIFIED |
| FR-041 | PARTIAL | RV-05 修复：标题/可恢复=是/reload 说明；WEBGL_lose_context 真 GPU 路径 UNVERIFIED |
| FR-042 | PASS（浏览器拦截 UNVERIFIED） | 无图片/HDR、无远程 Loader、dist 仅本地 assets；model/env Node 工厂通过 |
| NFR-001 | PASS | 绝对时钟 30/60/144 Hz 一致、插值/不连续对齐 tests |
| NFR-002 | PARTIAL | RV-01 修复（实跑）；浏览器 FPS/p95 预算 UNVERIFIED |
| NFR-003 | PASS（浏览器 20× GPU 计数 UNVERIFIED） | 三档 tris/draws 预算内；dispose 20× 零净增长 |
| NFR-004 | PARTIAL | 派生静态组合在预算内；真实 renderer.info（含阴影）/3× 挂载 UNVERIFIED |
| NFR-005 | PARTIAL | 0.0292 ms/step；浏览器 5 s 渲染计数 UNVERIFIED |
| NFR-006 | PARTIAL | JS gzip 303.77 kB ≤1.8 MB；冷启动时间 UNVERIFIED |
| NFR-007 | PASS | tsc exit 0；module-boundaries tests 通过 |
| NFR-008 | PASS（浏览器拦截 UNVERIFIED） | 无 eval/new Function/远程资源/统计脚本；外链仅用户点击 |
| NFR-009 (Should) | PASS | preferences tests |
| NFR-010 (Should) | PASS | RV-08：GlossaryControl 9 术语 + SIM 说明 + Esc/焦点归还；compact/tablet 经菜单可达 |

**统计：Must 49 → PASS 30、PARTIAL 19（仅浏览器子判据未验）、FAIL 0；Should 3 → 全部通过（FR-009 带 60 s 文案注记）。**

---

## 5. 浏览器专属 UNVERIFIED 清单（单列；不当作通过证据）

- 6 张必需截图（overview / 机体近景 / 云地形 / 大机动遥测 / 完整 HUD / mobile 390×844）：**NOT CAPTURED**。
- 8 条 Playwright E2E（含新增 mobile header 不重叠测试）：**未执行**（我复跑 `npx playwright test` → exit 1 `Error: spawn EPERM`；CUA getApp → `APP_APPROVAL_UNAVAILABLE`）。
- 真实 WebGL2 下的 shader 编译/控制台错误、FPS/p50/p95、`renderer.info`（含阴影）calls/triangles、DPR 上限、GPU 资源与 PMREM 纹理计数。
- 六视口真实布局/溢出/重叠（含本轮修复后的顶栏实测）、触控目标实测、亮云上 HUD 可读性、字体实例化、计算对比度、真实焦点环/Tab 顺序、`prefers-reduced-motion` 的 emulateMedia 路径、4× CPU 节流启动遮罩、`WEBGL_lose_context` 真 GPU 恢复。
- 新 3D 高亮的真实观感、tablet 胶囊/卡片条/曲线 tab 的实际排版、术语弹层实际定位、顶栏隐藏 R2 mark 后的品牌观感。
- 所有 `getRenderStats()` 真实值；qa-journeys 的 37/116948/128/64 是固定 fake renderer 计数，**不是**性能证据。

**授权浏览器环境复现（补拍后即可关闭以上 UNVERIFIED）**：
```powershell
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
npx playwright install chromium
npx playwright test          # 8 specs；当前 exit 1: Error: spawn EPERM
```
随后按 `docs/evidence/integration/CAPTURE_BLOCKED.md` / `docs/evidence/verification/CAPTURE_BLOCKED.md` 清单补拍六类截图并记录真实 `getRenderStats()`（draws/tris/p50/p95/FPS/pixelRatio/webglRenderer）。

---

## 6. 物理可信度 / 遥测来源 / 诚实性（终审复核摘要）

- **不是脚本动画**：`SimEngine.step()` 顺序为 控制器/手动 → `sanitizeControllerControl` → `allocateControl` → 限速作动器 → 推力 spool → `integrateRK4` → 燃油/指标/保护；全仓仅 `placeAtScenario`/`placeAtManeuverEntry` 写初态（`SimEngine.ts:329,356`）；控制器只返回 `ControlInput`；`src/sim` 无 `Math.random`/`Date.now`/`performance.now` 调用。
- **遥测来源**：`orchestrator.ts` 每帧 `interpolateFlightState(prev,curr,alpha)` → `telemetryBuffer.push(renderFlight)`；HUD 读 `useThrottledTelemetry(flight)`（≤20 Hz）；纸带当前值读最新 sample；CSV 从同一 ring 生成；UI 中无硬编码遥测常量。
- **能量/因果（我首轮复跑 + QA 独立套件，本轮全量仍通过）**：无动力滑翔 20 s 比能增益 0；减速板 15 s 对照 ΔKE 5,354.8 J/kg、ΔV 58.59 m/s；M1 推力减半 ΔV 67.94 m/s；M4 20 s 两实例逐值相等；暂停 120 步冻结；30/60/144 Hz 位置差 <0.05 m。
- **外形与不确定性诚实**：P2 唯一构型（无尾大改型三角、背 1 + 腹 2 DSI、3×2D 喷口、每翼 5 站位尾缘含外侧开裂叶、并排双轮主起、双 HUD、金色 EO + 深色 RF）；`PART_PROVENANCE` 24 项逐条 grade/sourceIds/detailZh/uncertaintyZh；推断项 C、可见硬件 A；性能数字全部 SIM/未证实；M4 三处 WHAT-IF；`WS-10C` 与「未经任何官方或实测证实」同句；15 条来源我首轮逐条 web_fetch 均 HTTP 200。
- 本轮未改 `src/sim`、`src/model`、`src/environment`（t15 改动仅 UI/CSS/docs/tests/e2e）。

---

## 7. 证据索引（本轮）

- 改动文件（t15）：`src/ui/TopInstrumentBar.tsx`、`src/ui/AppShell.tsx`、`src/styles/app.css`、`src/styles/responsive.css`、`tests/ui/repair-round2.test.tsx`、`e2e/mobile.spec.ts`、`docs/contracts.md`、`docs/traceability.md`、`docs/integration-notes.md`、`docs/visual-system.md`、`docs/evidence/integration/TEST_RESULTS.md`、`docs/evidence/verification/qa-metrics.json`（重生成）。
- 我复跑命令输出见 §1；字体度量沿用 round 2 从 `node_modules/@fontsource/chakra-petch/files/chakra-petch-latin-700-normal.woff` 解析的 advance（upem 1000：J .580 / - .432 / 3 .603 / 6 .622）。
- 未改其他文件；本轮未创建临时文件。
