# RANGE-02 · J-36 飞行试验记录台 — 最终交付报告（t11）

| 项 | 内容 |
|---|---|
| 版本 / 日期 | 1.0.0-final · 2026-12-30（UTC+8） |
| 交付范围 | P2 唯一构型的程序化三维 J-36 非官方重建、6-DOF 物理驱动演示、程序化世界、RANGE-02 界面、完整测试与文档 |
| 最终评审 | **t16（round 3）verdict = PASS** — [review-report.md](./review-report.md) |
| 评审统计 | 49 项 Must：**30 PASS / 19 PARTIAL（仅浏览器专属子判据 UNVERIFIED）/ 0 FAIL**；3 项 Should 全部 PASS |
| 全量测试 | **40 files / 315 tests passed**；`tests/ui` 16 files / 115 tests（含 QA 独立套件） |
| 构建 | `npm run build` exit 0（`tsc --noEmit && vite build`）；仅 Vite >500 kB 体积提示 |
| 浏览器 E2E | `npx playwright test --list` exit 0（**8 tests / 6 files**）；`npx playwright test` **本沙箱 exit 1 `spawn EPERM` → 未执行、未通过声明** |
| 作者 / 接手 | 原 t11 systems-architect 因积分耗尽未完成；**frontend-lead 接手 t11 attempt 2**（只改文档/证据索引，不改实现） |

---

## 1. 最终交付是什么

一个**可本地运行**的 J-36 P2 程序化飞行演示：同一个 120 Hz 固定步 6-DOF 引擎同时驱动三维机体姿态/作动面/起落架、相机、程序化环境与 HUD/纸带；用户可从开场巡航进入 M1–M6 机动试验、辅助手动、机体检视、环境/画质调节、来源/帮助/术语。默认入口无 SHELL PREVIEW；preview 壳层只在显式 `?shell=1` / 旧测试使用。

### 1.1 可交付工件

