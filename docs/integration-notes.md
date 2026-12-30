# RANGE-02 · t8 整机整合说明

> 结论：真实 6-DOF 引擎、P2 程序化机体、程序化大气/云/地形/气流、五模式相机、键盘/触控输入与 HUD/纸带已接入同一个固定步长飞行循环。默认入口不再挂载 SHELL PREVIEW 存根；正常运行态 runtimeAvailable=true，遥测来自 FlightRuntimePort（同一 SimEngine）。**实际 WebGL 浏览器截图在本沙箱被阻止，视觉确认未验证**，详见 §8 与 docs/evidence/integration/CAPTURE_BLOCKED.md。

## 1. 接线图

```
index.html (#root)
  └─ src/main.tsx  (production auto-mount; ?shell=1 才走旧 preview App；?preview=… 只设初始状态)
       └─ src/app/orchestrator.ts :: mountFlightExperience({container})
            ├─ createAppStore(loadPreferences + initialQuality + preview overrides)
            ├─ createAppController(store, flightPort, scenePort)
            ├─ React root → src/app/RuntimeApp.tsx → AppShell
            │     ├─ runtimeSlot = <canvas data-testid="viewport-canvas"> (隐藏到 ready)
            │     ├─ useThrottledTelemetry(port) 20 Hz ← FlightState（非插值）
            │     ├─ useManeuverRun(port) 4 Hz ← ManeuverRunState
            │     ├─ samples (useSyncExternalStore) ← ring buffer ≤5 Hz 通知
            │     └─ projectPart(id) → HotspotOverlay 真实 3D→屏幕投影
            └─ start(): createSimEngine / createAircraft / createEnvironment
                 └─ createFlightLoop({engine, onFrame, getTimeScale, requestFrame…})
                      └─ 每帧：interpolateFlightState(prev,curr,alpha)
                           → aircraft.root.position/quaternion
                           → aircraft.applyVisualState(actual actuators/TVC/gear)
                           → cameraRig.update(mode, flight, renderOrigin, visibleRect)
                           → environment.update(camera world pos, origin, atmosphere, wind, time, quality…)
                           → renderer.render(scene, camera)
                           → telemetryBuffer.push(renderFlight); syncRunFromEngine(); adaptive sample
```

- **唯一物理源**：`src/sim` 的 `createSimEngine`（桶导入 `../sim`）；`step(FIXED_DT_S)` 由 `src/app/loop.ts` 的 FlightLoop 以 120 Hz 固定步推进，最多 8 子步/帧、帧间隔 clamp 0.1 s。
- **唯一渲染源**：同一个 Three.Scene；`aircraft` 与 `environment` 均来自各 lane 的桶（`../model`、`../environment`），未在 app 内重写几何、气动或环境系统。
- **状态源**：所有用户操作 → AppAction → store reducer → controller 调用 FlightRuntimePort / ScenePort。HUD、纸带、CSV、sim-clock、清单均读同一 FlightState 快照/环形缓冲；正常模式无硬编码遥测。
- **场景世界**：以 `renderOrigin = {x,z}` 重基于 5000 m 网格；y 不平移。当飞机水平距离原点 >20 km 时重基，同时 `cameraRig.shiftOrigin` 等量平移相机/目标，环境接收世界坐标。渲染飞机局部坐标 = 世界 − origin。
- **默认进入 attract**：`createInitialAppState().mode = 'attract'`；引擎默认也处于 attract 闭环自驾。为了截图/浏览，`?preview=maneuver|manual|inspect` 只改初始 AppState；若选中的 maneuver 尚无 running/paused run，引擎保持 attract 演出直到按下 `MANEUVER_START`（随后 `startManeuver` 立即切 maneuver）。
- **预览兼容**：`src/main.tsx` 仍导出 `mountApp` / `App` 的 t7 preview session，`?shell=1` 或旧 mount smoke 使用；生产 auto-mount 调用 `mountFlightExperience`。`tests/smoke/mount.test.tsx` 不需改。

## 2. 启动 / 生命周期

