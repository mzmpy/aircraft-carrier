# RANGE-02 · J-36 飞行试验记录台 — 系统架构与工程合同

| 项 | 内容 |
|---|---|
| 文档编号 / 版本 | ARCH v1.0（基线合同） |
| 编写 / 日期 | systems-architect / 2026-12-29（UTC+8） |
| 适用范围 | t3 脚手架、四个并行实现 lane（t4 物理、 t5 机体、 t6 环境、 t7 UI/状态壳层）与 t8 整合、t9 QA、t10 评审、t11 交付 |
| 关联文档 | [requirements.md](./requirements.md) · [contracts.md](./contracts.md) · [visual-direction.md](./visual-direction.md) · [traceability.md](./traceability.md) · [research/j36-source-dossier.md](./research/j36-source-dossier.md) |

本文件决定单位、坐标、四元数、尺度、步进/插值、模块所有权、目录树、数据流、生命周期、测试钩子与 npm 命令。所有数值接口与函数签名以 [contracts.md](./contracts.md) 的 `src/shared/contracts.ts` 代码块为唯一文本来源（t3 逐字复制）。架构中无任何未定占位项。

---

## 1. 系统上下文与四实现 Lane 边界

### 1.1 运行形态

- 纯前端单页应用：Vite 构建静态产物到 `dist/`，本地 `vite preview` 或任意静态服务器即可运行；**无后端 API、无 WebSocket、无数据库、无外部 CDN/字体/贴图请求**。
- 技术栈固定：Node `22.20.x`（`engines.node >=22.12.0`）、npm `10.9.x`、React `18.3.1`、TypeScript `5.6.3`（strict）、Three.js `0.170.0`（WebGL2）、Vitest `2.1.8`、Playwright `1.49.1`。三维控制器使用 three 自带 `three/examples/jsm/controls/OrbitControls.js`（无需额外包）。
- 状态与渲染分层：
  - **物理真值层**：`SimEngine`（`src/sim/**`），是唯一写飞行物理状态的地方；不依赖 DOM、React、Three 渲染器或真实墙钟。
  - **视觉场景层**：`AircraftHandles`（`src/model/**`）与 `EnvironmentHandle`（`src/environment/**`），只读取应用传入的插值状态与参数并更新 Three 场景对象，绝不反向修改 `FlightState`。
  - **应用编排与状态层**：`AppStore`（纯 reducer）+ `AppController`（把 UI action 映射到纯状态更新和端口副作用）+ `FlightLoop`（固定步累加器）+ `FlightExperience`（编排器，唯一同时认识 sim/model/env/renderer 的模块）。
  - **React UI 层**：`src/ui/**` 只订阅 `AppStore` 和节流遥测快照，并通过 `AppController.dispatch(action)` 或端口表达意图；React 不直接操作飞机网格旋转。

### 1.2 依赖方向（严格 DAG）

```text
src/shared/**  （纯类型、纯常量、纯数学/PRNG/地形高度/风场/插值/追溯数据；不依赖任何业务 lane）
   ▲         ▲                 ▲                       ▲
   │         │                 │                       │
src/sim/**  src/model/**   src/environment/**       src/app/**  ──► src/ui/**、src/styles/**
（t4 物理） （t5 机体）    （t6 大气世界）          （t7 基座 / t8 整合）
   │            │                  │                       ▲
   └────────────┴──────────────────┴───── 仅在 t8 由 src/app/orchestrator.ts 经桶文件 import ──┘

入口 src/main.tsx（t3 建最小挂载 → t7 换 UI 壳与 stub ports → t8 接真实 FlightExperience）。
```

**允许的 import 白名单**：

| 代码位置 | 允许导入 | 严禁导入 |
|---|---|---|
| `src/shared/**` | `three` 的**类型导入**（`import type * as THREE from 'three'`，用于 contracts 中 Object3D 句柄类型） | React、`src/sim/**`、`src/model/**`、`src/environment/**`、`src/app/**`、`src/ui/**`；任何带副作用的 three 运行时类（保证 Node 零 DOM 执行） |
| `src/sim/**` | `src/shared/**`（相对路径 `../shared/...`）、自身目录内部模块 | `three`（物理用纯 `Vec3/Quat` 运算，保持无渲染依赖）、`src/model/**`、`src/environment/**`、`src/ui/**`、`src/app/**`、React |
| `src/model/**` | `three`、`three/examples/jsm/**`（仅非 DOM 类工具，推荐只用核心 three）、`src/shared/**` | `src/sim/**`、`src/environment/**`、`src/app/**`、`src/ui/**`、React |
| `src/environment/**` | `three`、`three/examples/jsm/**`、`src/shared/**` | `src/sim/**`、`src/model/**`、`src/app/**`、`src/ui/**`、React |
| `src/ui/**` | React、`src/shared/**`、`src/app/store.ts`（仅类型/ hooks 可放 `src/ui/hooks.ts`）、`src/app/controller.ts`（仅 `AppController` 类型）、CSS | `src/sim/**`、`src/model/**`、`src/environment/**`（任何路径，包括桶文件——UI 只能碰端口与 shared 类型） |
| `src/app/**` | React（`src/main.tsx` 或 JSX 文件）、`src/shared/**`、`src/sim` 桶文件（仅 t8 `orchestrator.ts`/`bootstrap.ts`；t7 非测试代码不 import `src/sim`）、`src/model` 桶文件与 `src/environment` 桶文件（仅 t8）、`src/ui/**`、`three` | 深路径导入 lane 内部文件（例如禁止 `import ... from '../sim/SimEngine'`，统一用 `from '../sim'`） |

**统一导入路径风格**：业务模块内部与跨层引用 `src/shared/contracts.ts` 一律使用**相对路径**（如 `../shared/contracts`、`../../shared/contracts`），不依赖路径别名配置也能编译。barrel 文件固定为：
- `src/sim/index.ts` → 导出 `createSimEngine`、`sampleISAAtmosphere`（t4）。
- `src/model/index.ts` → 导出 `createAircraft`（t5）。
- `src/environment/index.ts` → 导出 `createEnvironment`（t6）。
- `src/shared/contracts.ts` → t3 从 `docs/contracts.md` Block A 逐字复制。

**自动守卫**：t3 编写 `tests/smoke/module-boundaries.test.ts`，递归读取上述目录 `.ts/.tsx` 文件的 `import ... from '...'` / `export ... from '...'` / `import('...')` 字符串并按上表判定，发现越界 import 即失败（t7 阶段 `src/app/orchestrator.ts` 尚不存在或允许标有 `@lane-integration` 的 t8 预留桩文件仅含类型不 import 实模块；t8 完成后所有边界测试全开）。

### 1.3 团队 lane 与 scope 对齐

本文件与团队任务图严格对齐（任务 ID 和 `inScope` 摘自团队计划）：

| 任务 | 负责成员 | 角色边界 | 独占写入范围（他人只读） |
|---|---|---|---|
| t3 | `frontend-lead` | 脚手架 + shared 底座 | `package.json`（后续 t7/t8 可在自身任务改依赖但不得改脚本名）、锁文件、`tsconfig.json`（只建根配置）、`vite.config.ts`、`vitest.config.ts`、`index.html`、`src/main.tsx`（初版）、`src/shared/**`、`src/vite-env.d.ts`、`tests/smoke/**`、`.gitignore`、`.npmrc` |
| t4 | `flight-dynamics` | 6-DOF、ISA、气动/推力/控制分配、作动器、闭环机动/演出/改出控制器 | `src/sim/**`、`tests/sim/**`、`docs/flight-model.md` |
| t5 | `airframe-artist` | P2 程序化高细节机体、材质、枢轴与句柄 | `src/model/**`、`tests/model/**`、`public/model/**`、`tools/model-preview/**`、`docs/model-notes.md`、`docs/evidence/model/**` |
| t6 | `environment-artist` | 天空/大气、光照/PMREM、地形/水面、云层/云影、气流 | `src/environment/**`、`tests/env/**`、`public/env/**`、`docs/environment-notes.md`、`docs/evidence/environment/**` |
| t7 | `frontend-lead` | UI 视觉基座、组件、纯 store/reducer、controller、loop、stub ports | `package.json`、锁文件、`index.html`、`src/main.tsx`、`src/app/**`、`src/ui/**`、`src/styles/**`、`src/shared/**`（仅非契约破坏性扩展且需同步 t2 文档；`contracts.ts` 签名不改）、`tests/ui/**`、`public/ui/**`、`docs/visual-system.md`、`docs/evidence/ui-shell/**` |
| t8 | `frontend-lead` | 整合 sim/model/env/UI、相机编排、E2E 与性能接线 | `package.json`、锁文件、`index.html`、`src/main.tsx`、`src/app/**`、`src/ui/**`、`src/styles/**`、`src/shared/**`（同上）、`tests/ui/**`、`e2e/**`、`playwright.config.ts`、`public/ui/**`、`docs/integration-notes.md`、`docs/evidence/integration/**` |
| t9 | `qa-engineer` | 独立验证，不改产品代码 | `docs/verification-report.md`、`docs/evidence/verification/**`、`tests/qa/**`、`scripts/qa/**` |
| t10 | `reviewer` | 独立评审门 | `docs/review-report.md` |
| t11 | `systems-architect` | 最终 README、索引、追溯与发布说明 | `README.md`、`docs/index.md`、`docs/final-report.md`、`docs/traceability.md`、`docs/release-notes.md`、`docs/evidence/final/**` |

> `src/shared/**` 在 t3、t7、t8 由同一负责人 `frontend-lead` 顺序持有，t4/t5/t6 全程**只读**。若 t4/t5/t6 认为契约阻碍实现，先通过队长协调，**绝不私改 `src/shared/contracts.ts`**。

---

## 2. 精确目录树与文件责任

```text
aircraft-carrier/                       （工作区根目录；包名 j36-range-02-flight-lab）
├─ package.json                         [t3 建；t7/t8 可增依赖，禁改脚本键名]
├─ package-lock.json                    [npm install 生成并提交]
├─ tsconfig.json                        [t3：单一 tsconfig（include src 与 vite.config.ts，noEmit:true）]
├─ vite.config.ts                       [t3：react 插件、server/preview host/port]
├─ vitest.config.ts                     [t3：node 默认环境、passWithNoTests、include tests]
├─ playwright.config.ts                 [t8：webServer 4173、desktop/mobile 项目]
├─ index.html                           [t3：zh-CN、#root、内联启动背景色防白屏闪烁]
├─ .gitignore / .npmrc                  [t3：.npmrc 设 save-exact=true]
├─ public/                              [仅放可选本地静态文件；默认保持干净无外部图片]
│  ├─ model/  ├─ env/  └─ ui/           [t5 / t6 / t7 各自可选目录]
├─ src/
│  ├─ main.tsx                          [t3→t7→t8 顺序演进]
│  ├─ vite-env.d.ts                     [t3]
│  ├─ shared/                           [t3 建全部；frontend-lead 维护]
│  │  ├─ contracts.ts                   [t3 逐字复制 contracts.md Block A]
│  │  ├─ math.ts                        [t3：Vec3/Quat/轴角/插值辅助/角度换算（纯函数）]
│  │  ├─ interpolate.ts                 [t3：interpolateFlightState、aircraftVisualFromFlight]
│  │  ├─ prng.ts                        [t3：mulberry32、hashInt2（确定性整数哈希）]
│  │  ├─ terrain.ts                     [t3：sampleTerrainHeightM（纯函数、无 Three）]
│  │  └─ wind.ts                        [t3：sampleWindField（纯函数、无 Three）]
│  ├─ sim/                              [t4]
│  │  ├─ index.ts                       [桶：createSimEngine、sampleISAAtmosphere]
│  │  ├─ SimEngine.ts                   [SimEngine 实现：状态、reset、step、快照]
│  │  ├─ atmosphere.ts                  [ISA 大气与 Sutherland 粘度]
│  │  ├─ aero.ts                        [非线性升阻力/侧力/力矩与失速模型]
│  │  ├─ propulsion.ts                  [三发推力、加力、转速滞后、TVC 矢量与耗油]
│  │  ├─ controlAllocation.ts           [ControlInput + 辅助 → 舵面/TVC 目标分配]
│  │  ├─ actuators.ts                   [位置/速率限制、起落架行程]
│  │  ├─ ground.ts                      [AGL、地面软接触、地形最小净空保护]
│  │  ├─ guidance.ts                    [包线保护、手动 SAS、改出控制律]
│  │  └─ maneuvers/                     [runner.ts、M1.ts…M6.ts、attract.ts；仅返回控制决策]
│  ├─ model/                            [t5：内部文件命名自由，模块边界清晰即可]
│  │  ├─ index.ts                       [桶：createAircraft]
│  │  ├─ createAircraft.ts              [句柄组装、applyVisualState、覆盖层与 dispose]
│  │  ├─ planform.ts                    [归一化 landmarks → 体轴米制轮廓/站位]
│  │  ├─ airframe/                      [机身/边条/菱形翼放样、进气道、尾段/喷口、座舱]
│  │  ├─ systems/                       [17 舵面枢轴、3 TVC 喷口调节片、起落架/舱门、灯光]
│  │  ├─ detail/                        [EO/RF 孔径、空速管、分缝、锯齿门、标记]
│  │  ├─ materials/                     [DataTexture 涂装/粗糙度/金属度、涂装示意、LOD]
│  │  └─ disposal.ts                    [资源收集 Set 去重释放]
│  ├─ environment/                      [t6：内部文件命名自由，须满足 Node 可测纯函数]
│  │  ├─ index.ts                       [桶：createEnvironment]
│  │  ├─ createEnvironment.ts           [句柄实现、update/setQuality/dispose]
│  │  ├─ sky.ts / lighting.ts           [天空穹顶、大气散射启发、星点、太阳/半球光、PMREM]
│  │  ├─ terrainMesh.ts / water.ts      [世界坐标 LOD 瓦片、干盐湖刻线、海面、材质雾化]
│  │  ├─ clouds.ts                      [低/中/高三层实例云、光照、云影与入云因子]
│  │  ├─ airflow.ts                     [共享风场驱动的示踪条带/粒子]
│  │  └─ pure.ts                        [纯函数：computeSkySample、sampleCloudDensity、云内因子]
│  ├─ app/                              [t7 建全部基座文件；t8 完成整合实现]
│  │  ├─ store.ts                       [createInitialAppState、appReducer、createAppStore]
│  │  ├─ controller.ts                  [createAppController：纯 action → store + 端口副作用]
│  │  ├─ ports.ts                       [re-export 端口类型 + createStubFlightRuntimePort / createStubScenePort]
│  │  ├─ loop.ts                        [createFlightLoop：固定步累加器与 prev/curr 插值对]
│  │  ├─ preferences.ts                 [NFR-009 本地偏好读写（try/catch 容错）]
│  │  ├─ telemetryBuffer.ts             [60 s 环形缓冲（TypedArray 预分配）与 buildTelemetryCsv]
│  │  ├─ inputManager.ts                [t8：键盘按键状态 → ControlInput、焦点保护与触控输入合并]
│  │  ├─ cameraRig.ts                   [t8：五种 CameraMode、OrbitControls、防撞、移动端取景偏移]
│  │  ├─ qualityController.ts           [t8：自适应降档滑动窗口评估（纯逻辑可单测）]
│  │  ├─ orchestrator.ts                [t8：FlightExperience 实现，装配 sim/model/env/renderer]
│  │  └─ testHooks.ts                   [t8：安装 window.__J36_TEST__（J36TestApi）]
│  ├─ ui/                               [t7 建组件；t8 接线完善]
│  │  ├─ AppShell.tsx                   [顶栏、模式组、画布槽、各轨/舱/抽屉组合]
│  │  ├─ TopInstrumentBar.tsx / ProvenanceSubbar.tsx
│  │  ├─ ManeuverRail.tsx               [M1–M6 测试卡、手动卡、演出导览卡]
│  │  ├─ TelemetryBay.tsx / HudOverlay.tsx / StripChartCanvas.tsx
│  │  ├─ EnvironmentControls.tsx / InspectionPanel.tsx / HotspotOverlay.tsx
│  │  ├─ TouchFlightControls.tsx        [移动端/触屏油门滑杆、虚拟摇杆与功能钮]
│  │  ├─ sheets/                        [SourcesSheet、HelpSheet、SettingsSheet（模态抽屉）]
│  │  ├─ states/                        [LoadingOverlay、ErrorOverlay、PausedBadge、ErrorBoundary]
│  │  └─ hooks.ts                       [useAppState、useThrottledTelemetry（≤20 Hz）]
│  ├─ styles/                           [t7：tokens.css、fonts.css、app.css、hud.css、responsive.css]
├─ tests/
│  ├─ smoke/                            [t3：基础挂载、shared 数学/风/地形、模块边界]
│  ├─ sim/                              [t4]   ├─ model/  [t5]   ├─ env/ [t6]
│  ├─ ui/                               [t7/t8] └─ qa/     [t9]
├─ e2e/                                 [t8：完整旅程、多视口、无障碍、离线、异常；mobile.spec.ts]
├─ scripts/qa/                          [t9 可选独立检查脚本]
├─ tools/model-preview/                 [t5 可选模型预览截图小工具（不成为运行时依赖）]
└─ docs/                                [各 lane 文档与 evidence 子目录，见 §1.3]
```

---

## 3. 单位、坐标系、四元数与符号约定（全项目唯一真值）

### 3.1 单位制

- 内部所有物理与契约数值采用 **SI**：长度 `m`、质量 `kg`、时间 `s`、角度 `rad`、角速度 `rad/s`、力 `N`、力矩 `N·m`、压强 `Pa`、温度 `K`、功率耗油率派生单位 `kg/(N·s)`。归一化控制量与位置比例无量纲，用后缀或文档注明范围（如 `throttle ∈ [0,1]`、`gearPosition ∈ [0,1]`）。
- 字段名本身带明确单位后缀的除外：`deflectionDeg`、`pitchDeg`、`sunElevationDeg`、`tvcPitchDeg` 等为**度**，在 contracts 注释中写清。UI 显示时由 `radToDeg` 转换并带 `°` 单位标签，绝不在物理状态里混存弧度与度同义字段。
- 物理常数（`contracts.ts` 常量）：`G0_MPS2 = 9.80665`、`R_AIR_SPECIFIC = 287.05287`、`GAMMA_AIR = 1.4`、`ISA_T0_K = 288.15`、`ISA_P0_PA = 101325`、`ISA_RHO0 = 1.225`。

