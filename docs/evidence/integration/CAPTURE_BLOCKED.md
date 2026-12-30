# RANGE-02 t8 最终截图 — 本 DSH 会话被沙箱阻塞

> **状态：未截图、未目视检查最终整合画面。** 本目录没有任何 PNG；不要把本文件或任何派生数字当作截图证据。

## 阻塞（此前已实测，t8 遵从 captain 不再重试浏览器）

- DSH Windows 沙箱拒绝子浏览器创建 Mojo/命名管道：`msedge.exe --headless=new` exit `-2147483645`（`mojo\public\cpp\platform\platform_channel.cc:187` check failed），Chrome 回退 exit `-36863`。
- Playwright 自带 Chromium 下载在 t3 已因 `spawn EPERM` 被拒；`chromium.launch({channel:'msedge'})` 在本 shell 同样 `spawn EPERM`。
- CUA（`cua.getApp('MSEdge')` / `'Chrome'`）返回 `APP_APPROVAL_UNAVAILABLE`；captain 发起 Edge 审批后超时 `APP_ACCESS_TIMED_OUT`。t7/t8 均被指示停止重试浏览器，记录阻塞并留入口给 QA/授权终端。
- 因此本次没有运行 `npx playwright test` 的浏览器执行段。可以无浏览器验证的 `npx playwright test --list` 已通过：7 tests / 6 files。

## 待补拍（获得浏览器授权后，自动化脚本会写到本目录）

| PNG | 视口 / 项目 | 内容 | 状态 |
|---|---|---|---|
| `desktop-attract.png` | 1440×900 | 真实运行态 attract，HUD/canvas 可见 | blocked |
| `desktop-maneuver-M6.png` | 1440×900 | M6 固定步推进后的实时遥测/纸带 | blocked |
| `desktop-maneuver-M4-whatif.png` | 1440×900 | M4 WHAT-IF 横幅 | blocked |
| `desktop-manual.png` | 1440×900 | 键盘手动接管后的辅助飞行 | blocked |
| `desktop-inspection.png` | 1440×900 | Airframe Inspection：热点/台架覆盖 | blocked |
| `desktop-sources.png` | 1440×900 | 来源/不确定性抽屉 | blocked |
| `mobile-attract.png` | 390×844 | compact 实装 attract | blocked |
| `mobile-inspection.png` | 390×844 | compact 检视抽屉/热点 | blocked |

## 复现命令（非受限终端 / 已授权浏览器）

```powershell
npx playwright install chromium     # 若尚无浏览器缓存；本会话此前 EPERM
npx playwright test                 # 配置自动启动 127.0.0.1:4173 的 Vite dev server
# 或先构建后用 preview，配套 capture 脚本会写 docs/evidence/integration/*.png
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

`playwright.config.ts` 的 `chromium-desktop` 项目为 1440×900；`e2e/mobile.spec.ts` 用 `test.use` 设为 390×844、`isMobile`、`hasTouch`。`e2e/helpers.ts::openLab` 会等 `window.__J36_TEST__` 报告的 ready 状态，`capture()` 在真实运行态截图到本目录。所有 spec 都断言 pageerror/console.error 为空（favicon 噪声除外）。

## 授权后目视检查清单

- 确认天空/云/地形是真实 3D 画布，不能把 t5 的 CPU 软件光栅模型图当作最终场景截图。
- 1440×900：HUD 数字在明亮云层上可读；模型若隐若现于右侧遥测/左机动栏之间时未被面板切断；底部纸带与说明条不重叠。
- 390×844：无横向溢出；画布满屏；底部抽屉/触控摇杆/热点可点；按钮触控高度足够。
- 检查 4 个 cinematic 镜头、chase/nose/flyby 不穿机体、不钻地；切换无黑屏。
- 记录真实 `getRenderStats()`（draws/tris/FPS/pixelRatio/webglRenderer）并放入本目录；浏览器测量与下文“派生组合”不可混称。
- 已知待观察项（captain/t5 已另行处理）：座舱后缘玻璃修复（t12）是否在整合光照下仍明显；喷口是否过亮。

## 可用的非浏览器证据（不是截图）

- `npx vitest run` 与 `npm run build` 的最终日志/结果见 `docs/integration-notes.md`。
- `tests/ui/orchestrator.test.tsx` 用真实 `createSimEngine`/`createAircraft`/`createEnvironment` 在 jsdom 中走同一 orchestrator；renderer 是注入的测试 stub（其 draw/tri 计数是固定假值，只验管道，不是性能数字）。
- `docs/evidence/model/*.png` 是 t5/t12 的 CPU 软件光栅真实几何图（模型 lane 证据）；不是带环境/HUD 的最终整合截图。
- `docs/evidence/integration/derived-tier-composition.json` 是 lane 实测值相加的静态几何组合，明确标注 derived，不是浏览器 FPS/实帧测量。
