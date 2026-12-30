# RANGE-02 · 交付物总索引

本页是 [README](../README.md) 之后的第二入口：按「先看什么 → 功能与证据 → 权威文档 → 评审/历史 → 代码」组织。**最终状态以 t16 独立评审（PASS）与 [final-report.md](./final-report.md) 为准**；t9 `verification-report.md` 是历史快照，不能把其中已关闭的 RV/D 项当作当前 open。

## 1. 最短路径（第一次打开仓库）

1. [README.md](../README.md) — 项目是什么、诚实边界、12 张 CPU 模型渲染、快速开始、功能/键位、已知限制。
2. [final-report.md](./final-report.md) — 最终交付报告（t11）。
3. [release-notes.md](./release-notes.md) — 当前版本、实测命令、构建数字、未验证项与补拍步骤。
4. [review-report.md](./review-report.md) — t16 终审 **PASS**；49 Must 的 30 PASS / 19 PARTIAL-browser / 0 FAIL。
5. [traceability.md](./traceability.md) — 52 项 FR/NFR 逐项实现 / 测试 / 最终状态。

## 2. 最终证据（本轮 t11 真实执行）

| 证据 | 说明 |
|---|---|
| [evidence/final/README.md](./evidence/final/README.md) | 最终证据索引、验证环境、已跑/未跑项、交付工件清单、链接校验结果 |
| [evidence/final/final-results.json](./evidence/final/final-results.json) | 最终命令记录（build / vitest / playwright list）与产物 |
| [evidence/integration/TEST_RESULTS.md](./evidence/integration/TEST_RESULTS.md) | t15 最终测试数字与计数事故恢复记录（40 files / 315 tests） |
| [evidence/integration/CAPTURE_BLOCKED.md](./evidence/integration/CAPTURE_BLOCKED.md) | 最终 WebGL 浏览器截图阻塞、精确错误、复现命令与目检清单 |
| [evidence/model/render-stats.json](./evidence/model/render-stats.json) · [software-render-manifest.json](./evidence/model/software-render-manifest.json) | 12 张 CPU 软件光栅几何渲染（**不是浏览器截图**）的来源与档位统计 |
| [evidence/environment/tier-cost-measurements.json](./evidence/environment/tier-cost-measurements.json) · [README](./evidence/environment/README.md) | 环境 lane Node 成本测量与浏览器限制 |
| [evidence/ui-shell/CAPTURE_BLOCKED.md](./evidence/ui-shell/CAPTURE_BLOCKED.md) · [evidence/verification/CAPTURE_BLOCKED.md](./evidence/verification/CAPTURE_BLOCKED.md) | t7/t9 历史截图阻塞说明（无 PNG 清点） |
| [evidence/verification/qa-metrics.json](./evidence/verification/qa-metrics.json) | t9 QA 指标快照（历史；不代表当前最终状态） |