- 启动阶段（`BOOT_PROGRESS`）：`boot`（完成值 **0.05**，label 初始化试验记录台）→ `building-airframe`（0.40，构建 P2 程序化机体；真实 createAircraft）→ `building-world`（0.70，生成大气、云层与地形；createEnvironment）→ `compiling-shaders`（0.95，编译材质与着色器；`compileAsync` 若可用，失败映射 `shader-compile-failed`）→ `warming-up`（**1.0**，预热物理与首帧）→ 首帧渲染 → `RUNTIME_AVAILABILITY true` → `BOOT_READY`（phase ready, progress 1）。阶段开始时保持上一完成值，阶段完成时落下一个 §10.1 固定点；orchestrator test 断言每个阶段最后值及去重后的进度序列 `[0.05,0.40,0.70,0.95,1.0]`。
- 初始 LoadingOverlay 在 React 挂载时就显示，不遮挡不可见 canvas；canvas ref 挂载早于 renderer 构建（`.runtime-slot.is-hidden` 直到 ready），避免“需要 ready 才挂 canvas 才可 ready”的死锁。
- `start(): Promise<void>` 幂等；在 ready 或致命错误面板已显示后 resolve。错误由 `controller.dispatch(APP_ERROR)` 进入 t7 已有 ErrorOverlay；不抛出未处理异常。
- 错误码：`webgl-unavailable`（先探测 WebGL2，缺失显示可读面板；固定标题「当前环境无法启用三维加速」，`recoverable=true`，面板说明重试初始化会重新载入页面再次探测三维加速；无 quality/reset 按钮）、`context-lost`（canvas `webglcontextlost` → pause + 面板，按钮可 `forceContextRestore`）、`airframe-build-failed`、`environment-build-failed`、`shader-compile-failed`、`sim-nonfinite`（每帧检测 FlightState 有限性，失败 pause + 面板）、`unknown`。
- 恢复：
  - `onResetFlight` → orchestrator `resetToAttract()`：engine.reset → mode attract → 清纸带/环 → loop 重启 → 重新渲染；清除 error 状态。ManeuverLab 错误/回退与 ErrorOverlay 都使用它。
  - `onRetryQuality(tier)`：带 error 时降档（`SET_QUALITY`）、恢复 adaptive 开关、context-lost 时 `forceContextRestore`、清错并重启 loop；ready 后有效。
  - `onRetryBoot`：ready 时清错恢复（context-lost 先调 `forceContextRestore`）；如果 boot 阶段就失败（尚无 world，含 webgl-unavailable）则调用页面 reload 作为整页恢复。WebGL 错误面板的 `error-retry-note` 明确写出“重新载入页面、再次探测 WebGL2”；此为可用但保守的恢复路径，没有自动重建半成品 world。
- `dispose()` 幂等：stop loop → detach input/pointer/resize/context listeners → unsubscribe prefs → remove test hooks → cameraRig.dispose → environment.dispose → aircraft.dispose → React unmount → renderer.dispose / forceContextLoss。释放后清数组/监听器，`getTestApi()` 变 null。
- **可见性**：store 的 `timeScale` 每帧由 FlightLoop 的 getter 读取；paused 由 engine.setPaused；页面切后台时 inputManager 清 held stick；窗口 blur 同理。没有在帧内重建组件。
- `syncRunFromEngine` 约 4 Hz 把 phaseId/progress/status 写回 `MANEUVER_RUN_UPDATED`（状态/阶段变化立即）；phase UI、完成/失败摘要都跟真 run 同步。

## 3. 控制

| 范围 | 输入 | 行为 |
|---|---|---|
| 舞台聚焦（Tab 或点击舞台） | W/S、↑/↓ | 推杆低头/拉杆抬头（俯仰 −/+）；有效杆量会先切 manual（SET_MODE），再由 flight.setManualInput 输入辅助控制律 |
| 舞台聚焦 | A/D、←/→；Q/E | 左/右滚；左/右偏航 |
| 全局（非文本/select/contenteditable；抽屉打开时不接管） | =/PageUp；−/PageDown | 按住油门 ±0.45/s，clamp 0..1；由 inputManager.update 每帧送入 |
| 全局 | X / B / G | 加力 / 减速板 / 起落架命令切换（物理分配在 engine；加力仍受 85% MIL 门限） |
| 全局 | P | 暂停/继续（inspect 状态下忽略，保持物理冻结） |
| 全局 | R | maneuver 模式 → MANEUVER_RESET；否则完整 resetToAttract |
| 全局 | C、L、M、O | C 循环 cinematic→chase→flyby→orbit→nose；L Evidence Lens；M 切 manual；O airflow 开关 |
| 全局 | H / ?、Esc | H/? 打开或关闭帮助（帮助打开时也生效）。Esc：优先由打开的 Sheet/术语 popover 关闭并归还焦点；**无弹层且 lastManeuver.status 为 running/paused 时，派发 MANEUVER_ABORT recover=true，preventDefault，清临时杆量**；idle/无机动不触发 |
| 触控（compact manual） | 摇杆 pointer drag、油门 range、偏航按住、减速板/起落架按钮 | 通过 TouchFlightControls 写同一 flight.setManualInput；摇杆松手回中；无物理旁路 |
| Orbit | 拖空白舞台、滚轮、camera nudge 按钮 | OrbitControls 只在 cameraMode=orbit 启用；minDistance 18 m、maxDistance 1800 m、极角受限；nudge 8°/6° / zoom |
| 文本/表单焦点 | 所有飞行字符键 | 忽略；modifier keys 不触发。Esc 在上述无弹层机动状态仍会中止（符合 §9.3），其余情况下作为文本输入键不拦截 |
| 术语（NFR-010） | 顶栏「术语」按钮 + pointer click | `GlossaryControl` 弹层列出 AoA、β、n_z、TAS、Mach、AGL/MSL、TVC、DSI、SAT/卫星估计及 SIM 限制说明；可 Tab 聚焦按钮并 Enter/Space 打开；Esc 或关闭按钮关闭并归还焦点 |