### 3.2 世界坐标系（局部切平面，米制）

- Three.js 右手系，Y 向上：
  - `+X` = **东（East）**；`-X` = 西。
  - `+Y` = **天顶/海拔（Up，MSL 海拔高度，单位 m）**；海平面/水面在 `y = 0`，原点干盐湖平地海拔 `y = 40 m`。
  - `-Z` = **北（North）**；`+Z` = **南（South）**。（验证右手性：东 `+X` × 上 `+Y` = 南 `+Z`，成立。）
- **航向 `headingRad`**：从正北顺时针量测的弧度，范围 `[0, 2π)`。`heading = 0` 指向北 `(0,0,-1)`，`π/2` 指向东 `(1,0,0)`，`π` 指南，`3π/2` 指西。水平航向方向单位向量：`h(ψ) = (sin ψ, 0, -cos ψ)`。
- 该坐标系为局部切平面近似（平地/局部惯性系，不模拟地球自转与科里奥利力——在高空 ≤30 km、几十分钟机动尺度下量级极小，明确记录为 ENG 近似）。

### 3.3 机体坐标系（同时是机体根 Group `root` 的局部坐标系）

- **原点**：参考重心 CG（固定参考点；燃油消耗改变 `massKg` 并按比例缩放惯量，CG 原点不移动，作为明示 SIM 简化假设）。
- 三根正交右手轴：
  - `+X` = **右舷 / 右翼（starboard）**；左翼在 `-X`。
  - `+Y` = **机背 / 向上（dorsal / up）**；机腹在 `-Y`。
  - `-Z` = **机头 / 前向（nose / forward）**；`+Z` = **机尾 / 排气方向（aft）**。验证：`(+X 右) × (+Y 上) = (+Z 尾)`，右手系成立。选此约定也使 Three.js 相机常规前向 `-Z` 与机头方向一致。
- 几何端点：机头尖端在 `z = -zNose`，尾端极值在 `z = +zTail`，其中 `zNose = lengthM * cgFromNoseFraction`（默认 `18.898 × 0.46 = 8.69308 m`），`zTail = lengthM - zNose`（默认 `10.20492 m`），`zNose + zTail = lengthM`。翼尖在 `x = ±wingspanM/2 = ±9.906 m`。
- 底稿 §4.2 的「单位 = 翼展、机头起算的归一化纵向坐标 `zNorm`」转换公式：
  `xBodyM = lateralSpanFraction * wingspanM`；`zBodyM = zNormSpan * wingspanM - zNose`；`yBodyM` 以重心参考面为 0 上下给定（模型文件 `planform.ts` 与测试共用 `contracts.ts` 的 `P2_GEOMETRY` 常数）。
- **绕机体三轴角速度与力矩正方向**（使用统一向量 `angularVelocityBodyRadS = (ωx, ωy, ωz)` 和 `M_body = (Mx, My, Mz)`，不裸用含义模糊的 `p/q/r` 字母）：

| 分量 | 轴 | 右手正方向产生的物理效果 | 与直觉操纵/杆量映射 |
|---|---|---|---|
| `ωx` / `Mx` | `+X`（右舷横轴） | **抬头（pitch up）**：机头向量 `(0,0,-1)` 绕 `+X` 正转后 `y = +sin θ > 0` | 拉杆 `ControlInput.pitch > 0` → 需要 `Mx > 0` → `ωx` 增大（抬头） |
| `ωy` / `My` | `+Y`（机背竖轴） | **向左偏航（nose left）**：机头绕 `+Y` 正转后 `x = -sin θ < 0`（向西/左舷） | 踩右舵 `ControlInput.yaw > 0`（右偏航） → 需要 `My < 0` → `ωy` 变负 |
| `ωz` / `Mz` | `+Z`（机身纵轴向后） | **向左滚（roll left，左翼下沉）**：右翼向量 `(1,0,0)` 绕 `+Z` 正转后 `y = +sin θ > 0`（右翼抬起） | 右滚杆 `ControlInput.roll > 0`（右滚/右翼下沉） → 需要 `Mz < 0` → `ωz` 变负 |

### 3.4 四元数约定

- 结构：`Quat = { x, y, z, w }`，其中 `(x, y, z)` 为向量部、`w` 为标量部（Hamilton 约定、标量后置字段存储，与 `THREE.Quaternion(x, y, z, w)` 构造顺序一致）。
- 含义：`orientationWorld`（下文 `q`）**把机体系向量旋转到世界系**：`vWorld = qRotateVec3(q, vBody)`，满足 `vWorld = q ⊗ vPure ⊗ q*`。`q` 始终归一化；零长度输入经 `qNormalize` 回退为单位四元数 `{x:0,y:0,z:0,w:1}`。
- 乘法顺序：`qMul(a, b)` 为 Hamilton 积 `a ⊗ b`，物理效果为**先施加 b 旋转、再施加 a 旋转**（与 Three.js `qA.multiply(qB)` 一致）。
- 机体系角速度的导数关系：`dq/dt = 0.5 * q ⊗ (ωx, ωy, ωz, 0)`（角速度在机体坐标中，所以纯四元数乘在右侧）。因此按机体角速度推进一小步 `dt` 的精确指数映射为：
  `qNext = qNormalize( qMul(q, qFromAxisAngle(omegaBody, length3(omegaBody) * dt)) )`。
  共享函数 `qIntegrateBodyRate(q, omegaBodyRadS, dtS)` 实现该式。RK4 积分时用上述导数式积分四元数向量并在步末归一化（见 §5.3），两种写法在 `dt=1/120` 下一致。
- 由航向/俯仰/滚转构造初始四元数 `qFromHeadingPitchRoll(headingRad, pitchRad, rollRad)`（输入均为 rad）：
  `qYaw = qFromAxisAngle({x:0,y:1,z:0}, -headingRad)`；
  `qPitch = qFromAxisAngle({x:1,y:0,z:0}, +pitchRad)`；
  `qRoll = qFromAxisAngle({x:0,y:0,z:1}, -rollRad)`；
  `q = qNormalize(qMul(qMul(qYaw, qPitch), qRoll))`。
  经数值验证：`heading=0` 时机头朝北 `(0,0,-1)`，`heading=π/2` 时机头朝东 `(+1,0,0)`，`pitchRad>0` 时机头 `y>0`（抬头），`rollRad>0` 时机翼向量 `(1,0,0)` 的 `y<0`（**右翼下沉，右滚为正**）。
- 由四元数反解显示用欧拉角 `flightEulerFromQuat(q) → { headingRad, pitchRad, rollRad }`（**仅用于显示与控制器反馈，绝不积分欧拉角**）：
  1. `f = qRotateVec3(q, {x:0,y:0,z:-1})`（世界系机头向量），`r = qRotateVec3(q, {x:1,y:0,z:0})`（世界系右翼向量）。
  2. `heading = atan2(f.x, -f.z)`，若为负加 `2π` 归到 `[0,2π)`。俯仰 `pitch = asin(clamp(f.y, -1, 1))`。
  3. 水平参考右翼 `rLevel = {x: cos(heading), y:0, z: sin(heading)}`，参考上向量 `uLevel = cross3(rLevel, f)`（单位向量，因 `rLevel ⟂ f` 且模长为 1）。
  4. `roll = atan2(-dot3(r, uLevel), dot3(r, rLevel))`，范围 `(-π, π]`。当水平分量 `hypot(f.x, f.z) < 1e-6`（接近 ±90° 垂直俯仰万向节锁）时，令 `heading = 0`（调用方可选保持上一航向；契约规定确定性回退为 `0`）并直接用 `atan2(r.y, ...)` 稳定项计算 `roll`——具体规定此极限情形：`roll = 0`、`pitch = sign(f.y)*π/2`、`heading = 0`（显示角连续保护，不影响四元数物理）。
- 四元数插值 `qSlerp(a, b, t)`：先取点积 `d = ax*bx + ay*by + az*bz + aw*bw`；若 `d < 0` 将 `b` 取反（最短路径）；若 `d > 0.9995` 用线性插值后归一化；否则标准 sinΩ 插值，`t` 夹紧 `[0,1]`。

### 3.5 气动角、空速与过载定义（公式即合同）

给定 `vGround = state.velocityWorldMps`（相对地面惯性速度）和风场总风速 `w = state.wind.velocityWorldMps`（包含盛行风与阵风，单位 m/s，世界系）：
- **飞机相对空气速度向量（世界系）**：`vAirWorld = vGround - w`，存入 `FlightState.velocityAirWorldMps`。真空速 `airspeedMps = length3(vAirWorld)`（即 TAS，不按压力换算的假空速）。
- **机体系相对气流速度**：`vAirB = qRotateVec3(qConj(q), vAirWorld)`（`qConj` 在归一化前提下为逆旋转）。机体轴投影：`uForward = -vAirB.z`（向前为正）、`vRight = vAirB.x`、`vUp = vAirB.y`。
- **迎角 `alphaRad`**：`V ≥ 1 m/s` 时 `alphaRad = atan2(-vAirB.y, -vAirB.z)`；`V < 1 m/s` 时取 `0`。验证：飞机抬头 θ 而相对气流水平向北时，`vAirB.y = -V sinθ`，故 `alphaRad = +θ`（正迎角）。
- **侧滑角 `betaRad`**：`V ≥ 1 m/s` 时 `betaRad = asin(clamp(vAirB.x / V, -1, 1))`；`V < 1` 时 `0`。正 `beta` 表示相对来流带有从右翼（`+X` 方向来风）吹向机身的分量（右翼来风为正 β，气动侧力沿 `-X`）。
- **动压 `dynamicPressurePa`**：`qBar = 0.5 * rho * V^2`（`rho = atmosphere.densityKgM3`）。
- **马赫数 `mach`**：`mach = V / atmosphere.speedOfSoundMps`（TAS Mach；`V` 为相对空气速度模长）。
- **法向过载 `loadFactorG`（比力加速度计定义）**：`specificForceWorld = (F_aero_world + F_thrust_world + F_ground_w) / massKg`（只含非重力外力，重力不计入比力；正常飞行时 `F_ground_w` 为 0）；`bodyUpWorld = qRotateVec3(q, {x:0,y:1,z:0})`；`loadFactorG = dot3(specificForceWorld, bodyUpWorld) / G0_MPS2`。因此：平飞匀速 `L ≈ mg` 时 `loadFactorG ≈ +1`；无动力自由落体（忽略气动力瞬间）趋于 `0`；正过载拉升时 `> 1`。显示 `g` 单位（`1 g` 指 `1.0` 倍标准重力比力，界面标注 `n_z (g)`）。
- **垂直速度 `verticalSpeedMps`** = `velocityWorldMps.y`（地速垂直分量，爬升为正）；**海拔 `altitudeMSLM`** = `positionWorldM.y`；**AGL `aglM`** 见 §5.9 地面公式。
- **比机械能 `specificEnergyJPerKg`**（J/kg）= `G0_MPS2 * positionWorldM.y + 0.5 * airspeedMps * airspeedMps`（标准飞机单位质量能量公式，采用空速；无动力能量不增测试必须在关闭风场 `wind.enabled=false` 条件下进行，避免风场对飞机做功干扰结论）。

---

## 4. 尺度、世界缩放、渲染原点与相机计划

### 4.1 机体尺度与不确定度

- 建模锚点常量：`wingspanM = 19.812`（65 ft × 0.3048，B 级卫星估计），`lengthM = 18.898`（62 ft × 0.3048 ≈ 18.8976 四舍五入到 18.898；`lengthM / wingspanM ≈ 0.95387`，显示为约 `0.954`）。
- 所有尺寸显示均标注「商业卫星影像估计约值，误差 ±5–8% 为编辑判断」；不把 19.81 m / 18.90 m 写成官方精确测量。
- 物理内部一致地使用 `wingspanM = 19.812`、`lengthM = 18.898`、`referenceAreaM2 = 219`（`219 / 19.812 ≈ 11.05 m` 参考弦长）与 `cgFromNoseFraction = 0.46`（SIM blockout 假设）。改变 config 的 span/length 时，SimEngine 的参考面积/重心力臂以 `config.geometry` 为输入计算，模型 `createAircraft` 使用传入的 `config.geometry`（默认与 `P2_GEOMETRY` 一致）构建轮廓，保证自定义测试改参数时几何与物理同步。

### 4.2 世界尺度与浮点精度（渲染原点重定基）

- 仿真 `positionWorldM` 是 float64（JS number）局部世界坐标，水平软活动范围半径 ≤300 km、高度范围约 -0.05–30 km；物理状态从不因渲染原点平移而改变。
- 渲染采用**世界坐标重定基（render origin）**：`renderOriginWorldM` 初始 `{x:0, y:0, z:0}`，`y` **永远为 0**（所以海拔高度 Y 永不偏移，地形标高与水面始终对齐）。
- 每帧渲染前检查相机/机体的水平位置 `ref = positionWorldM`（以机体 CG 为参考）：若 `hypot(ref.x - origin.x, ref.z - origin.z) > 20,000 m`，则把原点移动到 `{ x: Math.round(ref.x / 1000) * 1000, y: 0, z: Math.round(ref.z / 1000) * 1000 }`（千整米网格对齐，防止地形纹理游动）。
- 所有送入 Three 的对象位置均为 `renderPos = worldPos - renderOrigin`（向量逐轴相减，`y` 轴相减 0）。`AircraftHandles.root.position` 放 `renderPos`；相机位置放 `cameraWorldPos - renderOrigin`；`EnvironmentUpdateInput` 同时收到 `renderOriginWorldM`、`cameraPositionWorldM`（世界米制）与相机对象（渲染局部位置），环境内部地形瓦片以**世界整数瓦片坐标**生成高度，仅把瓦片 Group 放在 `tileWorldOrigin - renderOrigin`，云与远地平线在 XZ 跟随相机渲染位置但 Y 保持在世界海拔值，确保重定基瞬间几何顶点在世界系不动、零视觉跳变。
- 相机默认 near/far 与深度精度：主相机 `near = 0.5 m`、`far = 160,000 m`；天空穹顶半径 `120,000 m` 并随相机居中（在 far 内），远山地平线壳层外缘 ≤`120,000 m`；`nose` 相机 `near = 0.12 m`、`far = 160,000 m`。分缝贴花与干盐湖刻线使用几何抬高（≥0.08 m）加 `polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2` 避免 z-fighting，不开启对自定义 ShaderMaterial 易出错的 logarithmicDepthBuffer。

### 4.3 相机计划（CameraRig，t8 实现，t7 预留按钮与模式）

机体 `root` 朝向使用 `orientationWorld`；相机若直接 `lookAt` 会在大坡度时 horizon 乱跳，因此除 `orbit` 外采用**位置平滑 + 目标平滑 + 上向量限制**（上向量取 `slerp(worldUp, bodyUp, rollFollowFactor)`，`chase` 的 `rollFollowFactor = 0.35`、`cinematic` 为 `0.2`，避免贴地/横滚过度眩晕；`reducedMotion` 时 `rollFollowFactor = 0`）。位置平滑用帧率无关临界阻尼（指数平滑系数 `1 - exp(-dt / tau)`）：

| `CameraMode` | 渲染系相对机体的基准偏移（机体系近似转世界水平偏航系，含俯仰部分跟随） | FOV 垂直角 | near | 跟随 tau / 特性 | 边界与用途 |
|---|---|---|---|---|---|
| `cinematic` | 演出镜头导演状态机给出的世界偏移（如 `(48, 14, -36)` 相对渲染位置随镜头段平滑过渡或切换） | 镜头段指定 `26–42°`（默认 36°） | `0.5` | 位置 tau `0.8 s`；镜头切换用硬切（靶场胶片感）或 0.25 s 交叉淡入遮片，绝不瞬移机体 | 仅在 `attract` 自动轮转；用户手动切机位或按键立即离开自动导演；`reducedMotion` 下不自动轮转 |
| `chase` | 世界偏移：沿机头水平航向反方向后移 `62 m`、上方 `16 m`（`d = (-sin ψ * 62, 16, cos ψ * 62)` 加少量俯仰跟随） | `50°` | `0.5` | 位置 tau `0.35 s`，目标点 CG 前 12 m | 通用追踪；防撞检测将位置夹紧到地面 +2.5 m 以上 |
| `flyby` | 靶场固定/缓移长焦跟踪位：以干盐湖周边世界固定机位点（默认 `(x = 95, y = groundHeight + 6, z = -650)`，当飞机水平远离 >6 km 时平移到离飞机最近的地面试验站视角点，移动时硬切或平滑站位切换） | `24°`（长焦压缩感） | `1.0` | 每帧 `lookAt` 平滑机体 CG（角速度限幅，reducedMotion 下直接注视不延迟甩尾） | 展示掠过靶场长镜头与三喷口；站位相机永远在地面 +4 m 以上 |
| `orbit` | 围绕 `OrbitControls.target`（默认 CG 或选中部件锚点），球坐标方位/极角/半径由用户控制 | `48°` | `0.3` | 阻尼开启；机位不绑定飞行朝向（世界水平轨道） | `minDistance = 18 m`（小于半翼展 9.9 m 的两倍，保证翼尖外有余量）、`maxDistance = 1,200 m`，极角限制 `[0.05π, 0.49π]`（保持在地面以上）；键盘 `nudgeCamera` 每次方位 ±8°、仰角 ±6°（夹紧极角）、`zoomScale`（0.85 拉近 / 1.18 拉远，限制在 min/max） |
| `nose` | 机头前上方领航视角：由四元数旋转的局部偏移 `(x=0, y=3.2, z=-34)`（即机头前方 34 m 上方 3.2 m）看向机身后部/CG 上方 | `58°` | `0.12` | 直接锁定相对机体系偏移（无滞后抖动，reducedMotion 亦安全），视线略向后俯视展现整架飞机从身前掠过 | 碰撞安全例外说明：该机位刻意位于机体外前方 `z=-34 m`（机头尖在 `z≈-8.69 m`），距机身 >24 m，不属于穿模 |

