# RANGE-02 · J-36 飞行试验记录台 — 发布说明

**版本：1.0.0-final · 2026-12-30（UTC+8）**

本次为 t11 最终交付打包，整合 t1–t9 各 lane 产物、t12 机体小修、t13 repair-round-2、t14 复审、t15 repair-round-3 与 t16 round-3 终审 **PASS** 后的状态。**实现代码未在本轮改动**；只更新入口/索引/报告/发布说明与最终证据。

## 交付摘要

- **产品**：J-36（非官方称谓）P2 程序化三维重建 + 120 Hz 6-DOF 飞行动力学 + 程序化天空/地形/三层云/相对气流 + 交互式 RANGE-02 飞行试验台（HUD、纸带、机动、手动、检视、环境、来源、术语、帮助）。
- **最终评审**：t16（round 3）**PASS** — 49 Must：30 PASS / 19 PARTIAL（仅浏览器专属子判据 UNVERIFIED）/ **0 FAIL**；3 Should 全 PASS。详见 [review-report.md](./review-report.md) 与 [final-report.md](./final-report.md)。
- **全量测试**：**40 files / 315 tests passed**（`tests/ui` 16 / 115；含 QA 独立物理/诚实性/旅程套件）。
- **构建**：`npm run build` exit 0（tsc --noEmit + vite build）。**最近产物**：JS `dist/assets/index-DJUxiCVB.js` **1,023.93 kB**（gzip **303.77 kB**），CSS `dist/assets/index-CdcCrn8l.css` **501.82 kB**（gzip **182.68 kB**）；仅 Vite >500 kB 提示。
- **Playwright**：`npx playwright test --list` exit 0，**8 tests / 6 files**；`npx playwright test` 本沙箱 exit 1 `Error: spawn EPERM`，未执行，**无 E2E/浏览器视觉通过声明**。
- **关键证据**：12 张 CPU 软件光栅模型渲染在 [docs/evidence/model/](./evidence/model/)（非浏览器截图）；无最终 WebGL 截图/真实 FPS。最终 t11 测得数字与链接校验见 [evidence/final/final-results.json](./evidence/final/final-results.json)。

## 本轮包含的功能

- 开场 attract 巡航（4 段电影机位，48 s）与跳过运镜；五模式相机（cinematic/chase/flyby/orbit/nose）与防撞/地面净空/view offset。
- Maneuver Lab M1–M6：选卡、开始、暂停、复位、中止；真实阶段/进度；M4 三处 WHAT-IF、M3 提示；M6 为唯一影像支持行为、参数仍为 SIM。
- 辅助手动与触控：W/S/A/D/Q/E、油门 ±0.45/s、X/B/G、P/R/C/L/M/O、H/?、Esc（无弹层且机动运行/暂停时中止改出）；SAS/包线保护；触控摇杆/油门。
- Airframe Inspection：24 部件 / 16 投影热点 / 画布拾取；选中部件 App 层 additive 高亮 + BoxHelper 轮廓（deselect/exit/quality/dispose 清理；Evidence Lens 保持；不改 model）；gear/canopy/TVC、5 组表面滑杆（sbr-l/r、elv-l/r、ctr）和预设。
- 环境与画质：太阳高度、云/云影/气流、风/湍流；high/medium/low；自适应按 3.0 s 时间窗、p75>24 ms、≥8 s 冷却（隐藏/autoLoop=false 排除）。
- 遥测：HUD 20 Hz、60 s 纸带（第三轨 Mach/高度切换 + 每轨当前值/单位）、同源 CSV 导出（Should；60 s 文案注记）、来源/错误恢复。
- 响应式：wide ≥1280 / medium 1024–1279 / tablet 768–1023（56 px 单行头、232 px 折叠胶囊、112 px 横向 168 px 卡条、曲线 tab、恒常 `P2 · 非官方重建`）/ compact <768（390/360 顶栏预算 353 px；glossary 收入状态菜单）；44 px 触控目标。
- Glossary 9 术语（AoA、β、n_z、TAS、Mach、AGL/MSL、TVC、DSI、SAT/卫星估计）；Esc 关闭/焦点归还；compact/tablet 经状态菜单可达。

## 本次修复链（t10 → t16）