输入策略细节：inputManager 保护 `input/textarea/select/[contenteditable]` 与按钮焦点；角色键仅在 `body`、`[data-flight-keys="true"]` 舞台或舞台 canvas 上生效。窗口 blur/visibility detach 时清 held。`InputManager` 只产生 ControlInput patch；不直接改姿态/创建 telemetry。

## 4. 用户旅程（全部已接实装运行时）

- **Opening attract**：真实 SimEngine attract 闭环自驾 + 程序化世界 + 四段电影镜头（11/12/12/13 s，共 48 s；见 §5）。`skip-intro` 只将 cameraMode 设 chase（store pure action + cameraRig setMode），不重置飞行/不切 mode。已用 jsdom orchestrator 验证 attract live + skip。
- **Maneuver Lab**：左栏 M1–M6 真实 `MANEUVER_CATALOG`（徽标/说明/WHAT-IF 都来自冻结 contracts）。选择卡后开始 → engine.startManeuver → 同一 fixed-step 控制器 → 真实 run phase/progress → HUD/纸带/FieldNotes 读取真值；reset → engine.resetManeuver（paused=true、时间 0、回到 entry），纸带清空。M4 启动后 card/banner/summary 三处 WHAT-IF 由 t7 已有条件渲染继续生效，orchestrator 测试验证真实 M4 run；M3 物理研究 notice 同样保留。M1/M2/M5/M6 同一路径。
- **Assisted manual**：header 模式按钮或 M 键/杆量接管 → SET_MODE manual → engine.setMode manual → inputManager/触控写 ControlInput → 引擎 SAS/包线保护（默认 manualSettings 读自 store）→ FlightState → HUD。键盘与触控都只到 flight.setManualInput；未使用直接 transform 动画。jsdom orchestrator 验证键盘 S 实际抬高 pitch；mobile E2E 覆盖触控拖动/油门。
- **Airframe Inspection**：SET_MODE inspect → engine paused、cameraMode orbit、paused badge；画布点击 raycast 拾取（`airframePartId` 祖先）与 16 个真实投影热点 `HotspotOverlay`（数据来自 `projectPart`，优先级 grade 样式；selected/hover/focus 显示全名）；清单 24 项（含非热点段）可选。**选中部件三维高亮**由 app 层 `syncPartHighlight` 实现（不改 src/model）：从选中 part 克隆一个共享几何的淡琥珀 additive 叠加网格（`J36_PART_HIGHLIGHT`，raycast 关闭）+ 深度无关 `BoxHelper` 外轮廓；不参与物理、不进入遥测。取消选择/退出 inspect/切换 quality（几何重建前）/dispose 都调用 `clearPartHighlight`，dispose overlay material 与 helper geometry/material；Evidence Lens 只改原机材质，高亮叠加保持并在取消时释放（有 orchestrator 断言 `materialDisposed/helperActive/meshCount`）。检视 rig 的 gear/canopy/surface preset/TVC 覆盖通过 `mergeInspectionVisual`/applyVisualState 驱动真实模型枢轴（不改 FlightState）；覆盖变化会清掉并下一帧重建高亮克隆以免枢轴陈旧。**分组滑杆**：`sbr-l`、`sbr-r`（0–55°）、`elv-l`、`elv-r`、`ctr`（−25…+25°），每个为可聚焦原生 range，变更派发该组每个 surface 的 `INSPECT_SET_SURFACE`；单面覆盖也可用。inspection-rig-reset 恢复跟随；退出 inspect 清覆盖与高亮。
- **Environment/quality**：太阳高度、云/云影/气流开关、风、turbulence、quality tier、adaptive toggle 都写 AppState；下一帧 environment.update 接收最新 flags/sun/wind/quality；场景真实重建 LOD（setQuality）、renderer pixelRatio/size、camera aspect。设置里的 quality 是手动档，会关闭 adaptive；重新开 adaptive 可再自动降档。
- **Sources/Help/Settings**：t7 已有 Sheet 焦点圈闭/Esc/inert/归还焦点；HelpSheet 现按 runtimeAvailable 切换成实装文案（原有 preview 文案保留给 shell=1/测试）。Sources/尺寸冲突/15 来源均读冻结 contract；Settings 显示 RUNTIME ATTACHED。**Glossary（NFR-010）**：顶栏「术语」按钮打开 `GlossaryControl`（role dialog、aria-expanded/aria-controls），含 9 条定义 + SIM 限制；Esc 捕获阶段关闭、阻止触发机动 abort、焦点归还按钮（repair-round2.test 覆盖）。
- **Strip chart（FR-034）**：第三通道 `stripThirdChannel: 'mach' | 'altitude'` 存入 AppState（新增 action `SET_STRIP_THIRD_CHANNEL`，不进五个持久化偏好），纸带标题/图例有 Mach/高度 ALT 切换按钮（`aria-pressed`），`drawChannels` 与空状态同步更换第三轨；live 图例为三轨显示最新数值+单位（`strip-current-g/aoa/mach|altitude` 读最新 sample；G、°，Mach / m）；切换 action 纯 reducer，无物理副作用。
- **Tablet 768–1023（FR-037 / §11）**：`layoutForWidth` 导出四档（≥1280 wide、1024–1279 medium、768–1023 tablet、<768 compact）；AppShell tablet 分支不上 side rail/telemetry bay：56 px 单行 header（brand+短模式标签+SIM+状态按钮，来源图标 aria-label、菜单）、232 px 右上可折叠遥测胶囊（默认 Mach/ALT/G 三值条，expanded max 46vh，`tablet-capsule-toggle`）、机动模式下 112 px 横向吸附卡条（168 px 卡宽，`tablet-rail`）、底部抽屉新增第 5 个「曲线」tab 内嵌纸带；detent 0 收起时舞台 clear 高度 ≥50vh，detent 1 半屏/2 展开；shared compact CSS 通过 `:is([data-layout="compact"], [data-layout="tablet"])` 复用并有 tablet 覆盖。宽度选择与 jsdom DOM 断言在 repair-round2.test。已知无像素/浏览器确认。
- **CSV**：`buildTelemetryCsv` 从真实 ring/history；默认 sample 仅含 push 的 interpolated FlightState。导出 Blob/download 在浏览器可触发；jsdom 下若 URL.createObjectURL 不存在则安全 no-op，不抛错。