- 相机离地保护：每帧更新后计算相机世界位置 `(cx, cy, cz)`，`groundY = max(sampleTerrainHeightM(cx, cz, seed), WATER_LEVEL_M)`；若 `cy < groundY + minClearance`（除 `nose` 外 `minClearance = 2.5 m`，`flyby` 用自身站位高度）则把相机渲染 `y` 抬高至 `groundY + minClearance - renderOrigin.y` 并重新 `lookAt` 目标。近裁剪面也不穿入机体：非 `nose` 机位检查相机点到机体局部包围盒（扩大 2 m）的有向关系，若落入包围盒内部则沿「机体中心→相机」方向推出包围盒外 3 m。
- 移动端/抽屉取景偏移：CameraRig 接收 UI 提供的可见舞台矩形（像素 `{x, y, width, height}`，由 React 用 ResizeObserver 测量画布上未被顶栏/侧栏/底部抽屉遮挡的中心矩形得出）。目标屏幕中心设为该可见矩形中心而非整屏中心：通过调整相机 `setViewOffset(fullW, fullH, offsetX, offsetY, fullW, fullH)`（或等价目标平移，规定用 `setViewOffset` 以便不破坏 OrbitControls 角度语义）实现；`fullW/fullH` 与画布绘制尺寸一致，`offsetX = visibleCenterX - fullW/2`、`offsetY = visibleCenterY - fullH/2`（符号经单测验证：当底部抽屉变高时 `visibleCenterY` 上移，`offsetY` 变小/为负，机体投影向屏幕上可见区移动）。当可见区域占满整屏时调用 `clearViewOffset()`。切档/抽屉档位改变后 0.25 s 内完成取景平滑（reducedMotion 立即设置）。

---

## 5. 仿真内核架构（t4，`src/sim/**`）

### 5.1 状态向量与确定性边界

- 内部连续状态：`positionWorldM` (3)、`velocityWorldMps` (3)、`orientationWorld` (4)、`angularVelocityBodyRadS` (3)、作动器内部连续态（17 面实际角、TVC 俯仰/偏航实际角、起落架位置 `0..1`、油门与加力一阶滞后态）、燃油 `fuelKg`、控制器内部积分/滤波器态（在 controller `reset()` 中清零）、机动运行器状态、`stepIndex` 与 `timeSimS`。随机过程只用 `mulberry32(seed)` 的**计数器可重放采样**或无状态解析噪声——禁止在步进中保存隐式全局随机流而不在 `reset` 重置。推荐阵风用解析函数 `sampleWindField`（无内部 RNG 状态）保证 `timeSimS` 复位即风场复位。
- `SimEngine` 内部绝不调用 `Date.now`、`performance.now` 或 `Math.random`；所有时间来自 `step(dtS)` 累加的 `timeSimS`。`getState()` 每次返回全新深拷贝快照（所有嵌套对象/数组/17 键 `surfacesDeg` 均新建），调用方修改快照不影响引擎。`step()` 本身不返回对象以减少 120 Hz 下分配，应用在每个渲染帧结束所有子步后只调用一次 `getState()`。
- `step(dtS = FIXED_DT_S)` 校验：若 `!(dtS > 0 && dtS <= 0.05 && Number.isFinite(dtS))` 同步抛 `RangeError`；若 `paused === true` 直接返回（不推进任何内部状态，`timeSimS`、`stepIndex` 不变）。正常推进一步后 `stepIndex += 1`、`timeSimS += dtS`（为避免浮点累加误差导致确定性比较毛刺，内部用整数 `stepIndex` 并按 `timeSimS = stepIndex * FIXED_DT_S` 计算标准步；若外部传非标准 dt 测试步长，则在 `reset` 后固定使用同一 dt 序列保证确定性——契约规定应用永远只传 `FIXED_DT_S`）。

### 5.2 ISA 大气（`sampleISAAtmosphere`）

输入先夹紧到 `[-500, 32000]` m（`FlightState.atmosphere.altitudeM` 返回夹紧后的实际采样高度）：
- 海平面参数：`T0 = 288.15 K`、`p0 = 101325 Pa`、温度递减率 `L = 0.0065 K/m`、重力 `g0 = 9.80665`、气体常数 `R = 287.05287`、`γ = 1.4`。
- 高度 `0 ≤ h ≤ 11000`：`T = T0 - L*h`，`p = p0 * (T/T0)^(g0/(R*L))`；`-500 ≤ h < 0` 用同一公式向下延拓。
- 高度 `11000 < h ≤ 20000`：等温 `T = 216.65 K`，`p = p11 * exp(-g0*(h-11000)/(R*216.65))`，其中 `p11 = p0*(216.65/T0)^(g0/(R*0.0065))`（精确计算值 `22632.040 Pa`）。
- 高度 `20000 < h ≤ 32000`（ISA 扩展段，温度递减率反向 `L2 = -0.001 K/m`）：`T = 216.65 + 0.001*(h-20000)`，`p = p20 * (T/216.65)^(-g0/(R*0.001))`，`p20 = 5474.877 Pa`。在 `20 km` 边界 `T` 连续（两侧导数按分段常数跳变属 ISA 标准定义），`p` 连续且相对跳变 `<1e-3`。
- 密度 `rho = p / (R*T)`；声速 `a = sqrt(1.4 * R * T)`；动力粘度用 Sutherland 公式：`mu = 1.458e-6 * T^1.5 / (T + 110.4)`（Pa·s，0 km 时约 `1.7894e-5`，供气动 Reynolds 修正或阻力项参考）。
- 基准锚点（测试用）：`0 m`：`T=288.15 K, p=101325 Pa, rho≈1.225000, a≈340.294 m/s, mu≈1.7894e-5`；`11000 m`：`T=216.65, p≈22632.04, rho≈0.363918, a≈295.069`；`20000 m`：`T=216.65, p≈5474.877, rho≈0.088035, a≈295.069`；`32000 m`：`T≈228.65, p≈868.016, rho≈0.013225`。

### 5.3 6-DOF 刚体方程与积分器

采用固定步长 **经典四阶 Runge-Kutta（RK4）**，积分状态向量 `y = (p(3), v(3), q(4), ω(3))`（质量与惯量在单步内取步初值；若考虑燃油缓变，RK4 各阶段用当前阶段质量亦可，合同只要求确定性且固定步一致）：

- `dp/dt = v`（世界系地速）。
- `dv/dt = (F_aero_w + F_thrust_w + F_ground_w) / m + g_w`，其中 `g_w = { x:0, y:-G0_MPS2, z:0 }`；`F_aero_w = qRotateVec3(q, F_aero_b)`，`F_thrust_w = qRotateVec3(q, thrustVectorBodyN)`；地面软接触力 `F_ground_w` 在 §5.9 计算（RK4 中间步调用时以该阶段近似位置计算并限幅防发散）。
- `dq/dt = 0.5 * qMul(q, { x:ωx, y:ωy, z:ωz, w:0 })`（四元数纯向量表示为 `Quat` 参与 `qMul`）。每步结束 `q ← qNormalize(q)`，且用连续正负号约束 `if (dot4(q, q_prevStep) < 0) q = -q`（保持相邻快照四元数同半球，避免插值取反路径抖动——`qSlerp` 虽处理符号，保持同半球也让快照差分测试更直观）。
- 转动动力学（欧拉刚体方程在主轴机体系，惯量对角张量 `diag(Ix, Iy, Iz)` 对应 `inertiaBodyKgM2 = {x:Ix, y:Iy, z:Iz}`）：
  `dω/dt = I⁻¹ ( M_aero_b + M_thrust_b + M_controlReaction_b - cross3(ω, I*ω) )`，其中 `I*ω = {x:Ix*ωx, y:Iy*ωy, z:Iz*ωz}`，`I⁻¹(·)` 为各轴除以对应惯量（禁止为零：默认 `Ix=1.65e6`（俯仰轴 X）、`Iy=2.10e6`（偏航轴 Y）、`Iz=3.40e5`（滚转轴 Z）kg·m²，任何自定义 config 最小夹紧到 `1e3`）。注意**滚转惯量 `Iz` 最小**因为机体绕纵轴 Z 滚转，切勿把 `Ix` 当滚转惯量。燃油减少时 `massKg = dryMassKg + fuelKg`（`dryMassKg = initialMassKg - initialFuelKg`，默认 `48000 - 11000 = 37000 kg`），惯量按 `massKg / initialMassKg` 比例缩放（假设质心不变）。
- 单步总外力与力矩在步内缓存为 `lastForces`/`lastMoments` 供 `getState().forcesBodyN`（含 `aero`、`thrust` 向量）与力矩调试/气动注释使用；`loadFactorG` 使用最终该步的 `F_aero + F_thrust` 比力（不含重力与地面约束冲击力？地面接触时飞行员也感到法向过载，因此若发生地面接触支撑力，`specificForceWorld` 分子应为 `F_aero + F_thrust + F_ground` 除以质量，即除重力外所有外力之和——与地面支撑一致，停机时 `loadFactorG ≈ +1`！本合同采用此物理自洽定义，§3.5 同步理解）。
- 数值保护：若一步结束出现任何 `!Number.isFinite`（位置/速度/四元数/角速度/质量/作动器/气动力）或 `|ω_axis| > 6 rad/s` 持续异常发散，**回滚到该步之前的深拷贝状态**、不递增 `stepIndex`（恢复 `timeSimS`），置 `paused = true`，把当前机动（若有）置为 `status: 'failed'`、`abortReason: 'numerical-guard'`，`warnings` 加入 `{ code: 'numerical-guard', severity: 'warning', labelZh: '仿真数值保护已介入并暂停', value: 0, limit: 0 }`。绝不把 NaN 交给 UI 或 Three。

### 5.4 气动模型结构（参数均为 SIM 假设，集中存于 `AircraftConfig.aero`）

气动力在机体系计算并绕参考重心取力矩，矢量正负遵循 §3.3/§3.5：阻力沿 `-vAirB` 方向（若 `V>0.1`），升力在机体对称平面内垂直于相对气流向上（机体 `+Y` 侧，侧滑引起的小修正与侧力共同处理）；推荐将三分量表达为风轴或稳定轴变换，但对外 `forcesBodyN.aero` 必须是机体坐标力向量。允许 t4 选择「升力/阻力/侧力极曲线 + 力矩系数导数」标准工程公式，只需满足以下参数接口与方向约束：

- **展弦比一致性**：`AR = wingspanM² / S ≈ 19.812² / 219 ≈ 1.793`（低展弦比大三角）。线性升力斜率默认 `liftSlopePerRad = 2.8`（与低 AR 有限翼理论值 ~2.6–2.8 相符）、`cl0 = 0.05`、`clMax = 1.15`、`alphaStallRad = 0.38 rad`（约 21.8°，均在底稿 §4.3 的 1.0–1.3 CLmax 占位区间）。
- **非线性升力曲线**：在 `|α| < α_stall` 用线性段 `CL_lin = cl0 + liftSlopePerRad * α` 并平滑过渡到峰值 `clMax`；超过 `alphaStallRad` 后不要保持平台假升力，按 smoothstep 混合到平板大迎角模型 `CL_flat = 1.1 * sin(2α)`（在 25–40° 保持较高升力但随动压与阻力剧增，40° 后显著回落）并增大俯仰力矩发散/低头或上仰非线性。必须保证 `CL(α)` 连续且奇对称近似对称（`cl0` 小偏移允许）。
- **阻力极曲线**：`CD0(M)` 在亚音速 `cd0Subsonic = 0.0135` 随马赫数在 `waveDragMachStart = 0.85` 到 `waveDragMachFull = 1.30` 间用 smoothstep 增加到 `cd0Supersonic = 0.0205`（波阻上升假设）；诱导阻力 `CDi = inducedDragFactor * CL²`（`inducedDragFactor = 0.25`，对应 Oswald 效率约 0.70）；大迎角/分离附加压差阻力项随 `sin²(α)` 与失速因子平滑增加（例如 `cdHighAoa * (1 - cos(2α))/2` 或等效形式，参数内部定并记录于 flight-model.md）。配置项另加：`cdGearDown = 0.025` 乘以 `gearPosition`、`cdAirbrakeMax = 0.095` 乘以对称平均开裂面开度比例 `(mean(sbrOpenDeg) / 50)`。
- **侧力与横航向稳定性**：侧力系数 `CY = -sideForceBetaSlope * beta`（`sideForceBetaSlope = 1.4`，沿机体 `+X` 为正，故正 β 右来风推机体向 `-X` 左）；静稳定性导数 `pitchStaticCmAlphaPerRad = -0.35`（对应抬头力矩 `Mx`：正 α 产生负 `Mx` 低头恢复力矩，`Mx_aero ∝ qBar*S*refChord*(pitchStaticCmAlphaPerRad*α + 阻尼项 + 舵面项)`，注意符号与 `Mx` 正=抬头一致）。偏航静稳定须使正 β（右来风）产生把机头转向右来风的恢复力矩，即**偏航左正 `My` 为负**（右偏航）——因此偏航静稳项 `My ∝ -yawWeathervaneCoeff * beta`（系数为正），方向舵右偏航指令产生负 `My`。横航向交叉阻尼与滚转阻尼须使非零角速度在无操纵输入时逐渐衰减。具体无量纲导数常数由 t4 调参并在 `docs/flight-model.md` 列表标注 SIM 与推导依据；验收以 `tests/sim` 的力/力矩方向、配平与阻尼响应测试为准。
- **失速/偏离行为**：当 `|α|` 超过 `alphaStallRad` 时升力增长停滞/回落、阻力非线性上升、俯仰/横滚阻尼下降并引入确定性的小幅涡流不对称力矩（只用解析函数 `sin(k*timeSimS)` 或基于 `timeSimS` 的确定性值噪声，禁止 `Math.random()`），使无操纵的大迎角状态不会奇迹般自稳，而有 P2 TVC 控制输入时可被控制器改出。
- **控制面效应必须与作动角 `actuators.surfacesDeg` 耦合**（而不是直接耦合原始杆量）：气动力/力矩计算读取作动器**实际角度**，从而舵机速率限制、位置限制、作动延迟和检视测试都能真实反映到物理上。同时作动器位置也驱动模型视觉（见 §8 状态流），保证「看到舵面动 → 随后气动力变」的因果链。

### 5.5 推进、加力与 TVC 矢量模型（`AircraftConfig.propulsion`）

默认 SIM 参数（已经过 §4 推力-阻力闭合验算）：
- `dryThrustPerEngineN = 98000`（3 台海平面军推合计 `294 kN`）；`afterburnerThrustPerEngineN = 132000`（3 台海平面最大加力合计 `396 kN`，在默认 48 t 起飞/试验质量下最大 `T/W = 396000 / (48000*9.80665) ≈ 0.841`，落在底稿 §4.3 的 T/W `0.7–0.9` 仿真假设区间）。
- **推力目标与油门/加力门限**：慢车比例 `idleThrustFraction = 0.06`。无加力目标推力 `T_mil_cmd = T_dry_total * (idleThrustFraction + (1 - idleThrustFraction) * throttle)`。加力有效系数 `abEff = throttle >= 0.85 ? clamp(afterburner, 0, 1) : 0`（油门 <0.85 时即使 `ControlInput.afterburner > 0` 也不产生加力推力，`FlightState.afterburner01` 作为**实际加力燃料占比**报告 `0` 并给 UI 一个 info 提示条件；控制器 M1 始终将 `ControlInput.afterburner` 设为 0）。指令目标总推力 `T_cmd = (1 - abEff) * T_mil_cmd + abEff * T_ab_total`（其中 `T_ab_total = 3 * afterburnerThrustPerEngineN`，在 `abEff` 处线性混合干/加力燃烧段推力）。当 `fuelKg <= 0` 时 `abEff = 0` 且推力目标强制为 `0`（发动机停车，加注/复位后恢复），并给出 `fuel-starved` 告警。
- **高度与速度推力衰减（带冲压恢复）**：定义瞬时高度密度比 `rρ = ρ(h)/ρ0`，环境因子 `lapseFactor = clamp(rρ^thrustLapseDensityExponent * (1 + thrustRamMachGainPerMach * max(0, mach - 0.8)), thrustLapseMinFactor, 1.35)`，默认指数 `0.55`、冲压增益 `0.18`、下限 `0.12`。环境修正后的目标推力 `T_target = T_cmd * lapseFactor`。在 13 km / M1.4 时，`rρ ≈ 0.235`，`lapseFactor ≈ 0.50`，干军推合计约 `140.5 kN`，而平飞阻力约 `113 kN`（`CD ≈ 0.0228`），有约 `+27 kN` 正裕度——因此 M1 在默认 SIM 参数下确实能不开发加力维持并小幅加速到 M1.4，而把推力减半则无法维持（FR-020 对照实验物理成立）。
- **发动机转速/推力一阶滞后**：用指数精确更新 `spool = 1 - exp(-dt / spoolTimeConstantS)`（默认 `tau = 1.6 s`），维护平滑推力状态 `T_smooth ← T_smooth + (T_target - T_smooth) * spool`，积分确定性且不会因步长突变发散。`FlightState.throttle01` 报告等效干推力输出比例（夹紧 `[0,1]`），`FlightState.afterburner01` 报告当前平滑推力中高于干推部分的实际占比或 `abEff` 平滑态（取 `abEff` 经同一滞后系数平滑的值，便于视觉火焰连续），`actuators.thrustN` 报告未矢量化的平滑总推力标量 `T_smooth`（N）。
- **TVC 方向与推力损失**（`actuators.tvcPitchDeg` ∈ `[-15, +15]`、`tvcYawDeg` ∈ `[-10, +10]`，度为实际作动角）：
  推力单位方向 `d` = 把机体前向 `(0,0,-1)` 先绕 `+X` 旋转 `+pitchRad`（正 pitchRad 使推力矢量朝向 `+Y` 上）、再绕 `+Y` 旋转 `-yawRad`（正 yawRad 使推力矢量朝向 `+X` 右），即解析分量：
  `d = { x: sin(yawRad)*cos(pitchRad), y: sin(pitchRad), z: -cos(pitchRad)*cos(yawRad) }`（验证 `pitchRad`/`yawRad` 单轴时满足 `tvcPitchDeg`/`tvcYawDeg` 定义恒等式且模长为 1）。
  总推力矢量（机体系）`thrustVectorBodyN = d * T_smooth * cosEff`，其中 `cosEff = (1 - tvcThrustLossFactor) + tvcThrustLossFactor * (cos(pitchRad)*cos(yawRad))`——令 `tvcThrustLossFactor = 1`（纯几何投影）时 `cosEff = cos(pitch)*cos(yaw)`，即偏转角度越大轴向有效推力按余弦损失；设 config 字段 `tvcThrustCosLoss: true`（true 时 `cosEff = cos(pitchRad)*cos(yawRad)`，false 时 `1`），默认 `true`。因此当 `pitch=0,yaw=0` 时 `thrustVectorBodyN = {x:0, y:0, z:-T_smooth}`（向 `-Z` 前推），`|thrustVectorBodyN| = T_smooth * cos(pitch)cos(yaw)`。`actuators.thrustN` 定义为 `length3(thrustVectorBodyN)`（实际合推力大小）还是标量 `T_smooth`？统一规定：**`actuators.thrustN = length3(thrustVectorBodyN)`**（实际作用推力矢量模长），无 TVC 偏角时与 `T_smooth` 相等；UI 显示的推力 kN 与它比照。
