# RANGE-02 · QA 验证截图阻塞说明（t9）

> **结论：本 DSH 沙箱中未捕获任何浏览器截图；以下六张必需截图全部为 NOT CAPTURED / UNVERIFIED。**
> QA 未目视最终整合 WebGL 画面，也未测得浏览器 FPS、像素布局、GPU 错误或计算对比度。

## 1. 实际尝试与精确报错（2026-12-29 UTC+8，QA t9 attempt 1）

| 命令 | 退出码 | 观测结果 |
|---|---|---|
| `npx playwright test --list` | 0 | 列出 7 tests / 6 files（desktop 1440×900 + mobile 390×844） |
| `npx playwright test` | 1 | stdout: `Error: spawn EPERM`（浏览器/服务进程创建被 DSH Windows 沙箱拒绝） |

此前依赖 lane 已记录的同类阻塞（见 `docs/evidence/integration/CAPTURE_BLOCKED.md`）：

- `msedge.exe --headless=new` exit `-2147483645`（`mojo\public\cpp\platform\platform_channel.cc:187` check failed）；Chrome 回退 exit `-36863`。
- `chromium.launch({channel:'msedge'})` 与 Playwright Chromium 下载均 `spawn EPERM`。
- CUA `APP_APPROVAL_UNAVAILABLE` / captain 发起 Edge 审批 `APP_ACCESS_TIMED_OUT`；captain 指示 t9 不得再等待或重试浏览器。

## 2. 任务要求的六张截图状态

| 要求 | 视口 / 内容 | 状态 |
|---|---|---|
| 1 | overview 整合全景（天空/云/地形/HUD） | NOT CAPTURED（浏览器阻塞） |
| 2 | 机体近景/后部特写（P2 2D 喷口/座舱/开裂舵面） | NOT CAPTURED（浏览器阻塞） |
| 3 | 云+地形/地平线 | NOT CAPTURED（浏览器阻塞） |
| 4 | 大机动实时遥测（M6 / M4 WHAT-IF） | NOT CAPTURED（浏览器阻塞） |
| 5 | 完整控制/HUD UI（1440×900） | NOT CAPTURED（浏览器阻塞） |
| 6 | mobile 390×844 | NOT CAPTURED（浏览器阻塞） |

## 3. QA 实际目视的替代几何证据（不是最终浏览器截图）

QA 独立读取并目视了 t5/t12 生成的 CPU 软件光栅真实几何渲染图（`docs/evidence/model/*.png`，均非 WebGL 截图、无环境/HUD）：

- `rear-quarter.png`：无尾大改型三角、背部 DSI 鼓包、三组矩形 2D 喷口横向排布、每翼 5 片尾缘段；未见 P1 内凹尾槽或垂尾。
- `top.png`：俯视剪影无垂尾/鸭翼/翼尖小翼，翼身融合平滑；背部可见若干浅色矩形面板/光学条。
- `front-quarter.png`：泡泡盖内两个浅青色 HUD 反光、机头两侧金色 EO 与深色 RF 孔径、腹侧 DSI 圆筒形进气道、前起与并排双轮主起。
- `canopy-closeup.png`：座舱盖后缘闭合无明显漏洞（与 captain 对 t12 修复的目视一致），双 HUD、金色 EO、深色 RF 与背部进气道拱形前缘可见。
- `nozzle-closeup.png`：三组扁平 2D 喷口带暗色内道与锯齿调节片；钛灰上调节片，无明显内外错位。
- `m6-airbrake.png`：最外侧上下开裂叶片明显分离并留缝。
- `gear-closeup.png` / `underside.png` / `side.png`：主起并排双轮、前起双轮、锯齿舱门缝、腹侧前掠下唇 DSI 均可辨；`side.png` 与 `top.png` 中上翼面出现数块纯白矩形亮斑（疑为编队灯自发光 `#D8EFE2` 或软件光栅高光），需真实 WebGL 复核观感。

**不可替代项**：上述图像不含云层、地形、天空着色器、HUD 文本排版或移动端布局，不能用于验收 FR-026–FR-029、FR-034–FR-039 与 NFR-002/004/006 的浏览器视觉判据。

## 4. 授权环境下的复现命令

```powershell
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
npx playwright install chromium
npx playwright test
```

浏览器可用后按 `docs/evidence/integration/CAPTURE_BLOCKED.md` 的检查清单补拍六类画面并记录真实 `getRenderStats()`（FPS、p50/p95、draws/tris、pixelRatio、webglRenderer）。
