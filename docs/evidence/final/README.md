# 最终交付证据索引（t11 final）

本目录记录 **t11 最终交付** 在当前工作树上的真实验证结果，供评审/用户快速复核。t16 round-3 独立评审 verdict = **PASS**；本轮只写文档与证据索引，**没有修改实现代码**。

## 1. 最终命令（2026-12-30，当前树实跑）

| 命令 | exit | 实测结果 |
|---|---|---|
| `npm run build` | 0 | `tsc --noEmit` + vite build；built in **3.29 s**；JS `dist/assets/index-DJUxiCVB.js` **1,023.93 kB / gzip 303.77 kB**；CSS `dist/assets/index-CdcCrn8l.css` **501.82 kB / gzip 182.68 kB**；仅 Vite >500 kB 体积提示 |
| `npx vitest run --reporter=dot` | 0 | **40 test files passed / 315 tests passed**；16.29 s |
| `npx vitest run tests/smoke --reporter=dot` | 0 | **4 files / 26 tests passed**；3.45 s |
| `npx playwright test --list` | 0 | **8 tests / 6 files** 被列出（不启动浏览器） |
| `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort` + `Invoke-WebRequest http://127.0.0.1:4173/` | 0 / HTTP 200 | HTML 200；包含 `<div id="root">` 与 `RANGE-02` 标题；一个 module script；测试后已终止预览进程，4173 端口无监听残留 |
| `npx playwright test` | 1（阻塞） | 本沙箱 `Error: spawn EPERM`（t16 复核同）；**未执行浏览器 E2E、未生成最终 WebGL 截图、未声称视觉通过**。详见 [../integration/CAPTURE_BLOCKED.md](../integration/CAPTURE_BLOCKED.md) |

完整机器可读记录：[final-results.json](./final-results.json)。上一轮的测试汇总（t15）在 [../integration/TEST_RESULTS.md](../integration/TEST_RESULTS.md)。

## 2. 证据/截图清点（当前实际文件）

- PNG 文件共 **12** 张，全部是 `docs/evidence/model/*.png` 的 **CPU 软件光栅几何渲染**（t12 时点，非浏览器截图、无环境/HUD）：`top`、`rear-quarter`、`canopy-closeup`、`m6-airbrake`、`front`、`front-quarter`、`rear`、`side`、`underside`、`canopy-open`、`nozzle-closeup`、`gear-closeup`。证据说明：[../model/software-render-manifest.json](../model/software-render-manifest.json)、[../../model-notes.md](../../model-notes.md)。
- `docs/evidence/integration/`：**0 PNG**；只有 [CAPTURE_BLOCKED.md](../integration/CAPTURE_BLOCKED.md)、[TEST_RESULTS.md](../integration/TEST_RESULTS.md)、derived-tier-composition.json 与截图脚本引用。
- `docs/evidence/ui-shell/`：**0 PNG**；只有 [CAPTURE_BLOCKED.md](../ui-shell/CAPTURE_BLOCKED.md) 与 `capture-shell.mjs`（旧壳层捕获入口，t7）。
- `docs/evidence/verification/`：**0 PNG**；QA 历史证据说明与 QA metrics（t9 历史快照）。
- 因此最终 WebGL 画面、真实 GPU FPS/绘制统计、真实像素布局/对比度、8 条浏览器 E2E 全部保持 **UNVERIFIED**；不要用 CPU 模型渲染或 fake renderer 的 37/116948/128/64 代替。

## 3. 最终证据与文档阅读顺序

1. [README.md](../../../README.md) — 项目概览、12 张 CPU 渲染、快速开始、操作、结构、限制、许可。
2. [docs/index.md](../../index.md) — 交付物/证据/源码总索引。
3. [docs/final-report.md](../../final-report.md) — 最终交付报告与修复链。
4. [docs/review-report.md](../../review-report.md) — t16 最终独立评审 **PASS**。
5. [docs/traceability.md](../../traceability.md) — 52 项 FR/NFR → 实现 / 测试 / 证据 / 最终状态。
6. [docs/release-notes.md](../../release-notes.md) — 版本、最终数字、限制与补拍入口。

### 交付工件列表（curated deliverables）

- 入口与导航：[README.md](../../../README.md)、[docs/index.md](../../index.md)、[docs/final-report.md](../../final-report.md)、[docs/release-notes.md](../../release-notes.md)
- 权威评审与追溯：[docs/review-report.md](../../review-report.md)、[docs/traceability.md](../../traceability.md)
- 证据：[docs/evidence/final/README.md](./README.md)、[final-results.json](./final-results.json)、[integration/TEST_RESULTS.md](../integration/TEST_RESULTS.md)、[integration/CAPTURE_BLOCKED.md](../integration/CAPTURE_BLOCKED.md)、[model renders](../model/)
- 技术与 lane 文档：[docs/requirements.md](../../requirements.md)、[docs/architecture.md](../../architecture.md)、[docs/contracts.md](../../contracts.md)、[docs/visual-direction.md](../../visual-direction.md)、[docs/flight-model.md](../../flight-model.md)、[docs/model-notes.md](../../model-notes.md)、[docs/environment-notes.md](../../environment-notes.md)、[docs/visual-system.md](../../visual-system.md)、[docs/integration-notes.md](../../integration-notes.md)、[docs/research/j36-source-dossier.md](../../research/j36-source-dossier.md)
- 可运行源码：[src/](../../../src/)、[tests/](../../../tests/)、[e2e/](../../../e2e/)、[tools/model-preview/](../../../tools/model-preview/)、配置文件与 package lock 位于仓库根。

历史文档说明：[docs/verification-report.md](../../verification-report.md) 是 t9 QA 历史快照；其中已关闭的 RV/D 项不是当前 open findings。最终状态以 t16 review 与 final-report 为准。

## 4. 验证环境与阻塞（如实）

- 环境：Windows x64、Node v22.20.0、npm 10.9.3；DSH 会话沙箱 workspace-write。`npx playwright test` 的 `spawn EPERM`、沙箱浏览器 Mojo 命名管道限制与 CUA 审批记录见 [../integration/CAPTURE_BLOCKED.md](../integration/CAPTURE_BLOCKED.md)。
- 所有命令均在仓库根目录执行；未改 `src/`、`tests/`、`package*.json`（t11 仅交付文档/索引）。
- 链接校验（Markdown 相对路径 + 锚点）：详见 `final-results.json` 的 `linkCheck` 字段（本次 t11 生成后复跑）。

## 5. 最终评审统计

- **t16 round 3：PASS**；49 Must = 30 PASS + 19 PARTIAL（仅浏览器专属子判据，UNVERIFIED）+ 0 FAIL；3 Should 全 PASS。
- 最终关闭的最后一轮 finding：RV-09 紧凑顶栏（353 ≤ 360/390/414）；O-07 tablet 来源；O-08 contracts/traceability 同步；O-09 44px 触控。
- RV-01…RV-08 已在前轮修复并由 t14/t16 复核；三轮记录详见 [docs/review-report.md](../../review-report.md) §0。