- **喷口力矩（不做假力矩）**：三个喷口中心在机体系的力作用位置 `r_i` 取自 `P2_GEOMETRY` 与机体长度参数：`x_i = nozzleXFractionsOfSpan[i] * wingspanM`（默认 `[-0.13, 0, 0.13]*19.812 = [-2.57556, 0, +2.57556] m`），`y_i = nozzleCenterYBodyM`（默认 `0.15 m`，接近机尾上段轴线，`P2_GEOMETRY` 常量统一给出），`z_i = lengthM * (1 - cgFromNoseFraction) - thrustInsetFromTailM`（默认 `10.20492 - 1.0 = 9.20492 m`，尾喷口在重心之后）。每个喷口承担 `1/3` 推力向量（可允许三发对称系数 1/3 固定，中央慢车停车玩法为非目标）：`F_i = thrustVectorBodyN * (1/3)`，`M_thrust_b = Σ cross3(r_i, F_i)`。这样负 `tvcPitchDeg`（推力向机尾下方偏）在 `z_i>0` 处自动产生 `Mx = -z*Fy > 0` 抬头力矩，正 `tvcYawDeg`（推力向右偏）在 `z_i>0` 处自动产生 `My = z*Fx > 0` 左偏航力矩——完全由叉积自洽得出。作动器角 `tvcPitchDeg/tvcYawDeg` 按速率限制（`45 °/s` SIM）趋向控制器混合指令。
- **耗油**：每秒耗油率 `fuelFlowKgS = dryThrustPartN * tsfcDryKgPerNPerS + abExtraPartN * tsfcAbKgPerNPerS`，其中 `dryThrustPartN = min(T_smooth, T_mil_total_at_current_lapse?)`——为避免歧义直接定义：`abFraction = afterburner01`（当前加力占比），`fuelFlowKgS = T_smooth * ((1 - abFraction) * tsfcDryKgPerNPerS + abFraction * tsfcAbKgPerNPerS)`，`tsfcDry = 2.7e-5 kg/(N·s)`、`tsfcAb = 6.0e-5 kg/(N·s)`（SIM）。`fuelKg = max(0, fuelKg - fuelFlowKgS * dt)`，夹紧非负。

### 5.6 控制输入 → 分配 → 作动器（含精确符号表）

`ControlInput` 字段与边界：`pitch ∈ [-1,1]`（正=拉杆抬头）、`roll ∈ [-1,1]`（正=右滚）、`yaw ∈ [-1,1]`（正=右偏航）、`throttle ∈ [0,1]`、`afterburner ∈ [0,1]`、`airbrake ∈ [0,1]`、`gearDown: boolean`。SimEngine 在入口把数值字段 `Number.isFinite` 校验后夹紧到上述范围（非有限输入忽略该字段保持旧值，防止外部脏数据污染）。

**手动辅助模式**（`ManualFlightSettings`）：
- `attitudeAssist: boolean`（默认 `true`）、`autoCoordination: boolean`（默认 `true`）、`envelopeProtection: boolean`（默认 `true`）、`maxBankDeg: number`（默认 `65`）。
- `attitudeAssist = true` 时，手动杆量解释为**目标角速度/姿态引导**而非直接裸舵偏：例如滚转杆 `roll` 映射目标滚转角速度（右滚为正对应 `ωz` 负：`ωz_target = -roll * 1.2 rad/s`），松杆 `|roll| < 0.05` 时若当前坡度在 `±maxBankDeg` 内给轻微自动回平滚转指令（目标把坡度收敛向 0，时间常数约 2.5 s）；俯仰杆 `pitch` 映射目标法向过载增量或俯仰角速度（拉杆 `pitch>0` → 目标 `loadFactor` 向 `1 + pitch*3.0 g` 或目标俯仰角速度 `+pitch*0.35 rad/s`，二选一由 t4 在 flight-model.md 固定，要求平飞松杆无明显振荡）；`autoCoordination` 根据滚转/坡度给适量协调方向舵目标抑制侧滑 β。上述全部只改变传入分配器的有效杆量，再经下面的混控器变成舵面角。
- `envelopeProtection = true` 时，若 `alphaRad` 接近 `alphaStallRad * 0.85`（约 18.5°）或 `|loadFactorG| > 6.0`（低于 6.5 结构上限留余量），在分配器处对会进一步增大迎角/过载的俯仰舵目标进行限幅并给 `alpha-high`/`g-pos-limit` 告警——**只限舵令，不改速度或姿态**。

**基础混控公式（输入有效杆量 `p = pitch`、`r = roll`、`y = yaw`、减速板 `b = airbrake`）**：
- 升降副翼基础俯仰项：`e0 = -22 * p`（度；`p>0` 抬头 → `e0<0` 后缘上偏）。验算：后缘上偏减小尾缘后段升力/产生向下气动力增量（`Fy` 负）作用于重心后方 `z>0`，由 `Mx = -z*Fy` 得 `Mx > 0` 抬头，符号与物理一致。
- 滚转差动项（右滚 `r>0` 需要左翼增升、右翼减升，使 `Mz < 0`）：左翼加 `r * 14`、右翼减 `r * 14`。站位权重 `W = [0.7, 0.9, 1.0, 1.0]` 对应 `elv-*-1`（最内）到 `elv-*-4`（最外靠开裂面）。
  `target(elv-l-k) = clamp((e0 + 14*r) * W[k-1], -25, 25)`；`target(elv-r-k) = clamp((e0 - 14*r) * W[k-1], -25, 25)`。
- 中央 5 段俯仰配平：`target(ctr-j) = clamp(e0 * 0.55, -20, 20)`（所有 `j=1..5`；偏航差动由开裂面承担）。
- 开裂式舵面左右平均张开度：基础对称开度 `degBase = 50 * b`；方向舵差动让右偏航（`y>0`）时右侧开更多、左侧开更少：
  `targetOpen(sbr-r-up) = targetOpen(sbr-r-lo) = clamp(degBase + 20*y, 0, 55)`；
  `targetOpen(sbr-l-up) = targetOpen(sbr-l-lo) = clamp(degBase - 20*y, 0, 55)`。
  注意 `sbr` 在 `ActuatorState.surfacesDeg` 中存的是**非负张开角度量**（`0` 为贴合闭合，`55` 为最大张开）；当 `y = +1` 且 `b = 0` 时右侧开 `20°`、左侧 `0°`，右侧阻力更大（右舷 `+X` 处向后 `+Z` 阻力 `Fz>0`）产生 `My = -x*Fz < 0` 右偏航力矩——再次与体轴右手规则自洽！
- TVC 混合目标（仅 P2 有，默认 P2 总是启用 TVC 作动通道但幅度由分配律决定）：
  `target(tvcPitchDeg) = clamp(-15 * pitchCmdEffective, -15, 15)`（拉杆抬头 `pitch>0` → `tvcPitchDeg<0` → 推力矢量的机体系 `y` 分量为负、尾部向下推 → 抬头 `Mx>0`，正确！）；
  `target(tvcYawDeg) = clamp(-10 * yawCmdEffective, -10, 10)`（右偏航指令 `y>0` → `tvcYawDeg<0` → 推力 `x` 分量向 `-X` 左 → 尾部向左推 → 机头向右转（`My = z*Fx < 0`），正确！）。
- 舵机位置/速率限制：升降副翼与中央段速率上限 `90 °/s`，开裂面开合速率上限 `60 °/s`（收放同速率），TVC 作动角速率上限 `45 °/s`；每个固定步把实际角朝目标移动 `min(|target - actual|, rateDegPerS * dt)`，再夹紧到 `SURFACE_DEFLECTION_LIMITS_DEG`（elv `-25..+25`、ctr `-25..+25` 受混控 ±20 软约束、sbr `0..55`）。
- 起落架：`ControlInput.gearDown` 布尔目标驱动 `gearPosition` 以 `1/gearTransitTimeS`（默认 `1/10 s⁻¹`）线性朝 `1` 或 `0` 移动并夹紧 `[0,1]`（速率连续、无跳变）。`gearPosition` 从 0 到 1 单调不减（收放方向翻转时立即反向，仍连续）。

### 5.7 控制面与 TVC 力矩在气动模型中的接入

为满足「看到舵面偏转 → 气动力变化」，t4 在 `aero.ts` 中把以下控制贡献加到总升力/阻力/侧力/力矩上（参数写进 `AircraftConfig.aero.controlEffectiveness` 或在 flight-model.md 固定并纳入 config，推荐放进 `AircraftConfig.aero` 扁平数值字段，见 contracts `AeroAssumptions`）：
- 升降副翼平均后缘偏角 `δe_deg = mean(elv-l-*, elv-r-*)`（正=后缘下偏）：有效迎角增量 `Δα_e = δe_rad * elevonLiftPerRad`（默认 `0.45` 无因次升力系数增量每弧度，`clDeltaPerRadDeflection = 0.45`），其产生的附加升力作用于重心后 `controlLeverArmM`（默认 `4.8 m`）处，因此 TE 下偏（正 δe）产生**低头**力矩 `Mx` 负增量（公式 `-z_lever * ΔL` 经机体系叉积保证）。这自动抵消纯几何俯仰混控配平或形成正确杆力梯度；俯仰静稳项与阻尼项共同决定短周期阻尼比。
- 差动滚转项：左右平均差 `δrollDiff_deg = mean(elv-l) - mean(elv-r)`（左翼更下偏为正）：产生滚转右正对应 `Mz < 0` 的力矩，系数 `rollControlMomentCoeff`（标定到满杆 1 s 内滚转角速度达到约 `0.6–1.2 rad/s` 的合理重型机响应并受 `Iz = 3.4e5` 支配）。
- 方向舵/开裂面差动阻力 yaw：可直接按左右两侧开裂面实际平均张角计算两侧附加阻力 `D_sb_L` 和 `D_sb_R` 并施加在横向位置 `x_sb ≈ ±0.40 * wingspanM`（约 ±7.92 m）处的力向量 `(0, 0, +D_sb_side)` 上——叉积自动产生正确 yaw 力矩与附加滚转耦合，不用手写易错 yaw 导数！同样 `D_airbrake` 总阻力也来自这两个物理力向量，保证左右不对称张开自然同时增加总阻力和偏航力矩。这是推荐的实现方式，物理透明且自动通过左右/偏航方向测试。

### 5.8 机动运行器、进入初态与场景生命周期（Runner）

- `ManeuverEntrySpec` 字段（见 contracts）：`startPositionWorldM`、`headingDeg`、`pitchDeg`、`rollDeg`（默认 0）、`mach`、`throttle`、`afterburner`、`airbrake`、`gearDown`、`initialGearPosition01`（M6 给 `1`，其他给 `0`）。
- 初始化进入态（仅在 `startManeuver` / `resetManeuver` / `reset` 调用，绝不在运行步调用）：
  - 姿态四元数由 `qFromHeadingPitchRoll(degToRad(headingDeg), degToRad(pitchDeg), degToRad(rollDeg))` 生成。
  - 局部大气与风速按 `startPositionWorldM` 采样；真实空速目标 `V_air = mach * a(h)`；初始地速 `velocityWorldMps = windAtInit.velocityWorldMps + (sin ψ * V_air, 0, -cos ψ * V_air)`（水平航向方向空速向量加风矢量，因此相对空速严格等于 `mach * a(h)`、初始迎角等于给定 `pitchDeg`（当 `roll=0`））。
  - `gearPosition = initialGearPosition01`；舵面角度按初始混控直接设为目标初值（避免第一帧舵机从 0 缓慢追赶造成进入扰动，这是初始化合法设置）；TVC 初始角为 0（M6 可为 0），油门平滑态初始化为对应稳态推力，燃油重置为 `initialFuelKg`；`timeSimS = 0`、`stepIndex = 0`，控制器 `reset()`，机动 metrics 清零并以初态填入基准值，`prevWarnings` 重算。这保证了同一 `startManeuver` 每次起点逐位一致（确定性 E2E 与 reset 测试成立）。
- 运行循环每固定步顺序（`step(dtS)` 内）：
  1. 若 `paused` 返回。记录 `preState` 深拷贝用于数值保护回滚。
  2. 计算当前控制源 `ControlInput`：
     - `mode === 'maneuver' && run.status === 'running'`：调用活动 `ManeuverController.computeCommand(ctx)`，把返回 `control` 字段逐个夹紧/过滤非有限值（若 `ControlInput` 整个非对象或 pitch 等核心字段非有限，则替换为 `{...neutral, throttle: 0.4}` 并把运行标 `failed` 原因 `controller-nonfinite`——在安全停机前不再让坏控制继续飞）；阶段跳转只允许跳转到 `definition.phases` 中 `index > currentPhaseIndex` 的合法下一阶段或 `completed=true`（禁止倒退阶段造成 progress 回退），同时记录 `phaseElapsedS = 0`。达到 `durationLimitS` 未完成时置 `status = 'failed'`（原因 `timeout`）或若控制器/目标条件已完成则 `completed`；硬包线/最低高度（`aglM < 15` 且非地面合法停稳状态且非 M6 末段接地条件）触发 `failed`/`aborted` 保护（给 `altitude-floor` 告警）。
     - `mode === 'attract'`：内部 `AttractController`（同样仅实现 `computeCommand(ctx)` 返回 `ControlInput`，`ctx.phase` 可传 attract 内部航段伪阶段但对外 `maneuverRun.maneuverId = null`）驾驶平缓绕靶场的航迹（例如以原点附近半径约 4–6 km 的缓转弯 racetrack/椭圆航路、高度目标约 1,500–2,500 m、速度目标 M0.55–0.75、坡度 ≤30°），通过 PID/比例导引生成 `pitch/roll/yaw/throttle/gearDown=false` 控制量。它**绝不写位置/姿态**。若用户切到 attract 且当前飞机已飞得离靶场太远或高度太低，内部 `reset()` 或由 UI 明确触发场景复位（`setMode('attract')` 本身保持当前连续状态并引导返航，不瞬移；若当前状态即将触地则 recovery 优先拉起）。
     - `mode === 'inspect'`：控制器不驱动飞行（应用在进入 inspect 时已调 `setPaused(true)`；即便有人不暂停直接 step，`inspect` 模式下也返回保持/阻尼安全控制，不改变位置以外的非正常值——最简单统一规定：`step` 在 `mode === 'inspect'` 时与 `paused` 一样不推进物理积分并立即返回，保证检视台架绝对稳定！把这条写死：`if (this.paused || this.mode === 'inspect') return;`）。
     - `mode === 'manual'`：若 recovery 激活（`activeAssist === 'recovery'`），内部 `RecoveryController` 生成控制量覆盖手动杆（但用户主动拉动有效杆量 `|pitch|+|roll| > 0.25` 时可视为接管解除 recovery，或 recovery 持续至安全条件达成后自动解除——合同规定：recovery 一直运行到达成 `|AoA| < 10°` 且 `|roll| < 15°` 或最长 35 s 后自动交还普通 SAS 手动，用户手动方向输入在 recovery 期间不争夺舵面以免振荡，UI 显示「自动改出中」徽标与可点击「立即接管手动」按钮——该按钮调用 `setManualRecoveryOff()`？为免加接口，规定调用 `setManualInput({ ... })` 不改变 recovery，新增 SimEngine 端口 `cancelRecovery(): void` 放入 contracts `SimEngine` 接口，干净明确）。否则用 `manualInput` 与 `ManualFlightSettings` 生成有效操纵量。
  3. 混控（§5.6）得到目标舵面/减速板/TVC 角并更新作动器实际角（速率/位置限制）与起落架行程。
  4. 用更新后的实际作动角、当前大气/风场与 `ControlInput` 油门/加力计算推进和舵机相关导数项，执行 RK4 一步积分（重力、气动、推力、地面约束）并归一化四元数。注意每个固定步内控制器只评估一次（零阶保持），保证控制器频率恒为 120 Hz 确定性。
  5. 若 `mode === 'maneuver' && status === 'running'` 更新 metrics（`maxNormalG` 等极值单调更新，`elapsedS` 与 `timeSimS` 同步，`phaseElapsedS += dtS`）和 `progress01`（单调不减公式见 contracts 注释：按阶段期望时长加权的完成比例并取历史最大值，完成时强制 `1`），检查自然完成条件、燃油/限制告警并更新 `FlightState.warnings`。
  6. 执行非有限数值保护（§5.3）。