## 5. 相机（src/app/cameraRig.ts）

- 5 个 CameraMode（与 contract 一致）：`cinematic`、`chase`、`flyby`、`orbit`、`nose`。`Chase` 用仅航向的 yaw 帧取机后上方（长度/翼展比例）→ 看前方；roll 只 mild follow，不会让镜头乱滚。
- Cinematic 四段（sim time modulo 48s）：地面长焦侧后通场 (FOV26) → 尾后 3/4 三喷口 (32) → 云上高空侧影 (28) → 俯视改型三角/三喷口 (30，top-up)；段内位置平滑，段间硬切是导演节奏；用户 camera button/click 优先于下一帧 autoplay，C 可循环。reduced-motion 时 cinematic 行为回退为稳定 chase（无自动切镜/摇摄，直接对齐），其他 modes 的 smoothing 也关闭为直接定位。
- `flyby`：默认地面观察点 (95, terrain+6, −650)，若飞机水平距离 >6 km，自动移到飞机附近 (pos+130,+170) 上方地形+6 m 的地面站；FOV 22 long lens。
- `nose`：机头前上方 26 m + 3 m，机体系朝向锁定（用于鼻锥/领航视角），near 0.12、FOV58；没有 cockpit 遮挡几何，因此本作没有做座舱内视角（任务允许 nose-or-cockpit-or-orientation）。文档需诚实：以机头前上方取向视角替代 cockpit-inside。
- **防穿/防撞**：每帧先 ground clamp（所有模式 y ≥ 地形/海面 + 2.5 m，flyby 3 m；`sampleTerrainHeightM` 以真世界 xz 计算）；非 nose 模式再做机体膨胀 AABB 推出（span+2 m、y ±6.5 m、length ±2 m；从 CG 方向推出到框外 +3 m），随后 lookAt target。Orbit minDistance=18>半长并同样跑 ground/pushout。chase 与 cinematic 的初始距离约 62/50+ m；jsdom 相机 tests 对 4 个 shots、chase、flyby、nose、低空和 orbit 的 clearance 做了断言。
- **可见区取景**：viewport 全屏，用 `.stage-clear` 的 bounding rect 算可见中心；若与全屏中心偏差 >0.6 px，`camera.setViewOffset(fullW,fullH, visibleCenter−fullCenter,…)` 把主体放到未被左栏/右栏/底纸带遮住的舞台中央；缩到全屏则 clearViewOffset。390 手机用底部 sheet 的 clear rect，竖直 offset −~129 px。ResizeObserver+window resize 更新 renderer size/pixelRatio/aspect。
- `nudgeCamera` 仅 orbit 生效（8°/6°、zoom ×.85/1.18），限制同 OrbitControls；`resetCamera`、`focusPart` 保留端口（focus 实际通过 state.selectedPartId 在 orbit 每帧切换 target 实现）。
- 相机 rig 只读 interpolated FlightState 与真实 aircraft root 位置；不是预烘焙轨道动画。

## 6. 质量 / 性能