- **t10 round 1 → t13 round 2**：RV-01 自适应改 3.0s p75/8s 冷却；RV-02 Esc 中止；RV-03 3D 高亮/分组滑杆；RV-04 纸带通道/当前值；RV-05 WebGL 错误元数据；RV-06 加载权重；RV-07 tablet；RV-08 术语。
- **t14 round 2 → t15 round 3**：RV-09 紧凑顶栏：glossary 移入 `.status-extra`，compact 隐藏装饰 R2 章，预算 85+176+92=353 px ≤360/390/414；e2e/mobile 新增 390/360 boundingBox/不重叠断言；O-07 tablet 来源标记、O-08 contracts/traceability 同步、O-09 44px 触控。
- **t16**：独立复核 **PASS**；确认 RV-01…RV-09 全部关闭，无新可验证 Must 缺陷。
- t15 attempt 1 期间一次工具读取/重写截断造成 `tests/ui/repair-round2.test.tsx` 丢失 4 条 t13 测试（曾显示 310 vs 314）；attempt 2 已原样恢复并保留新 header budget 测试，最终 **315** 测试（详见 [TEST_RESULTS.md](./evidence/integration/TEST_RESULTS.md)）。
- **t11 additive 合同同步**：`stripThirdChannel` 与 `SET_STRIP_THIRD_CHANNEL` 已写入 `docs/contracts.md` F.1 AppState / F.2 默认值 / F.3 / F.4（action 36），[traceability.md](./traceability.md) FR-034 行已记；纯 UI 纸带第三轨，不进五项偏好，无物理副作用。

## 验证与可复现命令

```powershell
npm ci
npm run build
npx vitest run
npx playwright test --list
# 授权浏览器环境（本沙箱不能启动浏览器）：
npx playwright install chromium
npx playwright test
```

本树实测：`npm run build` exit 0；`npx vitest run` exit 0（40 files / 315 tests）；`npx playwright test --list` exit 0（8 tests / 6 files）。`npx playwright test` 失败并非测试断言失败，而是 DSH 沙箱 spawn/Mojo 限制（`Error: spawn EPERM`；另有 Edge/Chrome headless `-2147483645` / `-36863`、CUA 审批超时记录）。**不得把 Playwright list 或 CPU 模型渲染说成 E2E/实时 WebGL 已通过。**

## 已知限制与未验证项

- 浏览器专属 UNVERIFIED：最终真实 WebGL 截图（overview/近景/云地形/机动遥测/完整 HUD/mobile 390×844）、8 条 Playwright E2E 实际执行、真实 shader/控制台、GPU FPS/p50/p95、renderer.info（含阴影）、DPR、GPU/PMREM 计数、六视口真实布局/溢出/对比度/焦点环、真实上下文丢失恢复、高亮/tablet/glossary 最终观感。
- `docs/verification-report.md` 是 **t9 历史快照**；其未决 D-xx/早期 PARTIAL 不代表当前状态；最终以 t16 review 与 [final-report.md](./final-report.md) 为准。
- 尺寸冲突/不确定：P2 外形为 non-official reconstruction；19.812/18.898 m 为带 ±5–8% 编辑区间的 blockout；所有性能/气动/推力/惯量/TVC/机动结果为 SIM；M1–M5 非实测，M4 为 WHAT-IF。
- 12 张 PNG 是 CPU 软件光栅几何渲染，不是浏览器截图，也不含环境/HUD；不能替代最终 WebGL 截图。
- 低优非阻塞注记：FR-009 CSV 按钮 title 60 s vs 30 s（实现导出 60 s）；`app.css` 恢复的压缩尾部（构建/测试通过，后续可读性整理）；t9 QA 历史报告过期。

## 补拍步骤（关闭 UNVERIFIED）

```powershell
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
# 另一受限较少终端：
npx playwright install chromium
npx playwright test
```
在真实浏览器里实测后，把截图写入 `docs/evidence/integration/`（按 [CAPTURE_BLOCKED.md](./evidence/integration/CAPTURE_BLOCKED.md) 的 6 类清单）并记录真实 `getRenderStats()`（draws/tris/p50/p95/FPS/pixelRatio/webglRenderer），随后更新验证报告与评审。不要用 CPU 模型渲染或 fake 计数替代实时浏览器证据。

## 文件与许可

完整索引：[docs/index.md](./index.md)。代码/资产为项目自写与程序化生成；Third-party 见 README 的许可与致谢。**J-36 为非官方称谓，未获官方/厂商认可；非飞行训练或作战工具。**