- 状态机允许转换：`idle → running`（startManeuver）；`running ↔ paused`（由 `setPaused` 同时映射 UI/引擎 `paused`；注意 `ManeuverRunState.status` 在暂停时也切到 `'paused'`，恢复时回到 `'running'`，引擎顶层 `paused` 字段与之一致）；`running|paused → completed | aborted | failed`；`completed|aborted|failed|idle → running`（重新 startManeuver）或 `→ idle`（`resetManeuver` 把目标机放置进入态、paused=true、status=idle）。`setMode('manual')` 若当前机动 `running/paused` 则置 `status='aborted'`、`abortReason='manual-takeover'`，飞机物理状态连续保持。`abortManeuver({recover})` 把状态置 `aborted`、原因默认 `user-abort`、`mode` 切为 `manual`，若 `recover=true` 则置 recovery 激活（`activeAssist='recovery'`）并保持未暂停让改出控制器工作。`setMode('inspect')` 只改 `mode`（同时引擎 `step` 在 inspect 不推进），UI 负责同步 `paused=true` 显示一致——为避免 `getState().paused` 与 UI 不一致，规定 `SimEngine.setMode('inspect')` **内部直接置 `paused = true`**，`setMode` 到 `attract|maneuver|manual` 时不擅自改 `paused`（由调用方/UI 决定何时解除暂停；`startManeuver` 会置 `paused=false`）。

### 5.9 地面约束与地形净空

- 地面高程：共享纯函数 `groundSurfaceM(x, z, seed) = Math.max(sampleTerrainHeightM(x, z, seed), WATER_LEVEL_M)`（水面在 `0 m`，机体若落在海面以下物理位置也受海面支撑力近似处理；M6 全程在标高 40 m 干盐湖上）。`aglM = positionWorldM.y - groundSurfaceM(positionWorldM.x, positionWorldM.z, seed)`。环境网格干盐湖部分高度严格为 40 m，因此 M6 的 AGL 与视觉地面完全一致。
- 起落架全放下（`gearPosition > 0.95`）时机腹/机轮触地基准点位于重心下方 `cgHeightAboveGroundM`（默认 `2.6 m`）；起落架收起或收放中时用机腹安全半高 `bellyClearanceM`（默认 `1.5 m`）并在近地给 `gear-not-down`/`altitude-floor` 告警。软接触弹簧-阻尼：当 `penetration = (groundY + clearance) - positionWorldM.y > 0` 时施加世界竖直向上支撑力 `F_ground = m * (K_ground * penetration + C_ground * max(0, -vy))`，取 `K_ground = 18.0 s⁻²`（等效 ω²≈18 约 0.68 Hz 软缓冲）、`C_ground = 7.0 s⁻¹`（阻尼），并限幅单步地面法向加速度不超过 `6 g`（防止爆炸性冲量）；同时当 `vy < 0` 且穿透量小于 0.05 m 时把 `vy` 阻尼到不小于 `-0.5 m/s`。着陆水平滑跑在 `y` 被稳定于 `groundY + 2.6` 附近，摩擦与转向小阻尼使地速缓慢降低而不翻覆。测试只要求平稳不穿透（最大瞬时穿透 ≤0.2 m 后回弹）和数值有限。

---

## 6. 共享纯函数底座（t3 在 `src/shared/**` 实现）

这四类函数同时供 t4、t5、t6 和测试使用，全部**零副作用、零 Three 运行时对象、零 `Math.random`**，必须放在 `src/shared/` 以便并行 lane 在 t3 完成后立即可用。签名见 contracts §B。

### 6.1 PRNG 与整数哈希（`prng.ts`）

- `mulberry32(seed: number): () => number`：标准 mulberry32 32 位算法，每次调用内部状态 `state = (state + 0x6D2B79F5) | 0`，再经 `Math.imul` 混合与无符号右移，返回 `[0, 1)` 浮点。相同整数种子产生完全相同序列。
- `hashInt2(ix: number, iz: number, seed: number): number`（纯函数，返回 `[0,1)`）：
  `h = (Math.imul(ix|0, 374761393) ^ Math.imul(iz|0, 668265263) ^ Math.imul(seed|0, 1442695041)) | 0`；
  `h = Math.imul(h ^ (h >>> 13), 1274126177)`；
  `h = h ^ (h >>> 16)`；
  返回 `(h >>> 0) / 4294967296`。整数运算跨 JS 引擎位级一致（不要用 `Math.sin` 哈希做跨平台决定性高度）。

### 6.2 共享地形高度 `sampleTerrainHeightM(x, z, seed): number`（`terrain.ts`）

为保证地形网格（t6）、地面碰撞与 AGL（t4）及测试三者逐点一致，采用下方**精确公式**（不是建议，是合同）。辅助函数：
- 五次平滑权重：`quintic(t) = t^3 * (t*(t*6 - 15) + 10)`；双线性值噪声 `vnoise(x, z, seed)` 在整数格点用 `hashInt2` 取值，小数部分 `fx, fz` 取五次插值权重（已数值验证连续性）。
- `smoothstep(a, b, x)`：令 `u = clamp((x-a)/(b-a), 0, 1)`，返回 `u*u*(3 - 2*u)`。
- `fbm4(x, z, seed)`：4 个倍频之和，初始频率 `f=1`、振幅 `amp=0.5`，每轮加 `amp * vnoise(x*f, z*f, seed + i*1013)`（`i=0..3`），随后 `amp *= 0.5`、`f *= 2.03`，最后除以振幅和 `0.9375`。返回值位于 `[0,1]`。
- 主函数（所有坐标单位 m，`WATER_LEVEL_M=0`、`DRY_LAKE_ELEVATION_M=40` 等常量来自 contracts）：
  1. `r = hypot(x, z)`，`dryW = 1 - smoothstep(DRY_LAKE_FLAT_RADIUS_M (9000), DRY_LAKE_BLEND_OUTER_M (14000), r)`。
  2. `n1 = fbm4(x/6500, z/6500, seed)`；`n2 = fbm4(x/17000 + 31.7, z/17000 - 17.3, seed + 77)`；`mountainMask = smoothstep(0.50, 0.76, n2)`；`ridge = 1 - abs(2*vnoise(x/5200, z/5200, seed + 303) - 1)`。
  3. `landH = 180 + (n1 - 0.5)*520 + mountainMask*(ridge*ridge*3100 + 260)`。
  4. 东侧海岸线：`coastLine = 22000 + (n1 - 0.5)*9000`；`coastT = smoothstep(coastLine - 4500, coastLine + 6500, x)`；`outerH = landH*(1 - coastT) + (-145)*coastT`。
  5. 返回 `DRY_LAKE_ELEVATION_M (40) * dryW + outerH * (1 - dryW)`。
- 已验证性质：`hypot(x,z) ≤ 9000` 时恒精确等于 `40`；`x ≥ 35000` 时因 `coastT` 接近 1（结合 `dryW=0`）高度为 `-145 m`（海面下）；全域落在约 `[-145, 3640]` m（合同测试界 `[-160, 4200]`）；纯函数确定性。干盐湖平地给 M6 进场与检视/低空飞行提供完全平坦参照面；东侧大海与远处山脉提供高空俯视层次。

### 6.3 共享风场 `sampleWindField(positionWorldM, timeSimS, config): WindSample`（`wind.ts`）

- `WindConfig`：`{ enabled: boolean; prevailingEastMps: number; prevailingNorthMps: number; turbulence: number; altitudeGainPer10km: number; seed: number }`。默认（`DEFAULT_WIND_CONFIG`）：`enabled: true, prevailingEastMps: 10, prevailingNorthMps: 6, turbulence: 0.15, altitudeGainPer10km: 0.35, seed: 20251028`。`turbulence` 夹紧 `[0,1]`。
- 若 `config.enabled === false`：返回 `{ velocityWorldMps: {x:0,y:0,z:0}, gustVelocityWorldMps: {x:0,y:0,z:0}, turbulenceIntensity: 0 }`。
- 高度缩放 `scaleH = 1 + config.altitudeGainPer10km * clamp(y, 0, 20000) / 10000`。盛行水平风（世界系，注意北风对应世界 `-Z`）：
  `wx = config.prevailingEastMps * scaleH`，`wz = -config.prevailingNorthMps * scaleH`，`wy = 0`。
- 阵风（连续、有界、随风平流）令 `A = 12 * clamp(config.turbulence, 0, 1)`，`τ = timeSimS`，局部坐标随盛行风平流 `xp = x - wx*τ`、`zp = z - wz*τ`。三个轴的相位偏移由 `hashInt2(axis, 7, config.seed)*2π` 等确定性导出 `φ1, φ2, φ3`（在函数内纯计算，无状态）：
  - `gx = A * (0.5*sin(0.011*xp + 0.53*τ + φ1) + 0.3*sin(0.023*zp - 0.79*τ + φ2) + 0.2*sin(0.037*y + 0.31*τ + φ3))`
  - `gy = 0.6 * A * (0.5*sin(0.013*zp + 0.61*τ + φ2) + 0.5*sin(0.027*xp + 0.97*τ + φ3))`（垂直阵风系数 0.6，且系数和 ≤1 保证 `|gy| ≤ 0.6A`）
  - `gz = A * (0.5*sin(0.012*zp + 0.47*τ + φ3) + 0.3*sin(0.019*xp - 0.83*τ + φ1) + 0.2*sin(0.033*y - 0.29*τ + φ2))`
  每个水平分量有界 `|gx|, |gz| ≤ A`（湍流强度 1 时最大 12 m/s，默认 0.15 时约 1.8 m/s 轻柔扰动），连续可微。返回：`velocityWorldMps = {x: wx+gx, y: gy, z: wz+gz}`、`gustVelocityWorldMps = {x: gx, y: gy, z: gz}`、`turbulenceIntensity = clamp(config.turbulence,0,1)`。SimEngine 每步只在采样点/当前位置调用该函数得到空气速度，环境用同一函数驱动画风粒子。

### 6.4 四元数/向量数学与插值（`math.ts`、`interpolate.ts`）

- `math.ts` 纯函数清单与签名在 contracts §B 精确列出。注意 `normalize3` 对长度 `<1e-12` 返回 `{0,0,0}`，`qFromAxisAngle` 对零轴返回 `IDENTITY_QUAT`；`clamp(v,min,max)` 当 `min>max` 时交换或抛错——规定始终满足调用方 `min ≤ max`，函数直接 `Math.min(max, Math.max(min, v))`。
- `interpolateFlightState(a, b, alpha)`：夹紧 `alpha ∈ [0,1]`。线性插值位置、速度、`velocityAirWorldMps`、角速度、质量、惯量、高度/AGL/垂直速度/空速/Mach/动压/α/β/过载、throttle/afterburner/fuel/specificEnergy 与各 `surfacesDeg`（17 键逐一 lerp）及 `gearPosition`、`tvcPitchDeg`、`tvcYawDeg`、`thrustN`；`orientationWorld` 用 `qSlerp(a.orientationWorld, b.orientationWorld, alpha)` 归一化；`headingRad/pitchRad/rollRad` 从插值后的四元数调 `flightEulerFromQuat` **重新计算**（避免跨越 ±π 直接线性插值航向跳 360°）；`timeSimS = a.timeSimS + alpha*(b.timeSimS - a.timeSimS)`，`stepIndex = b.stepIndex`；`atmosphere` 与 `wind` 的数值字段线性插值，`warnings`、`mode`、`paused`、`activeAssist` 取 `b` 的离散值（或当 `alpha < 0.5` 取 `a`？统一规定离散枚举/数组取 `b`，但 `paused` 取 `a.paused && b.paused` 使刚恢复步进时不提前误报？简单一致：离散非几何字段 `mode, activeAssist, warnings` 取 `b`，`paused` 取 `b.paused`；UI 徽章直接读 `AppState.paused` 或实时 `engine.getState().paused` 而非插值快照）。
- `mergeInspectionVisual(base: AircraftVisualState, inspection: InspectionState): AircraftVisualState`（同文件纯函数）：把 `InspectionState` 的起落架覆盖（非 null 时）、17 面单独覆盖、TVC 覆盖与座舱盖开度叠加到基础 `AircraftVisualState` 上，返回新对象供 `AppController` 调用 `scene.applyInspectionVisual`。
- `aircraftVisualFromFlight(state, options?: { canopyOpen01?: number; lightsOn?: boolean }): AircraftVisualState`：把 `actuators.surfacesDeg`（克隆）、`actuators.gearPosition`、`actuators.tvcPitchDeg/YawDeg` 映射到视觉态，`throttle01 = state.throttle01`、`afterburner01 = state.afterburner01`、`speedMps = state.airspeedMps`、`ambientPressurePa = state.atmosphere.pressurePa`，`canopyOpen01` 默认 `0`，`lightsOn` 默认 `true`。

---

## 7. 机体模型 lane 架构（t5，`src/model/**`）

- **工厂签名**：`createAircraft(options?: CreateAircraftOptions): AircraftHandles`（同步、纯 Three 对象构造，不抛网络请求、不要求 WebGL 上下文或 DOM canvas）。`options.config` 用深合并覆盖 `DEFAULT_AIRCRAFT_CONFIG`（仅合并 plain object，`variant` 非 `'P2'` 时抛错或忽略强制 `'P2'`——合同规定抛 `Error('Only P2 variant is supported')`）。内部质量/尺寸几何常数从合并后 `config.geometry` 读取。
- **轮廓先行**：先按 `planform.ts` 的站位表构建无尾改型三角/菱形平面形与前缘边条（LERX），用多截面放样 `BufferGeometry`（沿展向 `x` 站位与机身纵向 `z` 站位建立闭合截面环，顶点焊接或分组计算平滑/硬边法线：机头边条与机翼上下表面用硬朗折线棱线，机身与进气道 DSI 鼓包用平滑法线分区），避免「圆柱机身插三角板」的玩具感。横截面厚度按翼根 8–10% 弦长、翼尖 5–6%（SIM blockout）并随边条脊线过渡。
- **三进气道**：背部 DSI（机身中线 `x=0`，`zNorm 0.28–0.55` 区间，带明显前缘鼓包 bump 与前倾上唇，鼓包内侧深色进气唇口与遮挡内道）、两侧腹 DSI（中心 `x = ±0.13*wingspanM`，`zNorm 0.22–0.40`，下唇明显前掠、DSI 鼓包、开口朝向 `-Z` 前方、深色内壁至少延伸进唇口内部 1.5–2 m 或用内塞遮挡看不到看穿机身的直管）。P2 **不画 caret 分流斜板梯形唇**作为主造型（注意别与 DSI 前掠唇混淆），所有 DSI 细节在 provenance 标 A（构型）+ SIM（具体尺寸曲线）。
- **三组 2D TVC 喷口**：横向中心 `x = [-0.13, 0, +0.13]*wingspanM`，纵向位于尾部推进甲板末端（`zNorm ≈ 0.90–0.954`），三个棱角分明的矩形/梯形扩收敛截面，锯齿边缘、上下调节片铰接于独立枢轴、左右侧壁/导流片表达侧向偏转几何。喷口外侧布置 `nozzles: [leftObj, centerObj, rightObj]`（顺序固定 `[port(-X), center(0), starboard(+X)]`）与相机锚点 `nozzle-left/center/right`（挂在喷口可动节点下，随偏转微动）。后体上表面为平滑/浅斜推进甲板，**不挖 P1 式深内凹尾槽、不加上挑尾槽花瓣槽盖**。尾焰视觉用 additive 程序化 shader/渐变材质锥体挂在喷口尾部（按 `throttle01` 和 `afterburner01` 改变长度/亮度/马赫环纹理，不投射实时光源），材质与几何计入资源追踪。
- **17 个控制面枢轴**：`surfaces` 的 17 个键映射到枢轴 `Object3D`，且每个枢轴下放置一个子 `Object3D` 标记后缘中点（`userData.surfaceMarker = 'trailing-edge'`，纯空节点不占 draw call，供测试精确断言偏转方向），`applyVisualState` 按 `SURFACE_DEFLECTION_LIMITS_DEG` 夹紧后写入目标旋转（内部可对角度做极短平滑但 `getVisualState` 返回最后指令值，测试在调 `applyVisualState` 后立即检查枢轴四元数/矩阵已改变——因此 `applyVisualState` **必须同步设置枢轴变换**，不做延迟多帧才到的 tween！）：
  - `elv-*` 与 `ctr-*`：输入角度为正表示**后缘向下偏**。实现上用枢轴绕横向局部铰链轴旋转对应方向，保证几何后端点向 `-Y`（下）移动。测试方法：读取该枢轴下的后缘中点标记子节点（`userData.surfaceMarker === 'trailing-edge'`）经枢轴局部矩阵变换后的 `y` 坐标，验证 `deg=+20` 时低于 `deg=0`，从而与正负约定严格自证（无需猜网格顶点）！把这个测试写进 `tests/model` 是防止全机舵面方向反掉的利器。
  - `sbr-*-up` / `sbr-*-lo`：输入值是 `0..55°` 张开量，上下叶片各向相反方向（上叶向 `+Y` 上方张、下叶向 `-Y` 下方张）绕前缘/铰链轴打开，闭合时两叶片贴合形成外翼后缘延续面（留小缝）。测试：`open=45` 时 `sbr-*-up` 尾缘局部点 `y` 高于闭合态，`sbr-*-lo` 尾缘点 `y` 低于闭合态，且上下尖端间距明显增大。