- 共用 `QUALITY_TIER_SPECS`；aircraft.setQuality / environment.setQuality / renderer.setPixelRatio+setSize 同步。Environment 内部会按 tier 切云层、云影贴图、地形环、airflow 实例；aircraft 按 high/medium/low 切 LOD。
- **adaptive（§12.2 修订实现）**：`createAdaptiveQualityController` 用真实帧时间累计的 **3.0 s 滑动窗口**（`ADAPTIVE_WINDOW_MS=3000`，只保留窗口内 frame 样本，按时间非固定帧数）；窗口满 3 s 且 **p75 > 24 ms**（`ADAPTIVE_P75_THRESHOLD_MS=24`）才降一档，两次自动降档间至少 **8 s 的已采样真实帧时间**（`ADAPTIVE_COOLDOWN_MS=8000`）；仅 high→medium→low，不自动升。orchestrator 的 `sampleTimeFrame` 只在 `loop.isAutoLoop()` 为 true 且 `document.hidden` 为 false 时喂样本，并在 `autoLoop=false`/隐藏/visibilitychange 时清空 `lastFrameWallMs` baseline，避免把暂停或后台间隔计入（`getAdaptiveSnapshot` 仅内部 driver 测试可见，用于断言 autoLoop=false 后 windowDuration 不增长）。manual `SET_QUALITY` 关闭 adaptive；自动降档用 `SET_QUALITY` + 恢复 `SET_ADAPTIVE_QUALITY true`，`applyQuality` 对同一 tier 不重置 controller。测试：0.8–1.0 s 26 ms 不降档；连续 26 ms 在 t≥3000 才 high→medium、事件间隔 ≥8000 ms 才 low；17% 60 ms 离群 + 快帧 ⇒ p75≤24 不降（p95>24）；orchestrator 经 driver 注入 120×40 ms 到 medium、再 240×40 ms 到 low，并验证 autoLoop=false 不采样。`getRenderStats` 的 p50/p95 仍是最近 180 帧展示统计，不用于自适应判定。
- **统计 honesty**：`getRenderStats()` 返回真实 renderer.info 的 calls/triangles + memory geometries/textures（渲染后读取，含 shadow pass 如果 renderer 统计）、pixelRatio、frameTime p50/p95、最近≈1 s 的 fpsRolling（不足 8 帧为 0）、renderOrigin、droppedSimTimeS、webglRenderer、inCloudFactor、visibleStageRectPx。这些只在本浏览器运行时有意义，本次**没有浏览器实帧测量**。
- **派生静态组合（非实帧）**：t5/t12 模型 high=118,318 tris /71 draw estimates，low=17,112/42；t6 环境 high=97,370/10，low=33,536/9 → 不含 shadow/helper 的相加 high≈215,688 tris /81 draws，low≈50,648 /51。这是 lane 实测值相加，明确不是 integrated renderer 观测；JSON 见 docs/evidence/integration/derived-tier-composition.json。jsdom orchestrator 的 fake renderer 固定输出 37/116948/128/64 只证明 getRenderStats 管道，禁止当性能证据引用。
- jsdom 测试不需要 GPU：只测状态/相机/真实 sim/model/env 构造逻辑；真实 WebGL shader/GPU FPS/像素外观仍需授权浏览器复测。Build chunk ~1.0 MB minified (gzip ~299 kB) warning 只是 Vite size advisory，未做手工分包；可后续优化。

## 7. 新增 / 改动的集成文件

- 新增 `src/app/orchestrator.ts`、`cameraRig.ts`、`inputManager.ts`、`qualityController.ts`、`testHooks.ts`、`RuntimeApp.tsx`、`src/ui/HotspotOverlay.tsx`、**`src/ui/GlossaryControl.tsx`**（t13）。
- 改 `src/main.tsx`（生产 auto-mount 真实 orchestrator，保留 preview/test harness）；`src/ui/ViewportStage.tsx`（full-bleed runtime-slot 挂载/隐藏、stage preview fallback、水印一直保留）；`StagePreview.tsx`（水印移到 stage）；`src/ui/hooks.ts`（availability 变成 true 后重启 20 Hz/4 Hz 轮询）；`AppShell.tsx`（projectPart/HotspotOverlay、live copy 条件）；`HelpSheet.tsx`、`InspectionPanel.tsx`、`ManeuverRail.tsx`、`StripChartCanvas.tsx`（去除实装态的旧 preview 文案；preview fallback 保留）；`src/styles/app.css` 追加 runtime slot/hotspot 样式。
- Playwright：`playwright.config.ts`、`e2e/helpers.ts`、`e2e/boot-attract.spec.ts`、`maneuver-lab.spec.ts`、`manual-flight.spec.ts`、`inspection.spec.ts`、`environment-sheets.spec.ts`、`mobile.spec.ts`。
- Tests（t13 更新后）：`tests/ui/qualityController.test.ts`（6）、`inputManager.test.ts`（9，新增 Escape abort）、`cameraRig.test.ts`（10）、`orchestrator.test.tsx`（8，新增 boot 权重、高亮生命周期、autoLoop 排除）、**`tests/ui/repair-round2.test.tsx`（4：宽度布局、术语弹层、纸带切换/当前值、分组滑杆）**。另更新 `tests/ui/a11y-shell.test.tsx`（selector alias 断言）、`tests/ui/sheets.test.tsx`（Esc 中止文案）、`tests/qa/qa-physics.test.ts`（§12.2 时间窗）与 `tests/qa/qa-journeys.test.tsx`（webgl-unavailable 可恢复=是/固定标题/重新载入说明）。
- Docs/evidence：本文件、`docs/evidence/integration/CAPTURE_BLOCKED.md`、`derived-tier-composition.json`。
- 未修改 src/sim、src/model、src/environment、docs/research、docs/requirements.md、docs/architecture.md、docs/contracts.md、tests/smoke；package.json 无需新依赖。