| 工件 | 路径 |
|---|---|
| 总入口（中文） | [README.md](../README.md) |
| 导航索引 | [docs/index.md](./index.md) |
| 本报告 / 发布说明 | [final-report.md](./final-report.md) · [release-notes.md](./release-notes.md) |
| 最终证据索引 | [evidence/final/README.md](./evidence/final/README.md) · [final-results.json](./evidence/final/final-results.json) |
| 最终评审 | [review-report.md](./review-report.md) |
| 最终需求追溯 | [traceability.md](./traceability.md)（52 项逐项 final status 与链接） |
| QA 历史快照 | [verification-report.md](./verification-report.md)（**t9；非最终状态**） |
| 12 张 CPU 模型渲染 | [README 视觉证据表](../README.md#关键视觉证据--12-张-cpu-几何渲染图不是浏览器截图) · [evidence/model/](./evidence/model/) |
| 浏览器阻塞/补拍 | [evidence/integration/CAPTURE_BLOCKED.md](./evidence/integration/CAPTURE_BLOCKED.md) |
| 冻结合同 | [requirements.md](./requirements.md) · [architecture.md](./architecture.md) · [contracts.md](./contracts.md) · [visual-direction.md](./visual-direction.md) |
| lane 说明 | [flight-model.md](./flight-model.md) · [model-notes.md](./model-notes.md) · [environment-notes.md](./environment-notes.md) · [visual-system.md](./visual-system.md) · [integration-notes.md](./integration-notes.md) |
| 研究底稿 | [research/j36-source-dossier.md](./research/j36-source-dossier.md) |

## 2. 最终验收状态（t16 终审）

三轮独立评审全部 record：

| 轮次 | 任务 | verdict | 结果 |
|---|---|---|---|
| round 1 | t10 | needs_revision | RV-01…RV-08：自适应算法、Esc 中止、检视高亮/分组滑杆、纸带通道/当前值、webgl 元数据、加载权重、tablet 布局、NFR-010 |
| round 2 | t14 | needs_revision | RV-01…08 全部关闭；新 RV-09（紧凑顶栏宽度）+ O-07…O-09 |
| round 3 | t16 | **PASS** | RV-09 关闭（顶栏预算 353 ≤ 360/390/414）；O-07/O-08/O-09 关闭；无新 Must 回归 |

- 49 项 Must 中 30 项 PASS；19 项为 **PARTIAL（仅浏览器专属子判据 UNVERIFIED）**。PARTIAL 的代码/单测/jsdom/静态判据均通过，但评审有意不把未在真实浏览器验证的像素/GPU/E2E 子判据写成 PASS；这是诚实状态，不是失败。
- 3 项 Should 全部 PASS：FR-009（CSV 导出；按钮 title 60 s vs Should 文案 30 s 低优先注记）、NFR-009（偏好持久化）、NFR-010（GlossaryControl 9 术语 + Esc/焦点归还）。
- `docs/verification-report.md` 为 t9 历史快照（当时 QA 记录含旧 D-xx/早期 PARTIAL）；已关闭 RV-01…RV-09 **不得**按历史快照列为 open。最终权威为 [review-report.md](./review-report.md) 与 [traceability.md](./traceability.md)。

### 2.1 t10 → t13 → t14 → t15 → t16 修复链

| 修复 | 最终实现 | 回归证据 |
|---|---|---|
| RV-01 自适应 | 3.0 s 时间滑窗、p75 >24 ms、≥8 s 已采样时间冷却；hidden/autoLoop=false 不进入窗口；down-only | qualityController.test 6；orchestrator 120×40ms→medium / +240×40ms→low；qa-physics |
| RV-02 Esc | 无弹层且 maneuver running/paused：`MANEUVER_ABORT recover=true` + preventDefault + 清 held；Sheet/术语捕获优先 | inputManager.test 9；HelpSheet 行 |
| RV-03 检视 | App 层 additive 高亮克隆 + BoxHelper（deselect/exit/quality/dispose 清理并 dispose；Lens 保持；**未改 model**）+ 5 组滑杆 sbr-l/r、elv-l/r、ctr | orchestrator highlight lifecycle；repair-round2.test |
| RV-04 纸带 | `AppState.stripThirdChannel` + SET_STRIP_THIRD_CHANNEL；Mach/高度 ALT 切换；live 三轨当前值+单位在 | repair-round2.test；store/controller；docs/contracts F.1–F.4 同步 |
| RV-05 WebGL 错误 | 固定标题「当前环境无法启用三维加速」、recoverable=true、只显示适用按钮、reload 说明 | QA qa-journeys webgl-unavailable 断言；orchestrator metadata |
| RV-06 启动进度 | 完成点 0.05 / 0.40 / 0.70 / 0.95 / 1.0；标签对齐 §10.1 | orchestrator boot progress 序列测试 |
| RV-07 tablet | 768–1023 独立布局：56 px 单行头、232 px 可折叠遥测胶囊、112 px 横向 168 px 卡条、五 tab 含「曲线」、detach0 clear≥50vh；`layoutForWidth` 导出 | repair-round2.test 宽度边界/768 DOM |
| RV-08 术语 | 顶栏/状态菜单内 GlossaryControl；9 术语 + 中文定义 + SIM 限制；Esc 关闭并归还焦点 | repair-round2.test glossary；e2e mobile menu reachable |
| RV-09 紧凑顶栏（t15） | glossary 移入 `.status-extra`；compact 隐藏装饰 R2 mark；预算 85+176+92=353 px ≤360/390/414；44px 目标保留 | repair-round2.test 预算/DOM；e2e/mobile.spec.ts 390/360 boundingBox 在视口且不重叠（浏览器未执行） |
| O-07 tablet 来源 | 胶囊常驻可见 `P2 · 非官方重建` (`tablet-provenance`) | repair-round2.test |
| O-08 合同同步 | docs/contracts AppState/Action/F.2/F.3/F.4（36 actions）与 traceability FR-034 同步 | `grep` 对照 contracts + tests/smoke |
| O-09 触控目标 | compact/tablet 纸带通道按钮 ≥44×44；glossary-close 44×44；菜单 glossary-trigger 44 px 高 | repair-round2.test CSS 断言 |

## 3. 实现摘要（核实要点）

- **物理唯一真值**：`src/sim` 120 Hz 固定步 RK4 四元数 6-DOF；输入仅 `ControlInput`；气动/推进/TVC/阻力/起落架/风场全部来自 sim；共 6 个机动控制器（M1–M6）与 emergency recovery。
- **真实渲染接线**：`src/app/orchestrator.ts` 桶导入 createSimEngine/createAircraft/createEnvironment；FlightLoop → `interpolateFlightState` → aircraft.root 与 `applyVisualState` 实际作动器 → cameraRig → environment.update → renderer.render；无直接位姿动画。
- **遥测诚实**：HUD 20Hz 读 FlightState；纸带/CSV/当前值同 ring；正常态 runtimeAvailable=true，无 preview 章/`--` 假值；fake renderer 统计明确标注非性能。
- **UI/UX**：RANGE-02 视觉系统、本地字体；响应式 wide/medium/tablet/compact；drawer/inert/focus trap/还原焦点；44px targets；Glossary；Sources 15 来源；Help。
- **异常/生命周期**：启动阶段/进度、WebGL2 预检、Shader/世界/机体错误映射、contextlost、sim-nonfinite、ErrorOverlay、retry/reload、resetToAttract、幂等 dispose。
- **实现从未修改**：本次 t11 只改文档/证据索引；此前 t15 未改 sim/model/environment；t13 的 additive contracts 已同步文档。

## 4. 最终验证（本树实跑）

- `npm run build` → exit 0；数值见 [evidence/final/final-results.json](./evidence/final/final-results.json) 与 [release-notes.md](./release-notes.md)（本机 Vite 仅 >500 kB advisory）。
- `npx vitest run` → exit 0：**40 files / 315 tests passed**（`tests/ui` 16 / 115；QA 套件包含在内）。
- `npx playwright test --list` → exit 0：**8 tests / 6 files**（boot-attract、maneuver-lab、manual-flight、inspection、environment-sheets、mobile 两测试）。
- `npx playwright test` → **exit 1 `Error: spawn EPERM`**（本沙箱）；没有 E2E 通过声明。
- 本地 Markdown 链接/路径检查：见 [evidence/final/README.md](./evidence/final/README.md) 与 [final-results.json](./evidence/final/final-results.json)。

## 5. 浏览器专属 UNVERIFIED（仍需授权环境）

- **未捕获**：六类最终实机截图（overview / 机体近景 / 云地形 / 大机动遥测 / 完整 HUD / mobile 390×844）；8 条 E2E 未执行；真实 WebGL shader/控制台、GPU FPS/p50/p95、renderer.info（含阴影）、DPR、GPU 资源/PMREM 计数；真实六视口布局/溢出/重叠、触控目标实测、亮云 HUD 对比、字体实例化、计算对比度、实际焦点环/Tab、prefers-reduced-motion 的 emulateMedia、4× CPU 节流启动、WEBGL_lose_context 恢复；3D 高亮/tablet 排版/glossary 定位最终观感。
- **可用但非最终浏览器证据**：12 张 CPU 几何渲染（模型只有，非 WebGL/HUD/环境截图）见 [README](../README.md) 与 [evidence/model/](./evidence/model/)；jsdom 集成、真实 sim/model/env 构造测试、QA 数学/诚实性/生命周期测试；fake renderer 37/116948/128/64 **不是**性能数字。

### 补拍步骤（授权浏览器/非受限终端）

```powershell
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
npx playwright install chromium      # 若浏览器缓存缺失
npx playwright test                  # 8 tests / 6 files；当前沙箱 exit 1 spawn EPERM
```
随后按 [evidence/integration/CAPTURE_BLOCKED.md](./evidence/integration/CAPTURE_BLOCKED.md) 清单补拍并记录真实 `getRenderStats()`；不要用 CPU 模型渲染或 fake 计数替代实时浏览器证据。

## 6. 剩余限制 / 非阻塞注记

1. **浏览器视觉未验证**：评审的 19 项 PARTIAL 全部因浏览器专属子判据；不是可验证代码失败。
2. **尺寸/性能未知**：J-36 非官方称谓；P2 外形是公开影像的 non-official reconstruction；19.812/18.898 m 是带 ±5–8% 编辑区间的 blockout；所有气动/推力/惯量/TVC/机动结果均为 SIM；不可当实机数据引用。
3. **已知轻微**：FR-009 CSV 按钮 title 60s vs Should 30s（实现导出 60 s，评审注记）；app.css 尾部为恢复的压缩规则块（tests/build 通过，后续可整理）；t9 历史 verification 快照过期（本报告/t16 已取代）。
4. t7 的命名/视觉与 `?shell=1` preview 壳层仍保留用于测试；正常生产入口不显示 SHELL PREVIEW。
5. 无外部网络依赖；15 条来源只读文字与外链；未打包外部照片；字体本地 @fontsource。

## 7. 证据链 / 权威阅读顺序

1. [README.md](../README.md) → 2. [docs/index.md](./index.md) → 3. 本报告 → 4. [review-report.md](./review-report.md) → 5. [traceability.md](./traceability.md) → 6. [release-notes.md](./release-notes.md) → 7. [evidence/final/README.md](./evidence/final/README.md)。

t9 QA 历史： [verification-report.md](./verification-report.md)（只作过程档案）；t16 独立评审是最终 verdict。**PASS 的含义是：可验证 Must 全部成立，浏览器专属子判据仍明确 UNVERIFIED 且列有可复现补拍步骤。**