- **起落架与舱门**：按 `gearPosition01 ∈ [0,1]` 映射支柱旋转与舱门开合。推荐确定性曲线：舱门开度 `door01 = gp >= 0.999 ? 0 : Math.min(1, gp / 0.22)`（放出后关门，收起末期关门），主支柱旋转进度 `strut01 = smoothstep(0.08, 0.88, gp)`（`smoothstep` 映射位置）。前起与主起所有轮子均为 2 个并排轮子（轮胎沿体轴 X 排列，轮轴沿 X，轮胎绕 X 轴旋转滚动）；P2 主起为「并排双轮小车」结构（每组左右两个轮子沿 X 并排，两侧主起总 4 个主轮 + 前起 2 个鼻轮 = 全机 6 个机轮，每个实体轮胎 mesh 设 `userData.isTire = true`（全机恰好 6 个轮胎：左主 2、右主 2、前起 2），其父组标 `userData.gearUnit`（`'main-left' | 'main-right' | 'nose'`），测试验证每个 `gearUnit` 下恰好 2 个轮胎且横向 X 间距 >0.2 m、纵向 Z 差 <0.15 m（证明 P2 并排双轮而非串列），极易测试！）。收起时支柱与轮子完全进入机腹轮舱内部且外侧由锯齿边舱门闭合遮蔽（无轮子悬空穿模在闭合门上）。
- **座舱盖、双座与孔径**：宽泡泡盖透明材质（`transparent: true`、`opacity ≈ 0.38–0.5`、`roughness ≈ 0.08`、环境反射强、深度写入关闭或透明排序最后，内部先绘制避免透明排序闪烁），内部做两个并排座椅/头枕与两块微倾斜 HUD 玻璃框，用微弱绿色反光材质片呼应 S7 描述（标注 A/C 非官方乘员确认）。两侧 EO 窗金铜金属/半透光泽，RF 孔径哑光深灰近黑。空速管位于机头前部（P2 较小较短，金属细杆，不夸大）。
- **涂装与材质（100% 程序化原创、Node 可执行）**：纹理一律使用 `THREE.DataTexture`（由 `mulberry32(seed)` 与整数哈希生成 `Uint8Array` 像素，设 `needsUpdate = true`、`colorSpace` 按用途设置 SRGB/无色彩空间）或纯 shader 节点噪声；**严禁在工厂里调用 `document.createElement('canvas')` 或 `OffscreenCanvas`**（保证 Node Vitest 默认 node 环境零 DOM 可构造）。所有网格设置 `castShadow`（仅主要体块与舵面/起落架，微细节 false）与 `receiveShadow = true`，所有 mesh 写入 `userData.airframePartId` 和 `userData.evidenceGrade`（取自 `PART_PROVENANCE`），轮胎 mesh 另加 `userData.isTire = true`，轮胎对父组加 `userData.gearUnit`。
- **Evidence Lens**：`setEvidenceOverlay('grade')` 时将各部件对应 mesh 的材质 `emissive` 设为 `EVIDENCE_GRADE_COLORS[grade]`、`emissiveIntensity` 设为适度值（如 `0.22`，不影响原贴图辨识），记录首次修改前的原 emissive 色值与强度；`setEvidenceOverlay('off')` 精确恢复原值。共享同一材质的 mesh 若属于不同证据等级，需要**按等级克隆材质或创建 5 个共享 tint 材质变体**（推荐预建每等级 overlay 材质变体缓存，切档不新分配 GPU 材质，切回恢复原共享材质引用——这样原材质完全未被改动，恢复最干净！采用此「按等级材质替换映射」方案，并保证 `dispose()` 把原材质和 overlay 变体都收入释放 Set）。
- **LOD 与性能**：`quality` 为 `high/medium/low` 控制截面环数、弦向分段数、舱门锯齿数与细小附件可见性；`setQuality(tier)` 可重建内部 LOD 几何并替换（先把旧 LOD 专属几何从释放集移除并立即 dispose，避免重建泄漏），保持同一个 `root` Group、所有必需 `anchors`/`partAnchors`/`parts`/`surfaces`/`nozzles` 句柄身份与 `partId` 不变（或者对内部 mesh 引用更新句柄表）。每次 `applyVisualState` 后调用方（或内部在读取世界坐标前）负责更新矩阵，合同规定 `getAnchorWorldPosition`/`getPartWorldPosition` 与 `getStats` 内部先调用 `this.root.updateMatrixWorld(true)` 确保读取准确。
- **释放（dispose）**：用资源追踪器在创建时把每个新建 `BufferGeometry`、`Material`、`Texture` 加入 `Set`（多个 mesh 共享同一材质只释放一次）；`dispose()` 幂等（第二次调用直接 return），把 `root` 从 `root.parent` 移除，遍历 Set 调用 `.dispose()` 并清空 Set、清空句柄映射（或保留空引用但 `disposed` 标志防再用——重复调用 `applyVisualState` 在已 dispose 后抛明确错误或忽略？规定静默忽略或抛错均可，但 `dispose` 本身绝不抛错）。测试用 `vi.spyOn(THREE.BufferGeometry.prototype, 'dispose')` 与 `Material.prototype.dispose` 验证所有创建的实例恰好释放一次（或至少被调用 ≥1 次且无遗漏，推荐验证创建数 == dispose 调用去重对象数）。

---

## 8. 环境 lane 架构（t6，`src/environment/**`）

- **工厂与场景所有权**：`createEnvironment({ scene, renderer, seed = 20251028, quality = 'high', windConfig })` 创建 `root: THREE.Group` 并 `scene.add(root)`，同时在 `root` 内放置 `DirectionalLight`（太阳，含阴影）、`HemisphereLight`（天光/地反照），设置 `scene.fog`（或自定义深度雾）与 `scene.environment`（PMREM 环境贴图）及可选 `scene.background`（若天空穹顶已覆盖全背景，`scene.background` 保持原值或设为深色常量并记录原值以便恢复）。`dispose()` 把 `root` 从 scene 移除、dispose 所有几何/材质/纹理/RenderTarget（含 PMREM 目标与 PMREMGenerator 本身），并把 `scene.fog`、`scene.environment`、`scene.background` 恢复为 `createEnvironment` 调用前保存的原值（**只在自己仍是当前设置者时恢复**，或记录原值直接恢复——规定直接恢复保存的原值，因为测试/应用中环境是这些属性的唯一管理者）。
- **Node 可测性与纯函数导出**：`tests/env` 在 Vitest 默认 `node` 环境运行（没有真实 WebGL2 context）。`createEnvironment` 在内部用 `try { ... } catch { ... }` 保护所有需要 `renderer` 真 GPU 调用的步骤（尤其是 `PMREMGenerator` 烘焙与 `renderer.compile`），当传入的是轻量 mock renderer（缺少真实 context）时跳过 PMREM 烘焙但正常创建所有 Object3D、材质、光源、地形网格与统计信息；`update(input)` 同样不得因 mock renderer 崩溃。同时从 `src/environment/pure.ts` 导出纯函数（并经 `src/environment/index.ts` re-export 供测试导入，不修改 contracts 中固定的 `createEnvironment` 签名）供单测直接测：
  - `computeSkySample(altitudeM: number, sunElevationDeg: number, quality: QualityTier): SkySample`（纯数据返回 zenithColorHex、horizonColorHex、hazeDensity、sunLightIntensity、sunLightColorHex、hemiIntensity、starVisibility 等数值——放进 `src/environment/pure.ts` 内部接口即可，跨 lane 契约不依赖它）。
  - `sampleCloudDensityWorld(x: number, y: number, z: number, timeSimS: number, seed: number): number`（0–1 解析多层云密度，与云实例放置共享种子分布中心，使「相机在视觉云团内」与 `getInCloudFactor()` 一致：最简单的可靠办法是让云实例的位置直接由若干离散云团中心列表生成，而 `sampleCloudDensityWorld` 计算相机点到所有附近云团椭球核的高斯叠加或距离场——云团中心列表纯数据预生成、固定 seed 可重算，入云检测精确对应可见云体，不存在两套随机噪声对不上的尴尬！强烈采用此「离散云团场 + 每团 billboard/体块集合」方案）。
  - 气流速度计算纯函数或校验逻辑保证 `EnvironmentHandle.getStats().meanRelativeFlowWorldMps` 反映实际粒子平均相对速度。所有粒子位置初值与更新位置都是内部状态（`reset` 概念在环境端不需要——sim 重置 `timeSimS` 回到 0 时，环境必须能处理 `timeSimS` **回退**！重要边界：t4 的 `startManeuver`/`reset` 会把 `timeSimS` 重置为 0。环境若用增量积分粒子位置或内部持续累加的 elapsedTime，sim reset 时会造成气流跳变或与 `timeSimS` 脱节。规定：环境的粒子/云动画一律以绝对 `input.timeSimS` 与确定性公式定位（或检测到 `timeSimS < lastTimeSimS` 时用种子化场重新初始化粒子到当前确定性相位），保证 sim reset 后环境画面干净可重现且粒子不卡死）。
- **天空与光照**：自定义 `ShaderMaterial` 天空穹顶（`BackSide`、`depthWrite: false`，`renderOrder = -100` 或先渲染），uniform 包含太阳方向单位向量、相机海拔高度、大气光学厚度缩放因子（约 `exp(-max(0, alt)/8500)`）、天顶/地平线瑞利散射近似色、Mie 太阳晕、太阳圆盘和星点层（单独 `Points` 或 shader 程序化星格，随高度 >12 km 或太阳高度 <5° 淡入，白天海平面不抢戏）。地平线弧线下弯感通过：①相机高海拔处看到的雾霭地平线边缘低于几何水平面（大气折射视觉偏移近似）和②远处地形裙边做成大半径球冠/平缓曲面向外延伸到 80–120 km（远处外环网格按地球曲率近似 `drop = d^2 / (2*R_eff)` 下沉，`R_eff` 取 `6_371_000 m` 或视觉夸张有效半径并记录于 environment-notes，使高空能看到曲率落差，但原点近处干盐湖高度严格按 `sampleTerrainHeightM` 不做下沉以免破坏近地 AGL！只在距离 `d > 25 km` 的外环平滑叠加曲率下沉）。
- **PMREM 环境反射**：用独立的轻量程序化天空场景（仅渐变/太阳简化穹顶，不复制大场景全量云/地形）经 `PMREMGenerator` 生成 `scene.environment`，让座舱盖、金色 EO 窗与金属喷口调节片有天空色温变化的真实反射。节流重烘焙：当 `sunElevationDeg` 距上次烘焙变化 `> 1.0°` 或画质档位改变时（且距离上次烘焙在真实帧数上 ≥30 帧以防拖动滑杆每帧重建——记录 `lastBakeTimeSimS` 或帧计数节流），重新生成前**先 dispose 旧的 PMREM renderTarget**，并将新纹理赋给 `scene.environment`；Node mock renderer 下跳过。把「改太阳角度 50 次 texture 净增有界」测试放在真实浏览器（Playwright）执行。
- **地形与水面**：
  - 使用围绕相机水平位置的 3 圈 LOD 瓦片环（或嵌套剪裁网格 GeoClipmap 式同心环，边缘裙边下拉 15–40 m 防止 LOD 缝隙透光——**裙边 + 高度采样以世界坐标对齐**是避免裂缝最简单可靠的办法）。内环覆盖以相机为中心 ±10 km、格距 ~80 m（约 250×250 网格或分 8×8 瓦片，按 §12 环境三角形预算控制总数 High ≤180k–240k 地形三角形）；中环延伸到 ±40 km；外环延伸到 ±110 km 并叠加远距曲率下沉。相机跨格移动时瓦片重新索引位置/重填顶点缓冲（复用预分配 BufferGeometry 或 LRU 释放旧瓦片），高度永远取 `sampleTerrainHeightM(worldX, worldZ, seed)`（在环边界相邻顶点同一世界网格坐标处采样值相同 + 裙边遮缝 → 无可见裂缝）。
  - 地形材质使用 `MeshStandardMaterial` + `vertexColors: true` 或 `onBeforeCompile` 自定义色带/雾效（`onBeforeCompile` 要保存 shader 引用统一 dispose 并避免与 WebGL 版本不兼容；直接用顶点色 + 自定义 onBeforeCompile 雾气/云影注入亦可，或简单可靠的 `MeshLambertMaterial`/`MeshStandardMaterial` 顶点色 + 场景 `FogExp2` 大气透视——**推荐稳健路线：顶点色 + 自定义注入云影 uniform 的 `MeshStandardMaterial` 或纯 `ShaderMaterial` 自写光照，t6 在 `environment-notes.md` 记录选择，但不得因复杂材质编译失败导致黑屏**）。顶点色规则：标高 40 m 干盐湖为浅暖盐碱土灰白 `#8D887B`（在场景光照下自然呈色，别过曝成纯白），低海拔平原为灰橄榄/土褐渐变，陡坡（法线 `y` 分量小）为深灰岩色，高海拔 >2300 m 淡灰岩雪混合，海岸过渡带沙色，水下海盆深蓝黑。原点 `(0, z)` 沿北南轴设简洁白色/浅色靶场十字与公里刻线环（离地抬高 0.1 m + polygonOffset，**标注为程序化靶场标定标记，不是真实机场跑道编号**）。
  - 水面单独一个水平大平面（或环片）在 `y = WATER_LEVEL_M (0)`，半透明深蓝/青灰 `MeshPhysicalMaterial` 或自定义 Fresnel shader，粗糙度随距离与风变化；由于干盐湖为 40 m，水面绝不会淹没干盐湖，只在东侧海盆（高度 -145 m）显出海岸与海面。
  - 云影：地形 shader/材质中投影采样与低云位置同相位的解析云影函数（把云团中心投影到地面，按太阳方向偏移云高对应阴影偏移 `offsetXZ = -sunDir.xz * (cloudAltitude / max(sunDir.y, 0.15))`），使地面暗斑与空中云团大致对齐；High/Medium 开启，Low 关闭（`EnvironmentFlags.cloudShadows` 为 false 时也关闭）。
- **三层云与入云过渡**：三个高度带（低层 1.2–3.5 km 较厚积云/层云团、中层 4.5–6.5 km 高积云片状团、高层 9–11 km 细长半透卷云带）用 `InstancedMesh` 或合并 billboard/软体积壳几何（实例数据存云团 ID、局部偏移、尺寸、随机旋转与亮度），每个实例 fragment 中用法向点积太阳方向近似边缘银边照明与底部暗部（材质不依赖外部噪声图片，纹理噪声用 `DataTexture` 或片元 hash 噪声）。透明材质 `transparent: true`、`depthWrite: false`，按高度层或相机距离分桶设置稳定 `renderOrder`，相机附近 25–60 m 内粒子透明度按距离平滑淡出（防穿云硬糊脸），加柔和径向 alpha 衰减减少与地形/机翼交线的硬边。入云白化：`getInCloudFactor()` 从相机世界位置与云团距离场计算 `0..1`，同时驱动雾浓度/白雾 overlay 或场景雾颜色与密度增强（视觉白化），应用层读取 `getInCloudFactor()` 把仪表舱背景 scrim 不透明度从 0.84 平滑提高到最多 0.93，确保 HUD 在白化云中仍清晰（NFR/FR-028）。
- **气流可视化（与物理一致）**：示踪体积以机体 CG 为中心的世界对齐盒（约 `±90 m` 长宽）或环绕机体的流线区；每个示踪元素存自身在**空气参考系**的位置，更新时在世界坐标中按空气相对机体的运动推进：`d(posRelativeToAircraft)/dt = -input.aircraftVelocityAirMps + localGustOffsetWorld`，其中 `-input.aircraftVelocityAirMps` 是主导自由来流（无风无湍流时精确反向平行于飞机相对气流速度），`localGustOffsetWorld` 由 `sampleWindField` 在当前粒子世界位置与 `timeSimS` 计算的阵风差分或局部湍流强度调制（无湍流时必须为 0，以通过 FR-029 严格方向测试）。出盒粒子回绕到上游端（回绕位置用 `mulberry32` 或确定性索引散列决定，重建/重置时由 `seed` 初始化）。渲染成有方向的短划线 `LineSegments`（每条线沿当前相对气流方向拉伸，长度随空速适度增长但夹紧在 `1.5–18 m` 避免长糊带）加少量头点。`getStats().meanRelativeFlowWorldMps` 返回本帧所有有效示踪条带的**平均相对机体速度向量**（用于测试断言与 `-velocityAirWorldMps` 一致；当 `turbulence=0` 时所有条带共享同一自由来流主向量，均值应精确接近 `-aircraftVelocityAirMps`，误差只来自少量边缘附加偏流代理——为保证测试容差 5% 通过，**自由来流主项严格等于 `-aircraftVelocityAirMps`，绕机体偏流代理只做极小角向扰动或仅作用于邻近机翼极窄区**，确保全局均值误差 <5%）。UI 文本固定带 `气流为相对风场示意`。
---

## 9. 控制 → 仿真 → 模型/环境/相机/HUD 状态流（端到端）

### 9.1 每帧严格时序（t8 `FlightExperience` 主编排）