## 8. 测试 / 命令（最终可跑结果）

最终复核（本轮）：

- `npm run build` → exit 0；`tsc --noEmit` + vite build 通过（Vite 只提示 1 MB chunk advisory）。
- `npx vitest run` → **40 test files, 315 tests passed**（t15 repair round 3 之后；含更新后的 QA tests 和恢复的 4 条 t13 测试）。
- `npx vitest run tests/ui` → **16 files / 115 tests passed**；console.error guard 仍启用。
- `npx playwright test --list` → exit 0；**8 tests / 6 files** 被列出（新增 mobile header boundingBox 测试）。
- `npx playwright test` / 浏览器的 screenshot：**未运行**。沙箱 Mojo 命名管道/审批阻塞见 evidence；没有声称通过 E2E 或视觉检查。

覆盖映射：

| 验收旅程 | 无浏览器可执行测试 | Playwright spec（待浏览器） |
|---|---|---|
| 真实 boot / HUD / stats / canvas | orchestrator boots…（真实 createSimEngine/createAircraft/createEnvironment + 注入 jest stub renderer） | boot-attract |
| attract / skip / camera modes | orchestrator + cameraRig tests；UI preview tests | boot-attract |
| maneuver select/start/pause/reset + WHAT-IF | orchestrator M6 180 fixed steps / pause / reset；t7 mode tests；现有 contracts tests | maneuver-lab |
| manual keyboard + touch | orchestrator keydown S → real pitch change；inputManager tests | manual-flight / mobile |
| inspect orbit/zoom/hotspots/gear/canopy/surfaces/TVC | orchestrator inspect projection + overrides + blocked physics；cameraRig orbit tests | inspection / mobile |
| environment flags/sun/quality/adaptive | orchestrator env actions + injectFrameDurations；UI env tests | environment-sheets |
| help/sources/settings + H toggle/Esc | inputManager tests + t7 sheet tests | manual-flight/environment-sheets |
| error/recovery/dispose | orchestrator triggerError → ErrorOverlay button → resetToAttract；dispose test | （E2E 可扩展，本次未单独写） |
| mobile 390×844 | t7 compact tests（DOM/jsdom） | mobile.spec.ts（390×844、isMobile、hasTouch） |
| tablet 768–1023（t13） | repair-round2.test：layoutForWidth 四档 + 768 DOM 胶囊/rail/曲线 tab | （未另写 tablet playwright spec） |
| NFR-010 术语弹层（t13） | repair-round2.test：按钮可聚焦、8+1 术语、Esc 关闭/焦点归还 | （未另写 glossary E2E） |
| 纸带第三通道/当前值（t13） | repair-round2.test + store/controller reducer | environment-sheets（desktop live strip） |
| 分组表面滑杆/3D 高亮（t13） | repair-round2.test + orchestrator highlight lifecycle | inspection |
| Esc 机动 abort（t13） | inputManager.test（running/paused/idle/sheet-open）+ HelpSheet docs assertion | manual-flight（E2E 仍可补充） |
| boot 权重 / webgl-unavailable 元数据（t13） | orchestrator boot progress test + QA qa-journeys assertion | （未有浏览器 E2E） |

## 9. 已知限制 / 待核验