**PNG 清点（当前）**：共 12 张，全部位于 `docs/evidence/model/`；`docs/evidence/integration/`、`docs/evidence/ui-shell/`、`docs/evidence/verification/` 没有最终浏览器截图。详见 [final-report.md §未验证](./final-report.md#5-浏览器专属-unverified仍需授权环境)。

## 3. 视觉与体验入口

- [README 的 12 张 CPU 渲染表](../README.md#关键视觉证据--12-张-cpu-几何渲染图不是浏览器截图) — 俯视/前后 3/4/侧视/底视/座舱/喷口/起落架/减速板等。
- [visual-direction.md](./visual-direction.md) — 冻结的 RANGE-02 视觉方向（靶场遥测记录纸台概念）。
- [visual-system.md](./visual-system.md) — 实际落地：字体/令牌/布局/组件/响应式（含 tablet）/无障碍/集成与 t15 修正。
- [model-notes.md](./model-notes.md) — P2 外形证据/推断、24 部件、17 物理面、材质/LOD、t12 座舱/喷口小修与已知差距。

## 4. 功能与技术说明

- [requirements.md](./requirements.md) — 42 条 FR + 10 条 NFR（49 Must、3 Should）。
- [architecture.md](./architecture.md) — 模块边界、固定步循环、状态/端口/生命周期、10 步帧流水线。
- [contracts.md](./contracts.md) — Block A 类型/常量、端口、测试钩子；含 t13 additive `stripThirdChannel` / `SET_STRIP_THIRD_CHANNEL` 的 F.1–F.4 同步。
- [flight-model.md](./flight-model.md) — 6-DOF、ISA、气动/推进/TVC、控制分配与 M1–M6；`SA-01..20`。
- [environment-notes.md](./environment-notes.md) — 天空/PMREM、4 环地形、三层云/云影、shared-wind 相对气流与档位成本。
- [integration-notes.md](./integration-notes.md) — 同一飞行循环接线、输入/相机/画质/异常、lifecycle、RV-01..08 §11、t15 §12、已知限制。
- [visual-system.md](./visual-system.md) — 界面组件与响应式（含 t15 紧凑顶栏预算、tablet 来源、44px）。
- [traceability.md](./traceability.md) — 52 项需求 → 实现路径 → 测试/QA 证据 → 最终状态；§5.1 最终链接。

## 5. 研究底稿

- [research/j36-source-dossier.md](./research/j36-source-dossier.md) — 15 条来源、访问日期 2026-12-29、证据/推断/猜测分级、公开影像事实与禁声称清单。

## 6. 评审与验证历史

| 文档 | 当前角色 / 状态 |
|---|---|
| [review-report.md](./review-report.md) | **权威最终评审（t16 round 3）— verdict PASS**；RV-09、O-07、O-08、O-09 关闭；49 Must：30 PASS / 19 PARTIAL（仅浏览器专属）/ 0 FAIL；Should 全 PASS。 |
| [verification-report.md](./verification-report.md) | **t9 历史快照**（旧 D-xx 与早期 PARTIAL；不能把已关闭项当 open；浏览器 blocking 仍与当前一致）。 |
| [integration-notes.md §11–§12](./integration-notes.md) | t13/t15 修复矩阵、t13 test-count incident 说明 |
| [evidence/verification/CAPTURE_BLOCKED.md](./evidence/verification/CAPTURE_BLOCKED.md) | t9 浏览器/截图阻塞历史说明 |

## 7. 源码地图

| 区域 | 关键文件 |
|---|---|
| 入口/应用 | [src/main.tsx](../src/main.tsx)、[src/app/orchestrator.ts](../src/app/orchestrator.ts)、[RuntimeApp.tsx](../src/app/RuntimeApp.tsx)、[store.ts](../src/app/store.ts)、[controller.ts](../src/app/controller.ts)、[loop.ts](../src/app/loop.ts)、[qualityController.ts](../src/app/qualityController.ts)、[inputManager.ts](../src/app/inputManager.ts)、[cameraRig.ts](../src/app/cameraRig.ts)、[testHooks.ts](../src/app/testHooks.ts) |
| 动力学 | [src/sim/SimEngine.ts](../src/sim/SimEngine.ts)、[src/sim/index.ts](../src/sim/index.ts)、[src/shared/contracts.ts](../src/shared/contracts.ts) |
| 机体 | [src/model/index.ts](../src/model/index.ts)、[src/model/createAircraft.ts](../src/model/createAircraft.ts) |
| 世界 | [src/environment/index.ts](../src/environment/index.ts)、[src/environment/createEnvironment.ts](../src/environment/createEnvironment.ts) |
| 交互界面 | [src/ui/AppShell.tsx](../src/ui/AppShell.tsx)、[TelemetryBay.tsx](../src/ui/TelemetryBay.tsx)、[ManeuverRail.tsx](../src/ui/ManeuverRail.tsx)、[InspectionPanel.tsx](../src/ui/InspectionPanel.tsx)、[StripChartCanvas.tsx](../src/ui/StripChartCanvas.tsx)、[GlossaryControl.tsx](../src/ui/GlossaryControl.tsx)、[HotspotOverlay.tsx](../src/ui/HotspotOverlay.tsx) |
| 样式 | [src/styles/tokens.css](../src/styles/tokens.css)、[app.css](../src/styles/app.css)、[hud.css](../src/styles/hud.css)、[responsive.css](../src/styles/responsive.css) |
| 测试 | [tests/ui](../tests/ui)、[tests/sim](../tests/sim)、[tests/model](../tests/model)、[tests/env](../tests/env)、[tests/smoke](../tests/smoke)、[tests/qa](../tests/qa) |
| E2E | [e2e](../e2e)、[playwright.config.ts](../playwright.config.ts) |
| 工具 | [tools/model-preview](../tools/model-preview)（CPU 渲染与授权后 WebGL 截图脚本） |

## 8. 构建/测试/补拍命令

```powershell
npm ci
npm run dev
npm run build
npm run preview
npx vitest run
npx playwright test --list
# 授权浏览器环境：
npx playwright install chromium
npx playwright test
```

当前沙箱：`npm run build` exit 0、`npx vitest run` exit 0（40 files / 315 tests）已实测；`npx playwright test` 为 `Error: spawn EPERM`（未运行、不能声称 E2E/视觉通过）。数字与产物哈希见 [final-results.json](./evidence/final/final-results.json) 与 [release-notes.md](./release-notes.md)。