```text
DOM 键盘 / Pointer / 触摸控件 ──► InputManager（聚焦保护、杆量回中、持久油门/开关）
                                      │  manual 模式时经 FlightRuntimePort.setManualInput(patch)
                                      ▼
UI 按钮/快捷键 ──► AppController.dispatch(AppAction) ──► appReducer（纯） → AppStore（通知 React）
                                      └──────────────► FlightRuntimePort / ScenePort（副作用）

requestAnimationFrame(tMs) ──► FlightLoop.tickOnce(tMs)（内部调用注入 clock）：
   1. 算 realDeltaS = clamp((tMs - lastMs)/1000, 0, maxFrameDeltaS=0.1)；页面 hidden 或 paused 不累加。
   2. 累加器 acc += realDeltaS * timeScale（当 autoLoop=true 且未暂停且 mode !== 'inspect'）。
   3. while (acc >= FIXED_DT_S && steps < maxSubsteps=8)：engine.step(FIXED_DT_S)；acc -= FIXED_DT_S；steps++。
      若 steps 达上限仍有 acc > 0.25 s，丢弃多余时间并累加到 droppedSimTimeS（防死亡螺旋，记诊断指标）。
      在循环中把本帧第一步之前的 curr 赋给 prev、最后 curr 赋给最新 engine.getState()（见 §9.2 精确定义）。
   4. alpha = clamp(acc / FIXED_DT_S, 0, 1)（paused 或 !autoLoop 时冻结插值使用当前快照）。
   5. renderFlight = interpolateFlightState(prev, curr, alpha)。
   6. 更新 renderOrigin（§4.2，按阈值千整米对齐）→ aircraft.root.position/quaternion 设插值渲染位置与姿态。
   7. visual = aircraftVisualFromFlight(renderFlight, ...)，若 mode==='inspect' 叠加 InspectionState 覆盖
      （gearOverride01 非 null 覆盖 gearPosition01；surfaceOverridesDeg 逐项覆盖 surfacesDeg；
       tvc 覆盖同理；canopyOpen01 用检视值）→ aircraft.applyVisualState(visual)。
   8. environment.update({ camera, cameraPositionWorldM, renderOriginWorldM, aircraftPositionWorldM: renderFlight.positionWorldM,
      aircraftVelocityAirMps: renderFlight.velocityAirWorldMps, aircraftMach: renderFlight.mach, alphaRad: renderFlight.alphaRad,
      betaRad: renderFlight.betaRad, atmosphere: renderFlight.atmosphere, wind: renderFlight.wind,
      timeSimS: renderFlight.timeSimS（连续插值时钟）, renderDeltaS: realDeltaS, quality, sunElevationDeg, flags: envFlags })。
   9. cameraRig.update(realDeltaS, renderFlight, ...)（在 aircraft 矩阵更新后，便于热点与防撞取准确值）→ camera.updateMatrixWorld()。
  10. renderer.render(scene, camera) → 采样 renderer.info 写入 RenderPerfStats 滑动窗口与自适应画质控制器。
  11. 推入遥测环形缓冲（固定每帧或每 2 帧采样，保证 60 s 窗口至少覆盖约 1800 点）；直接更新 canvas 示波纸带（无需 React）。
  12. 节流发布器（每 ≥50 ms 一次，即 ≤20 Hz）或离散状态改变时，把当前 FlightState 快照通知 React HUD 订阅者。
```

### 9.2 插值端点 `prev`/`curr` 精确维护规则

固定步累加器容易写错的地方是在子步循环里覆盖 `prev`，导致多子步后 `prev` 等于最后一步前状态、`alpha` 相位错乱。合同规定：
- `FlightLoop` 持有 `prev` 与 `curr` 两个快照（初值均为 `engine.getState()`，`alpha = 1` 或 `0`？当 `prev===curr` 时任意 alpha 插值结果都相同，统一设 `alpha = clamp(acc/FIXED_DT_S,0,1)` 即可）。
- 每次 `tickOnce` 开始时保存 `frameStart = this.curr`；设 `steps = 0`；在 while 循环每**执行一次 `engine.step` 之前**令 `this.prev = this.curr`，执行后令 `this.curr = this.engine.getState()`，`steps++`。这样若有 `steps ≥ 1`，`prev` 恰为最后一个子步之前的状态、`curr` 为最后一个子步之后的状态，且剩余 `acc`（`< FIXED_DT_S`）对应的插值因子 `alpha = acc / FIXED_DT_S` 处于「上一物理步 → 当前物理步」之间偏后的位置——标准 accumulator 公式需要严格检查：`acc` 在消费完全部整步后剩余的是**尚未执行的时间**。标准做法应渲染在 `curr` **之前** `alpha*dt` 的时刻，即用 `interpolate(prev, curr, alpha)` 且 `prev` 为倒数第二个子步后状态、`curr` 为最后一个子步后状态，时间戳分别是 `t_curr - dt` 与 `t_curr`：若刚消费了 k 步使 `acc ∈ [0, dt)`，当前仿真时间已到 `t_curr`，真实播放头在 `t_curr - dt + alpha*dt`？经典 Gaffer 方案：物理状态积分到 `curr`（时间 `t_n`），渲染时刻是 `t_n - dt + alpha*dt = t_{n-1} + alpha*dt`，恰好等于 `lerp(state_{n-1}, state_n, alpha)`！而 `t_{n-1}` 状态恰是最后一步执行前的 `prev`。所以上述循环定义（`prev` = 最后一步之前、`curr` = 最后一步之后、`alpha = acc/dt`）**正是**经典 Gaffer 插值，当 `steps === 0` 本帧未推进物理时 `acc` 只增不减、`prev` 与 `curr` 保持上帧的最后两步端点，`alpha` 自然增大——完全正确！只在 `steps===0` 且从未推进过（初始化/刚 reset）时令 `prev = curr = latest`（两端相同无跳动）。把这套不变量写进 `tests/ui/loop.test.ts`：构造匀速 100 m/s 假引擎（每次 step 位置加 100/120 m），在任意 dt 序列下验证 `onFrame` 输出的插值位置相对仿真时间单调平滑，没有每帧回跳。
- `notifyStateDiscontinuity()`（在 `reset`、`startManeuver`、`resetManeuver`、进入 inspect 以及从错误恢复后调用）：直接把 `this.prev = this.curr = this.engine.getState()`、清 `acc = 0`，杜绝从旧位置长距离插值飞到新起点。
- 单步 `SimEngine` 内部在积分中不做渲染插值（物理积分按固定 dt 精确步进）；`getState()` 返回当前物理时刻快照。

### 9.3 React 与高频数据隔离

- `AppStore` 只存离散 UI 状态（`AppState`），`appReducer` 不接收每帧 `FlightState`。
- 遥测数字通过 `useThrottledTelemetry(port, intervalMs = 50)` 订阅：内部 `setInterval`（或 rAF 时间戳节流）每 50 ms 从 `FlightRuntimePort.getSimState()` 取一次快照并触发 hook 的局部 state 更新（≤20 Hz）；`StripChartCanvas` 用 `ref` 在 `useEffect` 中启动自己的绘制循环（或由主循环回调调用 canvas draw 函数），把 60 s 环形缓冲直接画到 `<canvas>` 上，**不经过 React render**。离散机动阶段/状态变化由编排器订阅机动 run 的 `(status, phaseId)` 变化立即 `controller.dispatch({ type: 'MANEUVER_RUN_UPDATED', ... })`（不含每帧 metrics 大对象），卡片进度条可用 CSS/DOM ref 更新或 4 Hz 更新 `progress01`（规定 `MANEUVER_RUN_UPDATED` 最多每 250 ms 派发一次或阶段/状态变化时立即派发，reducer 中对非阶段变化的 progress 更新限制频率由编排器保证）。

---

## 10. 应用状态、端口、控制器与生命周期

### 10.1 `AppStore` 与 `AppController` 职责

- `appReducer(state, action)` 是**纯函数**：不调用端口、不读 `Date.now`/`Math.random`、不修改入参对象（用展开新对象）；无实际变化时返回原 `state` 引用以减少订阅者重渲染。数值边界在 reducer 内夹紧（`sunElevationDeg ∈ [-4,75]`、`timeScale` 限定 `0.25|0.5|1|2`、`InspectionState` 各 `0..1` 滑杆夹紧）。
- `AppStore`：`getState()`、`subscribe(listener)`（返回取消订阅函数）、`dispatch(action)`（内部调 `appReducer`，若引用变化则更新当前 state 并按注册顺序同步调用全部 listener；支持 listener 中安全取消订阅）。
- `AppController`（`src/app/controller.ts`）：包装 `AppStore` 与两个端口。`controller.dispatch(action)` 先计算下一个 state（或调 store.dispatch 后比对相关字段），再按 contracts §F 的**副作用映射表**调用 `flight` 与 `scene` 端口，必要时把端口引起的 `paused`/`mode` 等回写状态同步 dispatch（禁止递归无限循环：controller 内部用私有 `dispatchFromPort` 直接调 store 纯派发而不走副作用映射）。t7 用记录调用数组的 stub ports 做单测，断言每个 `AppAction` 触发期望的端口方法与参数。

### 10.2 体验模式切换统一语义（消除 UI/引擎状态漂移）

`AppController` 对 `SET_MODE` 的处理按以下固定表执行（reducer 只改纯状态字段，controller 调端口）：

| 目标 `mode` | `flight` 端口调用顺序 | `scene` 端口调用顺序 | 同步写入 `AppState` 的字段 |
|---|---|---|---|
| `attract` | `flight.setMode('attract')`；`flight.setPaused(false)`；清台架覆盖由下一次视觉同步处理 | `scene.applyInspectionVisual(null)`；`scene.setCameraMode('cinematic')`（若 `reducedMotion` 有效则设 `'chase'` 并 `scene.skipIntro()`） | `mode: 'attract', paused: false` |
| `maneuver` | `flight.setMode('maneuver')`；`flight.setPaused(false)`（若当前无选中机动运行，引擎保持 idle 辅助/当前状态悬停平飞引导或保持当前状态由 SAS 稳住；UI 突出 `开始试验` 主按钮） | `scene.applyInspectionVisual(null)`；`scene.setCameraMode('chase')` | `mode: 'maneuver', paused: false` |
| `manual` | `flight.setMode('manual')`（引擎内部若有运行机动自动 `aborted / manual-takeover`）；`flight.setPaused(false)` | `scene.applyInspectionVisual(null)`；`scene.setCameraMode('chase')` | `mode: 'manual', paused: false` |
| `inspect` | `flight.setMode('inspect')`（引擎内部强制 `paused=true`） | `scene.setCameraMode('orbit')`；`scene.applyInspectionVisual(null)`（初进无覆盖，跟随当前视觉态） | `mode: 'inspect', paused: true` |

- 键盘/摇杆主动飞行输入在 `manual` 以外的模式发生时：`inputManager` 若检测到有效 `pitch/roll/yaw` 非零输入（按钮或方向杆持续大于 0），先 `controller.dispatch({ type: 'SET_MODE', mode: 'manual' })` 再下发 `flight.setManualInput(...)`（顺畅的手动接管，不瞬移）。
- 页面隐藏 `document.visibilitychange`：当 `document.hidden === true` 且当前未暂停时，controller/orchestrator 自动暂停并记录 `autoPausedByVisibility = true`；返回可见时**保持暂停并显示非模态提示「页面切到后台已自动暂停，按 P 继续」**，不自动突然恢复飞行（更安全且避免后台大步跳跃）。

### 10.3 启动、暂停、恢复、上下文丢失与销毁生命周期

**启动顺序（`mountFlightExperience` / `FlightExperience.start()`）**：
1. 在传入 `container` 内同步创建 canvas 容器与 WebGL2 `WebGLRenderer`（参数：`{ canvas, antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false }`；`toneMapping = THREE.ACESFilmicToneMapping`，`toneMappingExposure` 约 1.0–1.15，`outputColorSpace = THREE.SRGBColorSpace`）。失败则进入 `webgl-unavailable` 分支（不 throw 到 window 顶层，把错误态渲染到 UI）。
2. 派发 `BOOT_PROGRESS` 进入 `building-airframe`，`await nextFrame()` 后创建 aircraft（默认 `quality` 来自初始偏好或 `high`——默认初始档位定为 **`medium` 还是 `high`？产品展示需要第一眼惊艳，硬件正常默认 `high`，配合 `adaptiveQuality: true` 自动保护慢机。规定默认 `quality: 'high'`, `adaptiveQuality: true`**），把 `aircraft.root` 加入 scene。
3. 派发进度进入 `building-world`，`await nextFrame()` 后 `createEnvironment({ scene, renderer, seed: config seed, quality, windConfig })`。
4. 进入 `compiling-shaders`：`await nextFrame()`，尝试 `renderer.compileAsync(scene, camera)`（若存在）并检查 `renderer.info.programs` 或捕获异常，失败时按 `shader-compile-failed` 自动降一档重建重试一次。
5. 进入 `warming-up`：创建 `SimEngine`（`createSimEngine({ seed, config: DEFAULT_AIRCRAFT_CONFIG, windConfig })`），以 `attract` 模式与 `DEFAULT_SCENARIO_INIT` 初始化；若 `mode === 'attract'` 推进 2 步预热让控制器输出平滑；创建 `FlightLoop` 并设置回调；执行 2 帧完整 update+render 暖机。
6. 安装事件监听：键盘 `keydown`/`keyup`（`window`）、`blur`（清空卡住的按键状态，防止 Alt-Tab 后油门/滚转卡死——关键健壮性细节！）、`visibilitychange`、`resize`（或 `ResizeObserver` 观察 container）、canvas `webglcontextlost`/`webglcontextrestored`。
7. 若 URL 有 `?test=1` 或 `import.meta.env.DEV`：调用 `installTestHooks` 挂 `window.__J36_TEST__`；记录 ready resolve；派发 `BOOT_READY`；`loop.start()`。

**上下文丢失**：`webglcontextlost` → `event.preventDefault()`，暂停 loop 自动步进（保留手动恢复能力）与 `flight.setPaused(true)`，`controller` 派发错误 `code: 'context-lost'`。`webglcontextrestored` 或用户点击重建 → 调用内部 `rebuildScene(nextQuality)`：先按 §10.4 顺序 dispose 旧 aircraft、environment、OrbitControls 与 scene 级资源（保留 canvas 与 `WebGLRenderer` 本身——若 context 可恢复，Three renderer 能重置状态；若重建抛错则连 renderer 一并 dispose 并新建 canvas+renderer 重挂载），再按启动第 2–5 步重建并 `reset` 或保留最后有限 FlightState 快照用 `reset(initFromSnapshot)` 恢复位置/速度/姿态（恢复连续性！把最后快照构造 `ScenarioInit` 恢复，用户几乎无感），清错误态并继续。

**完整 `dispose()` 顺序（必须严格按此顺序、全部幂等）**：
1. 设置内部 `disposed = true`，`loop.stop()`（取消 rAF 句柄，确保之后再无 `tickOnce` 执行）。
2. 移除所有 DOM/window/canvas 事件监听、`ResizeObserver.disconnect()`、`MediaQueryList`（reduced-motion 监听）移除、`setTimeout/setInterval` 清除。
3. `OrbitControls.dispose()`；dispose `aircraft.dispose()`（从 scene 移除并释放模型 GPU 资源）；dispose `environment.dispose()`（从 scene 移除并恢复 fog/background/environment，释放 PMREM）；遍历 scene 检查是否有其他由编排器创建的辅助对象（如调试 helper——生产默认不建）并清理。
4. 清空 scene 子节点中剩余自有对象；`renderer.dispose()`（如有 `renderer.forceContextLoss()` 仅在彻底销毁 canvas 时调用，避免影响共享上下文——本应用独占 canvas，可调用 `forceContextLoss()` 加速释放，但在 React StrictMode 双挂载下首次 cleanup 会丢一次 context，故**不在普通 dispose 调用 `forceContextLoss()`，只 `renderer.dispose()` 并移除 canvas DOM**，最稳妥）；从 DOM 移除 renderer 的 canvas。
5. 清空 `AppStore` 订阅者（AppStore 提供内部清理或由控制器释放闭包引用）、移除 `window.__J36_TEST__`（若指向本实例）。多次调用 `dispose()` 第二次起立即返回。

**React 挂载策略**：`src/main.tsx` **不使用 `<React.StrictMode>`**（避免开发期双挂载造成 PMREM 与几何反复构建），但所有类与工厂仍按幂等标准实现，`FlightExperience` 组件用 `useEffect(() => { const exp = mount(...); return () => exp.dispose(); }, [sessionEpoch])`，错误恢复/重建通过递增 `sessionEpoch` 干净重挂载整个体验子树。

---

## 11. 确定性测试钩子与测试策略

### 11.1 浏览器测试钩子（`window.__J36_TEST__`）

- 开启条件：URL query 含 `test=1`（如 `/?test=1`）**或** `import.meta.env.DEV` 为真。正常用户访问不带参数的生产页面时不挂全局钩子（或挂只读最小对象——合同规定不挂，减少全局污染；E2E 统一访问 `/?test=1`）。
- 类型为 `J36TestApi`（完整签名见 contracts Block A）：`ready()`、`getAppState()`、`getFlightState()`、`getManeuverRun()`、`dispatch(action)`、`setAutoLoop(enabled)`、`stepSimulation(steps)`、`getRenderStats()`、`getAirframeStats()`、`projectAnchor(id)`、`projectPart(id)`、`injectFrameDurations(durationsS)`（可选但为 NFR-002 必须——实现为把给定秒数序列直接送入自适应质量评估器，不渲染假帧）、`triggerErrorForTest()`（仅测试模式抛出/派发一次可恢复渲染异常以测错误恢复面板）、`resetStorage()`（清 `j36-flight-lab:*` localStorage）。
- `stepSimulation(steps)` 语义：先 `setAutoLoop(false)` 并暂停实时累加（保持 `engine` 自身的 paused 若原先 false——测试期望推 N 步时自动暂时解除引擎 paused 推完再恢复原 paused 状态！精确规定：`stepSimulation(steps)` 无论 UI 是否暂停，都同步执行 `steps` 次 `engine.step(FIXED_DT_S)`——若 `engine.getState().paused` 为 true 导致 engine.step 内部 no-op，则该方法先记录 `wasPaused`，临时 `setPaused(false)` 跑 N 步后恢复 `wasPaused`（若原先 paused 且跑完希望画面定格在推完位置，UI `AppState.paused` 仍显示原暂停态不变），执行后立即更新一次模型视觉与相机矩阵并 `renderer.render` 一帧，返回 `engine.getState()`。这样 E2E 用同步精确步数测试机动结果而不用 wall-clock sleep！

### 11.2 各层测试内容与文件命名约定