1. **浏览器视觉未验证**：没有真实 1440×900 / 390×844 截图、WebGL FPS、GPU 错误、真实字体实例化/亮云对比读数。需要授权终端或 QA 完成 docs/evidence/integration/CAPTURE_BLOCKED.md 的检查清单；不要引用 preview 的 t7 截图脚本结果当作 t8 实装图。
2. **座舱/喷口视觉缺陷**：t12 已修座舱盖后缘 FrontSide 剔除及喷口小抛光（API 不变）；但本会话无法在新 WebGL 画面里目视确认修复效果，需授权后看。
3. **Nose view 是机头前上方外部取向视角**，不是 cockpit-inside 镜头；FOV/near 在 cameraRig 内固定。任务允许 nose-or-cockpit-or-orientation，文档如实记录。
4. `projectPart/projectAnchor.occluded` 只做飞机自身 raycast；**未做地形几何遮挡 raycast**（地面距离仍由相机 safety clamp 处理）。Hotspot 非 selected 会隐藏 occluded；selected 保留以便选中。`ScreenProjection` 以 canvas rect 计算 CSS px；容器在 viewport offset 0 时与 contract 相同。
5. **视口 view offset** 以 DOM `.stage-clear` bounding rect 为准，依赖真实布局；jsdom 没有布局，cameraRig 的 view-offset 单测直接给可见矩形，orchestrator jsdom 的 visibleStageRect 为 fallback 全屏；真实浏览器还需确认中心偏移方向/观感。
6. **Recovery 边界**：boot 阶段致命（如 WebGL2 不可用、世界构建抛错）用 onRetryBoot → reload；运行期/存在 world 时 error reset 与 retryQuality 走真实恢复。没有自动重建半构建的 WebGLRenderer。
7. **时间倍率/后台**：timeScale 只经 FlightLoop 读取，不会加速 engine 物理；文档/help 中标明为仿真倍率。切后台时未停 rAF（浏览器自会节流），但 paused engine 不推进。
8. **UI 文案**：已把实装态中“三维模型尚未接入/SHELL PREVIEW”等旧占位语改为运行态文案；`?shell=1` 及旧单元测试仍保留 preview 路径。若 QA 在浏览器看到旧句，请按控制台/路由确认是否误开了 shell=1。
9. **Tablet 768–1023 已按 t13 / §11 实现**（232 px 可折叠胶囊、112 px 横向卡片条、曲线子标签、宽度选择导出与 DOM 测试）；像素级布局/触控尺寸/亮云对比仍为浏览器 UNVERIFIED。
10. 性能优化未做分包（bundle 大），自适应只降不升（需求允许），未测真实浏览器 tier 造成的影响；FPS 统计仅 8 帧后非零，p95/p50 是最近 180 个原始间隔。另：t13 曾误截断 app.css 尾部，已从 pre-t13 `dist/assets/index-DCHSUQhS.css` 恢复同一批原始规则（含 runtime/hotspot、sheet 等）并重新追加 t13 样式；完整 `npm run build` 与测试全覆盖，但源文件尾部为压缩格式、无浏览器视觉勾验。

## 10. 关键文件/入口

- 运行时入口：`src/main.tsx` → `src/app/orchestrator.ts`
- 测试 hook：`window.__J36_TEST__`（DEV 或 `?test=1`）；生产正常不安装。API 与 docs/contracts.md F.1 一致。
- 证据说明：`docs/evidence/integration/CAPTURE_BLOCKED.md`、`derived-tier-composition.json`
- 走查建议：`npm run build`；`npx vitest run`；授权后 `npx playwright test`

## 11. t13 repair-round-2 对照（t10 RV-01…RV-08）

| 条目 | 处置 | 证据 / 测试 |
|---|---|---|
| RV-01 | 自适应改为 3.0 s 时间滑动窗、p75>24 ms、≥8 s 已采样时间冷却；仅可见且 autoLoop=true 的帧进入 controller（hidden/autoLoop=false 清 baseline）；down-only | qualityController.ts 新参数/快照；qualityController.test 6 条（0.8–1.0 s 不降、p75 not p95、两次降档 ≥8 s 等）；orchestrator 120×40 ms→medium、再 240×40 ms→low + autoLoop=false 不采样；qa-physics 更新 |
| RV-02 | inputManager.handleKeyDown：无弹层（Sheet 前）Esc 且 lastManeuver running/paused → MANEUVER_ABORT recover:true + preventDefault + 清 held；Sheet/术语捕获 Esc 仍优先 | inputManager.test（running/paused/idle/sheet-open）；HelpSheet Esc 行；orchestrator 真实 M6 流程仍可用 |
| RV-03 | App 层选中部件高亮：淡琥珀 additive 共享几何 overlay 克隆（raycast 关闭）+ 深度无关 BoxHelper；取消/退出/quality 重建/dispose 清理并 dispose 材质+helper；Evidence Lens 不影响；rig 变动后下一帧重建。分组滑杆 sbr-l、sbr-r、elv-l、elv-r、ctr 绑定 INSPECT_SET_SURFACE | orchestrator inspect test 断言 highlight active / lens 保持 / deselect clear / exit clear / meshCount / materialDisposed / helperActive；repair-round2.test 断言 5 个 range 存在、改变 sbr-l/sbr-r/elv-l/ctr 正确更新对应 surface |
| RV-04 | AppState stripThirdChannel: mach / altitude + SET_STRIP_THIRD_CHANNEL（不进持久化偏好）；Mach/高度 ALT 按钮 aria-pressed；live 图例每轨显示最新值+单位；draw/空态同步第三轨 | repair-round2.test：state 默认 mach、按钮切换、strip-current-g/aoa/mach/altitude 数值与单位；drawing useEffect 依赖 thirdChannel |
| RV-05 | webgl-unavailable：固定标题「当前环境无法启用三维加速」、recoverable=true；canRetryQuality/canResetFlight 为 false（与 §10.2 按钮一致）；ErrorOverlay 增加 reload 说明 error-retry-note；QA 断言更新 | orchestrator error metadata；tests/qa/qa-journeys.test webgl-unavailable 断言「可恢复是」+ 标题 + 重新载入；retryBoot 文档一致 |
| RV-06 | BOOT_PROGRESS 仅使用 §10.1 完成点 0.05 / 0.40 / 0.70 / 0.95 / 1.0（阶段开始保持上一完成值，阶段完成落下一个）；阶段标签按 §10.1 对齐 | orchestrator.test reports the FR-040 boot completion weights 断言每阶段末尾值 + 去重进度序列 |
| RV-07 | 实现独立 tablet 768–1023 布局：56 px 单行头、232 px 可折叠遥测胶囊（Mach/ALT/G）、112 px 横向机动卡条（168 px 卡）、五 tab 含「曲线」、detent 0 clear≥50vh；layoutForWidth 导出四档；shared compact CSS 用 :is(compact, tablet) + tablet overrides | repair-round2.test：layoutForWidth 边界、768×1023 DOM 分支、胶囊展开、tablet-rail、曲线 tab、无 side rail；760 compact 无 capsule/曲线 tab；CSS grid/clear 规则 |
| RV-08 | 实现 NFR-010：顶栏可聚焦「术语」按钮 + GlossaryControl dialog；9 术语（AoA、β、n_z、TAS、Mach、AGL/MSL、TVC、DSI、SAT/卫星估计）中文定义与 SIM 限制；Esc 捕获关闭并归还焦点；不需延期 | repair-round2.test glossary：focus/打开/所有术语/定义/SIM/非实测/Esc关闭/焦点返回/close按钮；GlossaryControl.tsx |

补充说明：t13 为 RV-04 修改了 src/shared/contracts.ts（AppState/AppAction 新字段与 action）、src/app/store.ts（默认值/reducer）、src/app/controller.ts（无端口副作用 case），未改 docs/requirements/architecture/contracts（out of scope），也未改 src/sim、src/model、src/environment。t13 期间 app.css 的一次尾部截断已从 pre-t13 构建 CSS 恢复（见 §9.10），随后重跑全量 tests/build。

## 12. t15 repair-round-3（t14 RV-09 + O-07/O-08/O-09）

- **RV-09 compact header**：GlossaryControl 的「术语」入口从顶栏直接子项移入 `.status-extra` 菜单；compact 下该菜单由暂停旁的菜单按钮打开，术语按钮保持可聚焦、可打开 glossary popover（菜单保持打开直到再次点菜单；Esc 只关闭 popover 并归还焦点）。compact 隐藏装饰性 `.brand-mark` R2 章，保留 J-36 与非官方 badge；预算变为 brand ≈85 + modes 4×44=176 + status 暂停44+菜单44+padding4=92 = **353 px ≤360/390/414**（之前 114+176+136=426）。桌面/平板宽度下 glossary 仍出现于状态行/状态菜单。头部每个可见 control 的定位断言由 e2e/mobile.spec.ts 的两视口循环（390×844、360×800）做 boundingBox inside viewport + pairwise non-overlap；静态预算/struct 断言在 repair-round2.test（含 44px hit-area CSS rules）。浏览器实际量测仍按 blocker 未跑。
- **O-07 tablet provenance**：tabletCapsule 新增常驻 `tablet-provenance` 行「P2 · 非官方重建」（位于 capsule toggle 之下，折叠/展开都可见）；repair-round2.test 断言其文本与可见。表头 56 px 单行结构未变。
- **O-08 docs sync**：`docs/contracts.md` F.1 AppState 新增 `stripThirdChannel`，F.2 默认值 `'mach'`，F.3 简单 action 加入 `SET_STRIP_THIRD_CHANNEL`，F.4 action 表/端口 no-op 列表加该 action，action 数量 35→36；`docs/traceability.md` FR-034 行记录 t13 additive 同步。与 `src/shared/contracts.ts` 当前 additive 字段一致；未改 requirements/architecture/contracts 之外文档。
- **O-09 44px hit areas**：compact `.strip-channel-switch button` 由 36→44 min-height 并加 min-width 44；tablet 同样 min-width 44；`.glossary-close` 全局 min-width/min-height 44；compact/tablet `.glossary-trigger`（菜单内）min-height 44。未缩小字体/视觉密度。
- 回归：`repair-round2.test.tsx` 增补 1 个 header budget test（现 5 tests；包含 CSS budget、glossary-in-menu 结构、tablet provenance、44px CSS 规则）。其余既有测试未重置；最终命令见 TEST_RESULTS.md。