| 层级 / 任务 | 计划测试文件（目录须在 lane scope 内） | 必测要点 | 命令 |
|---|---|---|---|
| 脚手架与 shared（t3） | `tests/smoke/mount.test.tsx`、`tests/smoke/shared-math.test.ts`、`tests/smoke/module-boundaries.test.ts` | 最小 App 挂载无 console error；四元数/欧拉往返（非奇异角误差 <1e-9）、`qIntegrateBodyRate` 与四元数导数一致性、航向 0/90° 方向；`sampleTerrainHeightM` 干盐湖 40 m 精确与海域负值、边界；`sampleWindField` 无风/零湍流精确性；插值航向跨 359°→1° 不走长路；跨 lane 禁 import 扫描 | `npm run test:smoke` / `npx vitest run tests/smoke` |
| 物理（t4） | `tests/sim/atmosphere.test.ts`、`frames.test.ts`、`aero-propulsion.test.ts`、`sim-engine.test.ts`、`maneuvers.test.ts` | ISA 锚点与层结连续性；四元数归一与无欧拉奇异；力随 α/β/M/舵面变化方向、加力油门门限、TVC `r×F` 力矩方向与余弦推力损失；无风无动力能量不增；M3 高 G 限速与衰减；同种子确定性 `toEqual`、暂停冻结、reset 可重现；`Math.random` mock 抛错；M1–M6 全套 FR-019–FR-025 指标与推力减半对照、空气刹车零阻力对照、改出收敛 | `npx vitest run tests/sim`（或 `npm run test:sim`） |
| 机体（t5） | `tests/model/handles.test.ts`、`geometry.test.ts`、`articulation.test.ts`、`dispose.test.ts` | 17 `SurfaceId` 与顺序/对称；`AIRFRAME_PART_IDS` 24 部件与 `partAnchors` 齐全；`userData.airframePartId` 覆盖与无垂尾/鸭翼禁用部件；展长比与翼展包围盒；6 个 `userData.isTire` 轮胎与 3 组 `gearUnit` 各 2 轮并排间距；正后缘下偏角度对应尾点 `y` 下降、开裂面上下分离；起落架/座舱盖/TVC 变化；三档三角形与绘制预算；`DataTexture` 无 DOM 构造；`dispose` spy 释放无遗漏且二次 dispose 不抛错、无 `Math.random` | `npx vitest run tests/model`（或 `npm run test:model`） |
| 环境（t6） | `tests/env/sky-clouds.test.ts`、`terrain-wind.test.ts`、`airflow-quality.test.ts`、`dispose.test.ts` | `computeSkySample` 随海拔/太阳高度变化；云团纯函数入云因子 >0.5 / 晴空 <0.1；`sampleGroundHeightM` 与共享地形函数误差 <1e-6；无风 `turbulence=0` 时 `meanRelativeFlowWorldMps` 与 `-velocityAirWorldMps` 方向 <5° 且速率 <10%；三档实例/绘制/粒子数递减；种子确定性；mock renderer 下 `createEnvironment`/`update`/`dispose` 幂等通过 | `npx vitest run tests/env`（或 `npm run test:env`） |
| UI / 状态 / 循环（t7） | `tests/ui/store.test.tsx`、`controller.test.ts`、`loop.test.ts`、`shell.test.tsx`、`a11y-shell.test.tsx`、`interpolate.test.ts` | `appReducer` 所有 action 分支与夹紧；`AppController` 对每种 action 调用正确端口方法（用 spy 端口）且无重复递归；`FlightLoop` 注入时钟在 30/60/144 Hz 下轨迹一致、8 子步封顶与 discontinuity 对齐；jsdom（文件头 `// @vitest-environment jsdom`）渲染 AppShell stub 态：`--` 与 `SHELL PREVIEW` 明示而非假数字、按钮语义标签、`aria-pressed`、焦点、抽屉开关回调、`M4` 徽标文本、无 Inter/Roboto/Arial 样式字符串 | `npm run build`、`npx vitest run tests/ui` |
| 集成 E2E（t8） | `e2e/journeys.spec.ts`、`e2e/maneuvers.spec.ts`、`e2e/inspection.spec.ts`、`e2e/offline-error.spec.ts`、`e2e/mobile.spec.ts` | Playwright 全旅程：加载 ready、跳过 attract、M6/M4/M1 开始/暂停/复位/中止改出、手动按键反馈、检视热点与滑杆与证据透视、环境与画质切换、来源链接与禁止声称检查、离线零外部请求、WebGL 不可用与上下文/错误恢复、键盘-only、reduced-motion；`mobile.spec.ts` 在 390×844 移动项目运行，桌面项目忽略它 | `npm run build`、`npx vitest run`、`npx playwright test` |
| 独立 QA（t9） | `tests/qa/**`、`scripts/qa/**` | 独立复跑、物理/源码静态检查无直接 pose override 或硬编码遥测、多视口与 ≥6 张新截图人工核查、报告逐 Must 判定 | `npm run build`、`npx vitest run`、`npx playwright test` |

### 11.3 Vitest 与 Playwright 配置要点（t3 / t8）

- `vitest.config.ts`（t3）：使用 `defineConfig`（来自 `vitest/config`），`test: { environment: 'node', include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'], passWithNoTests: true, testTimeout: 20000, hookTimeout: 20000, clearMocks: true }`。UI 测试文件第一行写 `// @vitest-environment jsdom` 覆盖默认 Node 环境。UI 测试如需 jest-dom 匹配器，在 `tests/ui/setup.ts` 写 `import '@testing-library/jest-dom/vitest'` 并在测试文件顶部 `import './setup'`（不改根 vitest 配置的 `setupFiles`，避免影响其他 lane）。根 `tsconfig.json` 的 `include` 只含 `['src', 'vite.config.ts']`（不含 `tests/**` 与 `e2e/**`），`npm run build` 只类型检查生产源码；Vitest 与 Playwright 各自用内部转译运行测试文件。
- `playwright.config.ts`（t8，放根目录，属于 t8 `inScope`）：`testDir: './e2e'`、`fullyParallel: false`（WebGL 大场景串行更稳，workers: 1 或 CI 1；本地 workers 可设 1 保证性能测量稳定，契约规定 `workers: 1` 避免多浏览器并发抢 GPU 导致性能测试抖动）、`timeout: 90_000`、`expect: { timeout: 15_000 }`、`reporter: ['list']`。项目：
  - `{ name: 'desktop-chromium', testIgnore: /mobile\.spec\.ts$/, use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, launchOptions: { args: ['--enable-webgl', '--ignore-gpu-blocklist'] } } }`
  - `{ name: 'mobile-chromium', testMatch: /mobile\.spec\.ts$/, use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, launchOptions: { args: ['--enable-webgl', '--ignore-gpu-blocklist'] } } }`
  - `webServer: { command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort', url: 'http://127.0.0.1:4173', reuseExistingServer: true, timeout: 120_000 }`（执行 `npx playwright test` 前先 `npm run build`；脚本 `"test:e2e": "playwright test"` 或更稳妥 `"test:e2e": "npm run build && playwright test"`——规定 `"test:e2e"` 为 `"npm run build && playwright test"`，而 t8/t9 显式 verify 命令 `npm run build` 和 `npx playwright test` 也都有效）。

---

## 12. npm 命令面与依赖合同

### 12.1 `package.json` scripts（t3 创建后键名永久固定）

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "preview": "vite preview",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:smoke": "vitest run tests/smoke",
    "test:sim": "vitest run tests/sim",
    "test:model": "vitest run tests/model",
    "test:env": "vitest run tests/env",
    "test:ui": "vitest run tests/ui",
    "test:e2e": "npm run build && playwright test",
    "test:all": "npm run build && vitest run && playwright test"
  }
}
```

- `vite.config.ts` 固定：`server: { host: '127.0.0.1', port: 5173, strictPort: false }`、`preview: { host: '127.0.0.1', port: 4173, strictPort: true }`。所以 `npm run dev` 默认地址 `http://127.0.0.1:5173/`（若被占用顺延），`npm run preview` 固定 `http://127.0.0.1:4173/`。`base` 保持默认 `'/'`（本地 preview 根路径提供）。
- `package.json` 另设：`"private": true`、`"version": "1.0.0"`、`"type": "module"`、`"name": "j36-range-02-flight-lab"`、`"engines": { "node": ">=22.12.0", "npm": ">=10.0.0" }`。

### 12.2 依赖精确版本（均已在 npm 发布，兼容 Node 22 与彼此）

| 类型 | 包与精确版本 | 用途 / 说明 |
|---|---|---|
| dependencies | `three@0.170.0` | WebGL2 渲染、几何、材质、OrbitControls（`three/examples/jsm/...`） |
| dependencies | `react@18.3.1`、`react-dom@18.3.1` | UI 壳层与组件（配合测试库 `@testing-library/react@16.1.0` 同时支持 React 18/19） |
| devDependencies | `@types/three@0.170.0` | 与 three 严格同版本类型 |
| devDependencies | `@types/react@18.3.12`、`@types/react-dom@18.3.1`、`@types/node@22.10.2` | 类型定义 |
| devDependencies | `typescript@5.6.3`、`vite@5.4.11`、`@vitejs/plugin-react@4.3.4` | 编译与打包（Vite 5 在 Node 22 稳定，`tsc --noEmit` 全量类型检查） |
| devDependencies | `vitest@2.1.8`、`jsdom@25.0.1` | 单元测试与 UI DOM 环境 |
| devDependencies | `@testing-library/react@16.1.0`、`@testing-library/user-event@14.5.2`、`@testing-library/jest-dom@6.6.3` | UI 语义与键盘交互测试 |
| devDependencies | `@playwright/test@1.49.1` | E2E 测试（Chromium） |
| dependencies（t3 或 t7 安装后写入精确版本） | `@fontsource/chakra-petch`（5.x）、`@fontsource/sometype-mono`（5.x）、`@fontsource/noto-sans-sc`（5.x） | 本地自托管字体；安装命令：`npm install --save-exact @fontsource/chakra-petch@^5.1.0 @fontsource/sometype-mono@^5.1.0 @fontsource/noto-sans-sc@^5.1.0`（npm 的 `--save-exact` 会把实际解析到的精确 5.x 版本号写回 package.json 并更新 lockfile，之后离线构建与运行完全本地） |

- 字体导入写在 `src/styles/fonts.css` 或 `src/main.tsx`（t7 负责）：用每个包标准存在的权重文件 `@fontsource/chakra-petch/500.css`、`600.css`、`700.css`；`@fontsource/sometype-mono/400.css`、`500.css`、`600.css`；`@fontsource/noto-sans-sc/400.css`、`500.css`、`700.css`（不用可能不存在的 `latin-*.css` 子路径，Fontsource 自带 unicode-range，浏览器按需下载子集）。
- `.npmrc` 内容两行：`save-exact=true` 和 `fund=false`。Playwright 浏览器安装：t3 执行 `npx playwright install chromium`；若沙箱网络阻止下载浏览器，t3 在任务汇报中如实写明，并提供已装系统 Chrome/Edge 回退方案（`playwright.config.ts` 可读取环境变量 `J36_BROWSER_CHANNEL` 如 `'msedge'`/`'chrome'` 设置 `channel`，本机 Windows 通常装有 Edge——t8 配置 `channel: process.env.J36_BROWSER_CHANNEL || undefined`，QA 用 `J36_BROWSER_CHANNEL=msedge npx playwright test` 即可在无下载浏览器时运行真实 E2E！这是关键可执行后备路径，写入 README 候选说明）。

### 12.3 tsconfig 严格度（单一配置文件，零项目引用陷阱）

只使用一个根 `tsconfig.json`（`tsconfig*.json` 仅创建这一个；不创建 `tsconfig.app.json` / `tsconfig.node.json`，彻底避开 `composite` 与 `noEmit` 互斥、项目引用必须 composite 等 TS 5.6 配置坑）：

- 顶层字段：`"compilerOptions": { ... }`、`"include": ["src", "vite.config.ts"]`（**不含 `tests/**` 与 `e2e/**`**，测试由 Vitest / Playwright 各自转译执行，测试文件不会因缺测试类型库而卡死 `npm run build`）。
- `compilerOptions` 精确包含：`"target": "ES2022"`、`"useDefineForClassFields": true`、`"lib": ["ES2022", "DOM", "DOM.Iterable"]`、`"module": "ESNext"`、`"skipLibCheck": true`、`"moduleResolution": "Bundler"`、`"resolveJsonModule": true`、`"isolatedModules": true`、`"noEmit": true`、`"jsx": "react-jsx"`、`"types": ["vite/client", "node"]`（注意：`src/vite-env.d.ts` 已含 `/// <reference types="vite/client" />` 时 `types` 写 `["node"]` 即可，避免与 `src` 类型冲突——规定 **`"types": ["node"]`** 并在 `src/vite-env.d.ts` 保留 Vite client 三斜线引用）、`"strict": true`、`"noImplicitReturns": true`、`"noFallthroughCasesInSwitch": true`。
- 不设置 `allowImportingTsExtensions`（业务代码统一无 `.ts` 后缀 import），不使用 TS 5.8 才引入的选项。
- `package.json` scripts 固定为：`"build": "tsc --noEmit && vite build"`、`"typecheck": "tsc --noEmit"`（§12.1 JSON 与此完全一致）。
---

## 13. 跨 Lane 交接协议与常见陷阱清单

### 13.1 阶段交接门槛

1. **t3 交付前自检**：`npm install` 成功生成锁文件；`npm run build`、`npm run typecheck`、`npm run test:smoke` 全绿；`src/shared/contracts.ts` 与 contracts Block A 内容一致；`math.ts`、`interpolate.ts`、`prng.ts`、`terrain.ts`、`wind.ts` 五个纯函数模块及单测全部实现完毕（四个 lane 开工后不能再等 t3 补数学工具）；空 lane 目录与桶文件最小占位？注意 t3 不要写 lane 业务代码——**t3 不建 `src/sim/index.ts` 等业务文件**（避免与 t4 并发写冲突或留下假实现）；`vitest` 的 `passWithNoTests: true` 保证此时 `npx vitest run tests/sim` 等目录尚未有测试时也不报错。
2. **t4/t5/t6/t7 并行期**：只 import `../shared/...` 和自己的内部文件；t7 绝不 import `src/sim` 或 `src/model` 或 `src/environment`（即便桶文件已存在也等 t8 再接）；t4/t5/t6 测试绝不 import `src/ui` 或 `src/app`。发现契约缺字段或不合理时，`agent_teams_send_message` 给队长说明，由架构师统一修订五份文档并通知受影响 lane，禁止先斩后奏私改契约。
3. **t8 整合期**：只通过 `src/sim`、`src/model`、`src/environment` 的 `index.ts` 导入对方公开函数与类型；遇到 lane 交付缺口在 `docs/integration-notes.md` 如实记录并立即报告队长，**严禁在 `src/app` 或 `src/ui` 里重新实现一套假物理或假机体动作来糊弄验收**。
4. **lane 文档同步**：t4 写 `docs/flight-model.md`（方程、符号、积分器、参数 provenance/不确定度、包线限制）；t5 写 `docs/model-notes.md`（参考比例、逐特征证据 vs 推断表、实测三角形/材质/绘制数、LOD 与已知视觉差距）；t6 写 `docs/environment-notes.md`（物理近似、引用、种子来源、各档成本实测、限制）；t7 写 `docs/visual-system.md`（视觉概念、字体/令牌、组件映射、响应式、无障碍、预留接口）；t8 写 `docs/integration-notes.md`（接线、控制键位、实测命令与结果、剩余限制）。

### 13.2 最容易踩坑的 12 个点（已在合同中前置封堵）

1. 把滚转/俯仰轴弄反：本合同体轴 `+X` 右、`+Y` 上、`-Z` 前，所以**俯仰绕 X、偏航绕 Y、滚转绕 Z**，且右滚对应 `ωz<0`。严格用 §3.3 表与 §5.6 公式。
2. 四元数左右乘反：体轴角速度推进用 `q ⊗ dq`（右乘）；`qFromHeadingPitchRoll` 用 `-heading` 绕 `+Y`、`-roll` 绕 `+Z`；共享 `math.ts` 已写好公式，全项目调用同一实现。
3. 欧拉角跨 ±180° 线性插值导致机头瞬间转 360°：渲染欧拉角一律从插值后的四元数重算。
4. 进气道/发动机位置坐标两侧符号画反：`l` = 左舷 = **负 X**（`-X`），`r` = 右舷 = **正 X**（`+X`）。测试用 `xCenter` 沿 `-X→+X` 顺序断言排序。
5. 把 `sbr` 下叶片传成负角度：`sbr-*` 四值全部是 `[0,55]` 的非负张开量，模型内部把下叶片往 `-Y` 转；`elv/ctr` 才是 `-25..+25` 后缘下正。
6. `wind` 南北符号：北是世界 `-Z`，所以北风分量 `prevailingNorthMps > 0` 对应风速世界 `z = -prevailingNorthMps`。相对气流是 `vGround - wind`，环境里空气相对飞机流过的主方向是 `-aircraftVelocityAirMps`。
7. `timeSimS` 在 `reset`/`startManeuver` 归零：环境若用累加粒子积分，归零会回跳。用绝对时间公式或在检测到时间倒退时确定性重置粒子相位。
8. `startManeuver`/`reset` 被误当作「运行中瞬移违规」：合同明确区分**初始化边界装载**（允许）与 **step 中逐帧覆写**（严禁），并让位移积分连续性测试在 `startManeuver` 之后检查。
9. Node 单测里用 Canvas 2D 画贴图崩溃：模型/环境贴图一律用 `DataTexture` 或 shader；`PMREM` 包在 `try/catch` 中兼容 mock renderer。
10. React 每帧 `setState` 导致 120 Hz 下 UI 卡成幻灯片：物理与 canvas 纸带走 ref/命令式，React 快照 ≤20 Hz。
11. 弹层遮挡画布但键盘还在操控飞机：模态打开时设置背景 `inert` 并暂停舞台键盘飞行输入（`inputManager` 检查 `activeSheet !== 'none'` 时不发送飞行键），输入框聚焦时忽略字符键。
12. 引入多 tsconfig 项目引用（`composite` 与 `noEmit` 互斥）或使用 TS 5.8 才有的编译选项导致构建报错：严格按 §12.3 使用单一根 `tsconfig.json`，`build` 固定 `tsc --noEmit && vite build`。
