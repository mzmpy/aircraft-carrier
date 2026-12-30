# J-36 P2 程序化三维机体 · 建模与材质说明（t5 交付）

| 项 | 内容 |
|---|---|
| 模块入口 | `src/model/index.ts` → `createAircraft(options?: CreateAircraftOptions): AircraftHandles` |
| 唯一构型 | **P2**（CAP-01 固定构型）：3 组 2D TVC 喷口 + 背部 DSI + 两侧腹部 DSI（下唇前掠）+ 并排双轮主起 + 宽并列双座 + 每翼 5 片尾缘站位（内侧 4 升降副翼 + 最外 1 开裂式站位上下双叶）+ 5 段中央尾缘面 |
| 坐标系 | 机体局部原点 = 参考重心 CG；`+X` 右舷（starboard）、`-X` 左舷（port）、`+Y` 机背、`−Z` 机头、`+Z` 机尾；`root.scale = (1,1,1)`，全部直接建在米制坐标中 |
| 运行依赖 | 仅 `three`（含非 DOM 工具 `BufferGeometryUtils.mergeGeometries`）与 `src/shared/**`；同步工厂，零网络请求、零 `document.createElement` / `OffscreenCanvas` / `CanvasTexture` |
| 纹理 | 100% 程序化原创 `THREE.DataTexture`（由 `mulberry32` / 整数哈希 / 平滑噪声 / 自写多边形与线段扫描光栅器生成，Node 无 DOM 可直接构造） |
| 非官方声明 | “J-36” 为非官方称谓；本模型为基于公开报道与影像描述的非官方程序化外形重建，与任何政府或厂商无关。所有尺寸比例、气动/推力/TVC 包线、内部结构均为 blockout 或 SIM 假设，未经官方证实 |

---

## 1. 参考尺寸、比例与不确定度

### 1.1 尺寸三说与选定 blockout（来自底稿 §4.1–4.2 与 `P2_GEOMETRY`）

| 说法 | 来源 | 翼展 / 长度 | 归一化 `length/span` | 本模型采用情况 |
|---|---|---|---|---|
| 商业卫星估计（Planet Labs 2025-08-27 图，2025-11-04 TWZ 报道；**未指明拍到的是哪架原型**） | S9（B 级卫星约数） | span ≈ 65 ft = **19.812 m**；length ≈ 62 ft = **18.898 m** | `62/65 ≈ 0.954` | **默认采用**：`geometry.wingspanM = 19.812`、`geometry.lengthM = 18.898` |
| TWZ 早期“至少与 J-20 相当” | S1（低置信文字估计） | length ≥ 70 ft = **≥21.34 m** | ≥1.077 | 不采用，仅在 UI 冲突图与文档并列 |
| A&SF“比 70 ft J-20S 大约 30%”（语义模糊） | S13（低置信） | length ≈ 91 ft ≈ **27.74 m**（若指长度） | ≈1.40 | 不采用，仅在 UI 冲突图与文档并列 |

- 三说长度最大差约 **47%**（18.90 m 与 27.74 m）；底稿建议的 **±5–8% 编辑不确定带（±1.0–1.6 m on span）是编辑判断，不是来源给出的误差条**。
- 坐标映射遵循合同 `zBody = zNormFromNose * wingspanM − lengthM * cgFromNoseFraction`，`cgFromNoseFraction = 0.46`（SIM blockout 假设），故：
  - `zNose = −0.46 × 18.898 = −8.69308 m`（空速管尖精确位于该平面，构成结构包围盒 `min.z`）；
  - 尾缘最大 `zMax = zOfNorm(0.954) = +10.20757 m`（中央段 `ctr-3` 尾缘精确到达）；
  - 机体结构包围盒（不含尾焰特效锥体）宽 `19.81200 m`、长 `18.90065 m`，`length/span = 0.95413`，`span/length = 1.04822`（严格满足 FR-003 的 `1.044–1.054`），长度与 `18.898 m` 相差 0.00265 m（0.014%）。
- 默认重心离地高 `cgHeightAboveGroundM = 2.6 m`（SIM）：`gearPosition01 = 1` 时 6 个轮胎最低点位于 `y ≈ −2.600 m`（实测包围盒 `min.y = −2.6019 m`，样条轮胎圆角带来 <2 mm 偏差），满足地面接触约束。

### 1.2 关键平面形与站位（★ 非测量值，均为 blockout 建模选择）

| 项目 | 归一化 / 米制值 | 说明与证据等级 |
|---|---|---|
| 最大半翼展 | `u = 1` → `x = ±9.906 m`（展向 `±X`） | 翼展锚点 B（约数）；平面形比例 blockout |
| 翼尖前缘 / 后缘 `zNorm` | 0.70 / 0.86（弦长 ≈0.16 span ≈ 3.17 m） | 底稿 §4.2 blockout（A 级只证改型三角/菱形与无尾，不给角度） |
| 前缘后掠形态 | 机头边条（LERX）内段较陡、主翼外段平滑后掠，平均后掠约 **53–54°**，`zLeNorm(1)=0.70` | 平面形放样站位表（blockout，非实测后掠角） |
| 尾缘前掠 | 根部 `zNorm = 0.954` → 翼尖 `0.86`（约 10.6° 前掠趋势） | 底稿 §4.2 blockout |
| 机头最大宽度 | 机头/前机身融合区全宽峰值约 `0.15–0.18 span`（≈3.0–3.5 m） | 底稿“very broad nose”（A/C），具体宽度推断（C） |
| 上反角 | **0°**（中性） | 无证据，取中性 blockout |
| 翼身融合截面 | 展向截面环放样 + 前缘 LERX 脊线硬折边（`hardColumns` 顶点分裂法线）；固定后缘位于铰链线前 `0.0011 span`（≈2.18 cm 铰链暗缝） | 避免“圆柱插三角板”；截面厚度沿展向由融合体约 12% 过渡到翼根约 8–10%、翼尖约 5%（底稿 SIM blockout） |
| 座舱盖 | `zNorm 0.10–0.26`，半宽峰值 1.13 m（全宽约 2.26 m ≈ 0.114 span），高出局部蒙皮约 0.9 m | 宽泡泡融合座舱 A（S3/S6）；精确轮廓/尺寸 SIM |
| 背部 DSI | `x = 0`，唇口区 `zNorm ≈ 0.288`，鼓包前伸至 `zNorm ≈ 0.272`；唇宽外约 2.08 m；前倾上唇（上唇前移 ≈0.28 m） | 背 DSI 鼓包与前倾上唇 A（S3/S6）；鼓包曲线 SIM |
| 左右腹 DSI（P2） | 中心 `x = ±0.13 × span = ±2.575 m`，唇口 `zNorm ≈ 0.226`（`P2_GEOMETRY.ventralIntakeZNormMin = 0.22`），外宽约 1.70 m；**下唇前掠**（下唇最前点较上唇前移 ≈0.68 m）；内侧上肩 DSI 压缩鼓包 | P2 腹进气改 DSI、下唇前掠 **A（S8）**；鼓包位置与唇角曲线 SIM（隔板/caret 形状不用于 P2） |
| 三发喷口横向中心 | `x = [−0.13, 0, +0.13] × span`（左 −2.575、中 0、右 +2.575 m），`nozzles` 顺序固定 `[左(−X), 中(0), 右(+X)]` | 三喷口横向排布 **A（S8/S10）**；横向间隔精确值取 `P2_GEOMETRY` |
| 喷口纵向 / 高度 | 固定推进短舱整流罩 `zNorm 0.855–0.895`；可动 2D 调节片喷口组 `zNorm 0.888–0.943`（锯齿幅 ±0.042 m，最大 `z ≈ 10.01 m < tailZ`）；`nozzles[i]` 枢轴 `y = +0.15 m`（`nozzleCenterYBodyM`） | 喷口棱角与重锯齿外观 A（S8/S10）；具体收敛-扩张截面、锯齿尺寸、铰链 SIM |
| 主起站位 | `x = ±0.15 × span = ±2.972 m`、`zNorm = 0.55`；并排双轮中心 `x` 间距 `0.34 m`（>0.2），纵向差 `0`（<0.15），主轮胎半径 0.44 m | P2 并排双轮小车与较小锯齿舱门 A（S8）；轮距/轮胎尺寸/收放轨迹 SIM |
| 前起站位 | `x = 0`、`zNorm = 0.12`；并排双轮 `|Δx| = 0.36 m`（>0.2），轮胎半径 0.34 m | 前起双轮 A（S1/S4）；位置与机构 SIM |

---

## 2. 逐特征证据 vs 推断（Evidence vs Inference）

所有网格 `userData` 均写入纯数据字段 `airframePartId`（24 个合法 `AirframePartId` 之一）与 `evidenceGrade`（严格等于 `PART_PROVENANCE[airframePartId].grade`），并通过祖先链唯一解析回 `parts` / `PART_PROVENANCE`。未在 `userData` 中存放材质对象或函数，保证 `structuredClone` / `JSON.stringify` 安全。

| `AirframePartId` / 特征 | 部件 grade | 可证证据（A/C 与来源） | 本模型的程序化近似与推断（非证据部分） |
|---|---|---|---|
| `nose-radome` 宽机头雷达罩 | **C** | 宽大机头、浅色雷达罩报道（S1/S2/S11）；具体包线尺寸未测 | 前机头上方 7 mm 台阶共形介电面板（独立 `radome` 材质，`conformal-study` 下更浅）+ 周边接缝；阵列尺寸与材料未知 |
| `canopy` 宽泡泡盖与并列双座 | **A**（乘员数非官方） | 宽大与机背模线融合的泡泡盖（S3/S6）；地面照两个绿色 HUD 反光支持并列双座（S7） | 无重风挡弓框的低轮廓细框轨（r 0.016–0.018 m，底稿 3.3“early photos no frame bows clearly visible”）+ 与后环等宽的后隔板端盖/横梁（t12 闭合修复）；2 个并列座椅/头枕、2 块后倾绿色 HUD 玻璃片；**后铰链 28° 上掀开启为通用建模假设（SIM）**，飞行中 `canopyOpen01 = 0` |
| `dorsal-dsi` 背部 DSI | **A**（曲线 SIM） | 背中 1 个 DSI，明显鼓包与前倾上唇（S3/S6） | 超椭圆截面放样外壳 + 唇环 + 2.75 m 深内弯暗色流道 + 后端封闭堵板（不可看穿机身）；具体曲线/内道长度 SIM |
| `ventral-dsi-left/right` 腹 DSI（P2） | **A**（曲线 SIM） | P2 腹进气改 DSI、下唇前掠（S8） | 左右对称下唇前掠唇口 + 内侧上肩 DSI 鼓包 + 2.65 m 深弯曲内道与堵板；**绝不混入 P1 caret 梯形分流斜板** |
| `tvc-nozzle-left/center/right` 3×2D TVC | **A**（机构/矢量范围 SIM） | P2 三个棱角分明 2D TVC 喷口、重锯齿、发动机舱后移至尾缘（S8/S10） | 固定推进短舱罩 + 上/下可动调节片组 + 侧壁 + 收敛内道与涡轮端面 + 锯齿唇；**俯仰 ±15° / 偏航 ±10° 为 SIM 占位**（偏航全矢量能力未证实）；尾焰为程序化 additive ShaderMaterial（干推短半透、加力长含 4 节马赫环近似，按 `ambientPressurePa` 轻微膨胀，`throttle=0 && AB=0` 时隐藏） |
| `split-ruddervon-left/right` 外侧开裂减速舵面 | **A**（开度 SIM） | 最外侧开裂式舵面、同时张开作减速板（S1/S4；M6 影像支持最强行为证据） | 每侧 1 个开裂站位分为 `sbr-*-up`（上叶）与 `sbr-*-lo`（下叶）独立铰链枢轴；闭合时留 9 mm 中缝贴合为连续尾缘；张开 0–55°（SIM）上下反向分离；差动偏航控制律为 sim lane SIM 假设 |
| `elevon-left/right` 翼上内侧 4 片升降副翼 | **A**（面积/角度 SIM） | 每翼 5 个尾缘站位中内侧 4 片连续操纵面（S1/S13；15/18 计数口径差异见底稿 §5） | 每侧 4 片独立铰链枢轴（`elv-l/r-1` 靠中、`4` 靠外），±25° SIM 限幅，尾缘真实三维楔形厚度与接缝 |
| 中央尾段 `ctr-1..5`（17 物理面组成部分） | 挂在左右翼面语义组下（布局 A） | 喷口下方/中央另有分段尾缘面（S1/S2；15 逻辑段 = 10 翼侧段 + 5 中央段） | 5 段独立中央尾缘面，`ctr-3` 对称跨中轴；映射到 `elevon-left/right` 语义组以共享部件 provenance |
| `main-gear-left/right` 主起并排双轮小车 | **A**（机构 SIM） | P2 并排双轮小车构型、较小锯齿边舱门（S8） | 液压支柱/亮银色内筒/扭力臂/阻力撑杆/小车横梁/轮毂合一金属网格 + 每侧 2 个并排橡胶轮胎（`LatheGeometry` 圆肩截面）+ 带 U 形支柱让位缺口的锯齿舱门；收起角 92°（内折入舱）SIM |
| `nose-gear` 前起双轮 | **A**（机构 SIM） | 前三点、前起双轮（S1/S4） | 双轮并排 + 金属支柱与舱门；收起向内后折 `-96°` 进入厚机腹包线（轨迹 SIM）；舱门开度遵循架构公式 `door01 = gp>=0.999 ? 0 : min(1, gp/0.22)` |
| `eo-aperture-left/right` 机侧 EO 窗 | **A**（镀层示意） | 机头两侧大型孔径之一为 EO，正面照见金色反光（S1/S6） | 沿局部蒙皮法线贴合的倒角八边形金铜金属窗 `#B88A44`（metalness 0.88）+ 深色窗框；**不添加未见的正前方 EOTS/IRST 球** |
| `rf-aperture-left/right` RF/SLAR 孔径 | **C** | 孔径存在 A，解释为射频/侧视阵列属分析推断（S1/S2） | 位于 EO 后外方的哑光深灰 `#252A2C` 低粗糙反射孔径板（roughness 0.88）；频段/能力未知 |
| `air-data-probe` P2 小型空速管 | **A**（长度 SIM） | P2 空速管较 P1 更小巧（S8，并注有压缩伪影可能） | 细合金短探针（前端尖精确落在 `noseZ` 以保证总长比），不画 P1 的大十字空速传感器叶片 |
| `center-bay` 机腹中央弹舱门 | **A**（外形闭合；内部未知） | 机腹深大中央舱段轮廓（S1/S2） | **仅闭合锯齿门缝线与低对比门板块**，无弹舱开口动画、无内部挂架或任何武器模型 |
| `side-bay-left/right` 侧弹舱门轮廓 | **C**（有涂抹/克隆疑点） | 2025-06 地面照“强证据”，但同图被指出局部涂抹/克隆疑点（S7/S2） | 仅以低对比闭合窄长板块示意（每侧宽约 0.41 m）；跨原型是否存在侧舱未确认，保留来源保留意见 |
| `conformal-panel-dorsal` 浅色共形区示意 | **C** | 背进气周围/背部浅色面板与前缘浅色区描述（S4/S11）；共形天线用途属推断 | 背脊 3 块低对比浅色共形面板（比主体亮约 10–16%）+ `conformal` 材质；不声称 RCS、材料型号或雷达参数 |
| 蒙皮分缝与锯齿边缘（附加细节） | SIM / 近似 | 锯齿舱门、硬边少开口 A（S1/S2）；公开无分缝图 | 主蒙皮合并几何中的 12 条低对比检查口细环带（1.3 cm 宽、+4 mm 贴面）+ `DataTexture` 极低对比 UV 网格细线（无假铆钉）；无铆钉级虚构细节 |
| 航行灯 / 编队灯（3 网格） | SIM 示意（位置推断） | 夜间/编队灯具体布置未见明确公开图 | 左翼尖暗红航行灯、右翼尖暗绿航行灯、前机身 2 条弱白色编队灯条；`lightsOn` 同步切换 `emissiveIntensity` |
| 标记与涂装 | **C / 示意** | 前机身编号前两字“36…”（S1/S11）；P1 碎片迷彩明确但 P2 首批涂装看不清（底稿 3.1/3.10） | `p2-baseline` 为中性深灰 RAM 色调（主体 `#474E51`，roughness 有效约 0.58–0.72），浅色前缘区 +12–18% 线性亮度；低可视“36”编号 stencil（不补全未知后三位）；机头两侧进气警示人字纹（低对比）；**上翼面低可视暗红双横条星徽位置为示意性推断（低饱和、非鲜艳庆典涂装）**。`conformal-study` 仅改材质色值（浅化雷达罩与共形区），不改几何 |

### 明确不建模（无证据或属 P1 禁止混入项）

- **无鸭翼、无垂尾、无方向舵、无腹鳍、无翼尖小翼、无外挂武器、无副油箱、无挂架**（名称与用户数据均有单元测试静态守卫）。
- **不混入 P1**：无 YF-23 式深内凹尾槽（exhaust trench）、无上挑尾槽花瓣槽盖、无 caret 下进气分流斜板、无串列双轮主起。
- 不声称雷达型号、RCS 数值、发动机型号（WS-10C 仅为传闻）、推力/超巡/升限实测值；所有气动与 TVC 参数均为 SIM。

---

## 3. 公开句柄、枢轴与集成说明（供 t8 / app / sim 对接）

### 3.1 工厂签名与配置

```ts
import { createAircraft } from './model'; // src/model/index.ts
const aircraft = createAircraft({ quality: 'high', seed: DEFAULT_SEED });
// options.config 深合并覆盖 DEFAULT_AIRCRAFT_CONFIG（plain object 深合并）；
// options.config.variant !== 'P2' 时抛出 Error('Only P2 variant is supported')。
scene.add(aircraft.root);
// 每帧/插值后同步驱动（同步写变换，无延迟 tween）：
aircraft.applyVisualState({ ...visualStateFromSim });
```

- `applyVisualState` **立即同步**更新所有枢轴四元数/欧拉矩阵、轮胎位置、舱门旋转、尾焰缩放/显隐与灯光材质；`getVisualState()` 深拷贝返回**最后一次指令值**（舵面偏转写入枢轴前按 `SURFACE_DEFLECTION_LIMITS_DEG` 夹紧；TVC 按 `config.propulsion.tvcMaxPitchDeg/tvcMaxYawDeg` 夹紧）。
- `setSurfaceDeflection(id, deg)` / `setGearPosition(gp)` / `setCanopyOpen(open)` 内部基于最后状态浅拷贝后走同一 `applyVisualState` 管线，立即生效。
- 根组的世界位姿由 integrator（t8）写入 `aircraft.root`（位置/四元数），模型内部不预乘任何世界缩放；`getAnchorWorldPosition` 与 `getPartWorldPosition` 内部先 `root.updateMatrixWorld(true)`，返回精确世界坐标并写入调用方传入的 `target`（复用同一 Vector3 引用返回，无 GC 分配）。

### 3.2 15 个相机/遥测锚点 `anchors`（`AIRCRAFT_ANCHOR_IDS` 齐全）

| 锚点 | 位置基准（root 局部或随动父节点） | 用途与说明 |
|---|---|---|
| `cg` | `(0,0,0)` | 参考重心 |
| `nose-tip` | `(0, -0.12, noseZ)`（`noseZ = -fCG·L`） | 机头最前参考点（与空速管尖同平面） |
| `tail-center` | `(0, 0.05, tailZ)` | 尾部中轴参考点 |
| `canopy-cockpit` | 座舱盖顶内部/中上方 `(0, yTop, z(0.17))` | 座舱相机基座 |
| `pilot-head` | 左飞行员座椅头位 `(−0.47, yEye, z(0.175))` | 机载第一人称视角参考（右座对称在 +0.47 m） |
| `chase-base` | `(0, 3.4, tailZ + 15)` | 追尾相机参考锚点（实际 chase 偏移由 app 相机控制器决定） |
| `wingtip-left/right` | `(∓S/2, 0.02, zOfNorm(0.78))` | 精确 ±半翼展位置 |
| `dorsal-top` | 背部 DSI 鼓包上方约 0.2 m | 顶部检查视角参考 |
| `nozzle-left/center/right` | **子节点挂在 `nozzles[i]` 下**，出口唇局部坐标外偏 0.12 m | 随 TVC 俯仰/偏航微动，满足合同“挂在喷口可动节点下” |
| `gear-contact-nose/left/right` | `(0 或 ±0.15·span, −cgHeightAboveGroundM, 对应站位 z)` | 名义全放下机轮接地点（gear down CG 高 2.6 m） |

- 24 个 `partAnchors[id]` 位于部件外表面外侧 0.05–0.25 m（供 28 px 屏幕热点投影，避免被部件自身遮挡）；其中 `canopy` 热点挂在 `canopyPivot` 下随开盖移动，三个 TVC 热点挂在 `nozzles[i]` 下随喷口移动，其余挂在各自 `parts[id]` 下。`getPartWorldPosition(id, target)` 返回 `partAnchors[id]` 的世界位置。
- 所有 `parts[id]`（24 个）局部变换均为单位阵并挂在 `root` 下，内部子组/枢轴带有相同 `airframePartId` 祖先标签，因此每个 mesh 沿父链查找到的第一个 `airframePartId` 与其自身值完全一致，射线拾取可直接 `find` 最近祖先标签映射到 `AirframePartId`。

### 3.3 17 个控制面枢轴 `surfaces` 与 15 逻辑段/17 物理面映射

- 键集合与 `SURFACE_IDS` 完全一致；枢轴点位于各自铰链线中点，Euler 顺序 `'YXZ'`，`rotation.y` 对齐后掠铰链轴，绕局部 X 轴偏转：
  - `elv-*` 与 `ctr-*`：正角度 → `rotation.x = +degToRad(deg)` → 后缘向 `−Y` 下偏（`elv-l-1` 最靠内，`elv-l-4` 最靠外，靠近 `ctr` 组）。
  - `sbr-*-up`：正开度 → `rotation.x = −degToRad(open)` → 上叶后缘上升；`sbr-*-lo`：`+degToRad(open)` → 下叶后缘下降。左右开裂站位上下两叶共用同一铰链点（x 差 = 0）。
- 每个 `surfaces[id]` 下持久存在子空节点：`name = 'TE_marker_' + id`、`userData.surfaceMarker = 'trailing-edge'`、`userData.isTrailingEdgeMarker = true`（纯空节点不占 draw call）。单元测试同时验证 `marker.position.applyMatrix4(pivot.matrix).y` 与根坐标世界 y 的变化方向。
- **表面 x 升序实测（m）**：`sbr-l (−8.71)` < `elv-l-4 (−7.44)` < `elv-l-3 (−5.89)` < `elv-l-2 (−4.33)` < `elv-l-1 (−2.78)` < `ctr-1 (−1.58)` < `ctr-2 (−0.79)` < `ctr-3 (0)` < `ctr-4 (+0.79)` < `ctr-5 (+1.58)` < `elv-r-1 (+2.78)` … < `sbr-r (+8.71)`，左右成对对称误差 <1e-6 m。

#### 控制面设计缝隙（非穿模，真实几何间隙）

| 缝隙位置 | 设计值（默认 span 19.812 m） |
|---|---|
| `ctr` 相邻段横向缝（u 向 0.006） | `0.006 × 9.906 = 0.0594 m`（5.94 cm X 向间距） |
| `elv` 相邻片横向缝（u 向 0.006） | `0.0594 m` |
| `ctr` 外缘（0.197）至 `elv-1` 内缘（0.205）缝 | `0.008 u ≈ 0.0792 m`（7.92 cm） |
| `elv-4` 外缘（0.827）至开裂站位（0.835）缝 | `0.008 u ≈ 0.0792 m` |
| 开裂站位外缘（0.923）至固定翼尖过渡条（0.926） | `0.003 u ≈ 0.0297 m`（2.97 cm） |
| 固定翼后缘至控制面前缘铰链槽（`HINGE_GAP_NORM`） | `0.0011 × span ≈ 0.0218 m`（2.18 cm 纵向暗缝，固定翼后端面涂暗色顶点色） |
| 开裂上下叶闭合中缝 | `0.009 m`（9 mm 中缝） |

由于尾缘带后掠/前掠斜率， swept 四边形的轴对齐包围盒在 X 投影上会交叠，但沿铰链法向的实体间距保持上述值；`handles.test.ts` 用相邻面采样顶点最小三维距离验证间隙 **>0.025 m**，无零重叠穿模。

### 3.4 起落架与可动细节约定

- 全机**恰好 6 个**实体轮胎 Mesh 标 `userData.isTire = true`（持久 Mesh 对象，切档只换 geometry 不换对象身份）；每个轮胎的直接父组 `userData.gearUnit` 为 `'main-left' | 'main-right' | 'nose'`，且该组 `children` 恰为 2 个轮胎 Mesh。
- `gearPosition01 = 1` 全放下锁定时：`strut01 = smoothstep(0.08, 0.88, gp) = 1`，支柱转角 0，6 轮胎底面位于 `y ≈ −2.6 m`；`gearPosition01 = 0` 收起时左/右主起分别绕 Z 折 `+92° / −92°` 内收、前起绕 X 折 `−96°` 后收进机腹，单测断言 6 个轮胎包围盒 `min.y > 当地机腹蒙皮 Y + 0.05 m` 且 `max.y < 当地上表面 Y`（完全藏在机体包线内，不穿出闭合舱门平面）。
- 舱门开度按架构公式 `door01 = gp >= 0.999 ? 0 : min(1, gp/0.22)`：全收起与全放下均关闭，收放中段张开（最大主门 66°、前舱门 70°）；全放下时主门内侧带 U 形让位缺口避开支柱。

---

## 4. 材质、涂装、Evidence Lens 与资源释放

### 4.1 材质列表与视觉协调（visual-direction §10）

- 主体蒙皮 `MeshStandardMaterial`：`#474E51`（处于 `#3E4446–#4B5254` 区间），`metalness 0.14`，`roughness 0.80` × 程序化 roughnessMap（≈0.78–1.0，有效约 0.62–0.72）+ 极轻微程序化 normalMap（`normalScale 0.32`）+ 顶点色（浅色前缘亮 12–16%、暗色尾缘槽、±2.5% RAM 低调色差）。
- `radome`（`#50575A`）与 `conformal`（`#4F575A`）独立材质并带 `polygonOffset`：在 `setFinishVariant('conformal-study')` 下分别变为 `#737C7F`、`#5E676A`（雷达罩明显浅一档），主体微变为 `#4D5558`；切回 `'p2-baseline'` 精确恢复原始色值，不重建几何。
- 座舱盖 `MeshPhysicalMaterial`：冷灰蓝 tint `#AABDC4`、**`opacity 0.32` + `side: DoubleSide`**（t12 重调；双层透射叠加等效不透明度约 0.54，双座椅与双 HUD 仍清晰可读）、`roughness 0.10`、`clearcoat 1`、`depthWrite: false`、`renderOrder = 10`（内部双座椅与双 HUD 先渲染）。
- 2D 喷口 `nozzleMetal`：热氧化钛灰 **`#8E9396`**（t12 由 `#AEB6BA` 调深，线性 R≈0.27）、`metalness 0.62`、`roughness 0.40`、顶点色区分外调节片与深色内道（前段 R 乘子 **0.35**，深部 0.1375）与涡轮暗端面，`DoubleSide` 保证后视/侧视无死角。
- 尾焰 `ShaderMaterial`（additive、`depthWrite: false`）：uniform `uThrottle`、`uAB`、`uGlow`；长度缩放 `0.32 + 0.78·throttle + 2.45·AB`（乘气压膨胀系数），干推短而淡、加力拉长带 4 节马赫环亮度项，不投射实时光源、不盖过喷口唇口轮廓。

### 4.2 Evidence Lens（`setEvidenceOverlay`）

- 使用按 `(原材质引用, evidenceGrade)` 缓存的克隆材质替换映射（`emissive = EVIDENCE_GRADE_COLORS[grade]`、`emissiveIntensity = 0.24`、`emissiveMap = null`，透明座舱 opacity 下限 0.55）；**原材质从未被修改**。缓存存于 `MaterialController.overlayCache`，首次切档后再次切换 0 新分配。
- 尾焰与灯光/标记贴花跳过覆盖（`userData.skipOverlay = true`）以免自发光糊掉标记或尾焰。切回 `'off'` 将每个 mesh 的 `material` 精确恢复为缓存的原始材质对象引用，`emissive`/`opacity` 数值与初始完全一致。
- 注：`PART_PROVENANCE` 24 部件的 grade 分布为 **A（18 项）与 C（6 项）**（机身可证特征为 A、雷达罩包线/RF 功能/侧舱疑点/共形天线推断为 C），因此 Evidence Lens 中主要呈现 A 绿（`#9ED18B`）与 C 橙（`#E09055`）两色；B/D/SIM 色值只在合同常量中定义，无虚构 D/SIM 硬件部件被标上其他等级。

### 4.3 释放（`dispose`）与无泄漏设计

- 工厂维护 `liveGeometries: Set`、`liveMaterials: Set`、`liveTextures: Set`：所有常驻与重建 mesh 的当前几何、全部共享材质及 Evidence Lens 缓存克隆材质、4 张 `DataTexture` 均只进 Set 一次。
- `setQuality` / LOD 替换某个 Mesh 的 geometry 时：**从 `liveGeometries` 删除旧 geometry 并立即 `old.dispose()` 一次**，新 geometry 加入 Set；当前挂在 mesh 上的几何绝不会被误 dispose。隐藏的非当前档细节槽位统一指向共享的零三角形 `emptyGeometry`（带空 `position`/`normal` attribute），不占 GPU 缓冲，随 `dispose()` 释放一次。
- `dispose()` 幂等（内部 `disposed` 标志）：先从 `root.parent` 摘除 `root`，遍历三个 Set 各调用一次 `.dispose()` 并清空，清空材质覆盖缓存与 mesh→原材质映射，`root.clear()`。`dispose()` 后重复调用 `dispose()` 或 `applyVisualState()` 静默安全返回不抛错。
- 单元测试以 `vi.spyOn(THREE.BufferGeometry/Material/Texture.prototype, 'dispose')` 验证：所有遍历到的资源实例恰好释放 **1 次**，幂等第二次调用新增释放数为 **0**；连续 20 次 `createAircraft`（跨三档切换与 Evidence Lens 开关）后所有创建过的 geometry 与材质实例均恰好释放 1 次。
- **浏览器 WebGL `renderer.info.memory` 20 次循环测试**已内置于预览页 `window.__preview.runGpuStress(20)`（预热周期后测基线，再循环 20 次高/中/低创建→渲染→`dispose()`，返回 `delta.geometries` / `delta.textures`）。本沙箱浏览器进程无法启动（见 §6.4），故该 GPU 计数留待非沙箱环境由 t8/评审执行。

---

## 5. LOD / 质量档与实测成本统计

### 5.1 `setQuality(tier)` 行为

- 支持 `'high' | 'medium' | 'low'`；`handles.quality` 为动态 getter，与最后一次 `setQuality` 一致。
- 切档**保持同一 `root`、全部 15 `anchors`、24 `partAnchors`、24 `parts`、17 `surfaces` 枢轴、3 个 `nozzles` 对象身份与全部键不变**，仅重建/替换内部几何与设置细节槽显隐，随后同步重放最后 `AircraftVisualState`（飞行动力学状态与操控连续性不受影响，满足 FR-030 模型侧要求）。
- 各档几何差异：
  - **High**：主体翼身融合放样展向 151 站、弦向余弦加密参数 `nPerHalf = 46`（含精确弦向 0.2 硬折肩列，`hardColumns` 顶点分离硬边法线）、DSI 内环 56/外 36/内道 20 站、控制面弦向 `nQ = 14`×展向 19–22 站、喷口为**扁平 2D 调节片**（16 纵向站 × 30 横向间隔的 ±0.024 m 细锯齿）+ 独立上/下调节片枢轴与侧壁铰链块、轮 36 径向段×20 截面段、独立航行灯/编队灯/低对比检查口环带/标记贴花/尾焰全开。
  - **Medium**：中等截面环与展向密度（主体展向 43 站、弦向 `nPerHalf = 26`，DSI 环 34/外 24/内 14），保留完整几何外形、独立喷口上下调节片与全部 17 可动面/6 轮/舱盖/EO/进气道；隐藏固定舱门细框环（3 个 mesh）与编队细灯条（1 个 mesh），使 draw call 逐档下降。
  - **Low**：粗环粗弦截面（主体 25 站、控制面 `nQ = 4` × 展向 5–6 站），喷口外壳与上下调节片合并为单个喷口 mesh（隐藏独立 flap 子 mesh 与独立固定短舱罩，避免重复绘制）、尾焰在 Low 档关闭（`plume.visible = false`），隐藏独立侧舱/中央舱门板、独立雷达罩台阶板、背共形贴片、3D 座舱框（保留盖体与双座内饰）、舱门独立网格（舱门缝线与支柱/轮胎运动仍完整可见）、编队灯与贴花。所有 24 `parts` 仍非空并带 `partAnchors`，6 轮胎/3 gearUnit/17 舵面枢轴完整可动。

### 5.2 实测三角形 / 绘制 / 材质 / 纹理数（默认 `DEFAULT_AIRCRAFT_VISUAL`：gear=1、canopy=0、throttle=0.5、lightsOn=true）

由 `getStats()` 在 `root.traverseVisible` 上统计可见网格（不含隐藏槽位，单材质几何已 `clearGroups()`，`drawCallEstimate = 可见单材质 Mesh 数`，与实际 WebGL 单 pass 绘制次数 1:1 对应；尾焰计入三角形但不含于结构包围盒 `boundsLocalM`）：

| Quality | 实测三角形 | 目标/上限 `modelMaxTriangles` | 可见 Mesh / `drawCallEstimate` | 上限 `modelMaxDrawCalls` | `materialCount` | `textureCount` | 结构 `boundsLocalM`（宽×高×长，m） |
|---|---|---|---|---|---|---|---|
| **high** | **118,318**（t12 后；原 116,948） | ≤150,000（任务目标 80–150k） | **71 / 71** | ≤130 | 16 | 4 | 19.812 × 4.111 × 18.901（`min.x −9.906`、`max.z 10.2076`） |
| **medium** | **50,524**（t12 后；原 49,088） | ≤90,000 | **67 / 67** | ≤85 | 15 | 4 | 同上（比例不变） |
| **low** | **17,112**（t12 后；原 14,940） | ≤45,000 | **42 / 42** | ≤45 | 10 | 3 | 同上（比例不变） |

- 单调性：`triangles` 与 `drawCallEstimate` 均严格 `high > medium > low`；High 落在 80–150k 目标区间正中。
- 关闭油门与加力（`throttle01 = 0, afterburner01 = 0`）时 3 个尾焰隐藏：High 变为 **115,006** 三角形、68 可见 Mesh / 68 draw calls（对应 `docs/evidence/model/render-stats.json` 中 neutral 视图数值，原 t5 为 113,636）；M6 减速板张开且尾焰可见视图为 118,318 三角形。
- 材质总数（含 Evidence Lens 未开启时不存在的克隆变体之外的常驻材质）：`MaterialSet` 常驻 16 种材质（14 个标准材质 + 1 个 `MeshPhysicalMaterial` 座舱盖 + 1 个尾焰 `ShaderMaterial`）；切到 `'grade'` 时为用到的基础材质+等级组合惰性生成缓存克隆，全部计入 `dispose()` 释放集。

---

## 5A. t12 小修记录（座舱盖后缘闭合/背面剔除与喷口抛光）

> 来源：队长对 t5 PNG 的视觉复核（CAP-VIS-01/02）+ t5 只读数值诊断。t12 为不改变公共 API、句柄身份、米制尺寸、变体 P2、预算上限与部件结构的 repair；铰链枢轴位置与 28° 开合角未变，3 个 `nozzles` 与 `nozzles[i]` 父节点/TVC 变换未变。

### 5A.1 座舱盖修复（真实缺陷）

| 指标 / 属性 | 修复前（t5） | 修复后（t12） | 验证方式 |
|---|---|---|---|
| 玻璃材质面剔除 / 不透明度 | `FrontSide`、`opacity 0.44`；后段开放单层壳无后封口 | **`DoubleSide`、`opacity 0.32`**（双层叠加等效 alpha ≈0.54，仍可清晰看双座与 2 块绿 HUD） | `canopy-nozzle-repair.test.ts` 断言 `side===DoubleSide`、`0.28<=opacity<=0.38` 且非 0.44 |
| 后段玻璃背面剔除率（`canopy-closeup` 相机 `(-3.9,3.1,-9.2)`） | 后段（世界 `z > -4.3 m`）**86.1%** 三角形被 FrontSide 剔除（整片玻璃 32.2%），形成无玻璃着色的深色拱形区 | **0% 被背面剔除**（`DoubleSide` 在 WebGL 与软渲中均禁用背面剔除），后段保持玻璃着色 | 面法线与相机向量只读计算（修复前实测 86.1%）+ 材质 `side` 单测 |
| 后截面闭合 | 后环无封口（开放拱形条带末端直接敞口） | **实体后隔板薄板**（对齐 `zLocal=±0.011 m` 的拱形端板，合并进随 `canopyPivot` 移动的 `canopy-sill-frame`，单测计 >40 个共面三角形） | 关盖时贴机身蒙皮闭合后缘；开盖时后隔板随盖一起移动（相对位置差 <1e-6 m），不暴露空壳断口 |
| 前截面闭合 | 前端无封口 | 玻璃内合并**前横端盖**（封闭多边形，单测计 >20 个共面三角形） | `frontCapTris > 20` 单测 |
| 后缘颈部全宽与相邻环宽比 | 后环宽 **0.154 m**，下一环 0.518 m（**3.36 倍**突跳细颈） | 后环宽 **≈0.76 m**（半宽结点 0.38 m），下一环宽比 **≈1.10**（单测限 <1.18） | 按局部 z 分组测量玻璃各环 `maxX-minX`（`w0 > 0.65 m` 且 `w1/w0 < 1.18`） |
| 后横梁长度/半径 | 半径 **0.035 m**（直径 7 cm），长度取 `t=0.02` 处宽度与后环不重合 | 半径 **0.018 m**（直径 3.6 cm），端点精确取真实后环 `rings[0]` 左右弦端点 | 测量端环圆截面直径在 **0.029–0.042 m** 内、端点横向跨度与 `w0` 匹配 |
| 侧框轨半径 | 0.024–0.026 m（直径 ~5 cm）且中心高于玻璃边缘约 1 cm | **0.016–0.017 m**（直径 ~3.3 cm），中心贴近蒙皮（`yBase+0.007 m`）托住玻璃边 | 代码参数与 `canopy-sill-frame` 网格 |
| 铰链与内部件 | 后铰链 `canopyPivot`，开角 `28° * open` | **完全未变**；双座椅、头枕、肩带条与 **2 块绿色 HUD** 全保留（单测数到 ≥16 个绿 HUD 顶点） | 原 `articulation.test.ts` 开盖测试与新增内部件测试全过 |

### 5A.2 喷口抛光（材质 + 扁平调节片几何 + 细锯齿）

| 指标 / 属性 | 修复前（t5） | 修复后（t12） | 验证方式 |
|---|---|---|---|
| 喷口钛灰基色 / 粗糙度 | `#AEB6BA`（线性 R≈0.423）、roughness 0.38 | **`#8E9396`**（线性 R≈0.270）、roughness 0.40（metalness 0.62 不变） | 单测断言 hex `8e9396`、metalness/roughness |
| 内道顶点色乘子 | 前段 `d=0.5`、R 乘子 **0.625**（暖亮色内壁，暗色占比仅 16%） | `d = lerp(0.28, 0.11, t)` → 前段 **R 乘子 0.35**、深部 R 0.1375 | 取 `nozzle-cage-0` 首环 24 顶点均值 R 在 0.32–0.38 内 |
| 调节片横截面形状 | 超椭圆上/下**拱形壳**（23 cm 高拱顶罩） | **扁平斜面矩形 2D 调节片**（厚 2.4–3.4 cm），内表面与内道壁重叠 2 mm 无气隙，与 `sidePlates` 侧壁闭合为矩形收敛-扩张通道 | 网格放样与闭合环构造 |
| 锯齿齿数与幅值 | 约 **8 个粗齿**（齿距 ~0.20 m、幅值 ±0.042 m、峰峰 8.4 cm） | **15 个细齿**（30 横向间隔 → 31 采样列，30 次正负交替），幅值 **±0.024 m**（峰峰 4.8 cm） | 单测提取末站 31 个 X 采样列验证 `signChanges === 30`、`maxDev ∈ [0.021, 0.027]` |
| 内圈错位锯齿 | 内圈奇数点额外偏移 `-0.02 m` Z（双阶梯边） | **完全移除错位偏移**：同一 X 的内面与外面共享同一 `z(x)` | 单测断言每列内外顶点 `Δz < 0.002 m` |
| TVC 与 `nozzles` 句柄 | `nozzles[i]` 枢轴位置、`tvcPitchDeg/Yaw` 旋转、相机锚点 | **未变**；原 TVC 与锚点测试不变通过 | `articulation.test.ts` / `handles.test.ts` |

### 5A.3 预算前后对比与渲染证据再生成（诚实声明）

| Quality | 修复前 tris / draws | 修复后 tris / draws | 变化 | 上限 |
|---|---|---|---|---|
| High | 116,948 / 71 | **118,318 / 71** | +1,370 tris（+1.17%），draw calls 不变 | ≤150,000 / ≤130 |
| Medium | 49,088 / 67 | **50,524 / 67** | +1,436 tris，draw calls 不变 | ≤90,000 / ≤85 |
| Low | 14,940 / 42 | **17,112 / 42** | +2,172 tris（扁平锯齿片环点数），draw calls 不变 | ≤45,000 / ≤45 |

- 三档三角形与 draw calls 仍严格 `high > medium > low`；可见材质数（16/15/10）与纹理数（4/4/3）与修复前完全一致；`boundsLocalM` 精确最小/最大值逐位未变（宽 19.812 m、长 18.90065 m）。
- **12 张证据 PNG 已全部重新生成**（含 `front/top/rear-quarter`、`canopy-closeup`、`canopy-open`、`nozzle-closeup`、`m6-airbrake`、`gear-closeup` 等）及 `render-stats.json`、`software-render-manifest.json`。
- **渲染器来源与软渲改进声明（不声称真实浏览器截图）**：它们仍由本沙箱可运行的 CPU 软件光栅器输出。为使 `nozzle-closeup` 的金属明暗更接近 PBR 而不仅检查几何，同步将 `tools/model-preview/software-render.ts` 的着色从“全额金属漫反射 ×3.4 + 0.395 m 阴影偏置”改为 `(1 − 0.88·metalness)` 漫反射抑制 + 金属环境体色反射 + 阴影偏置 `0.11 m`。因此新图中 `nozzle-closeup` 由“三个亮白方块”变为带暗色内道槽与明暗层次的钛灰喷口（亮度 `>245` 像素占比 **0.000%**，`meanLum` 145.7），既反映了几何/材质抛光，也包含软渲光照公式修正；**真实 WebGL 外观仍需在非沙箱浏览器复核**（本沙箱 Chrome Mojo 0x5 限制未变）。
- 复查方式：除 5 项新几何/材质回归测试外，已对新 `nozzle-closeup`（暗色内道槽与钛灰对比、0 过曝）、`canopy-closeup` 与 `canopy-open`（连续穹顶明暗梯度、无黑色拱形破洞环管）重跑字符亮度图与像素分布检查。模型本身仍不支持图像输入，已请队长做最终图像抽查。

---

## 6. 预览页、验证命令、渲染截图与已知限制

### 6.1 测试与构建验证

- `npx vitest run tests/model` → **5 files, 30 tests passed（exit 0）**（含原 25 测 + 新增 `canopy-nozzle-repair.test.ts` 5 测）：覆盖构造与公开导出、15/24/17 键集与锚点、枢轴严格 x 升序与对称、非零实体缝隙、无禁用部件名/标签、24 部件 provenance 祖先与 `userData` 纯数据可克隆、尺寸比例 `length/span ≈ 0.954`、翼展精确边界、三进气道深色内道深度、6 轮胎并排双轮与全收进机体包线、三档预算与单调性、无 NaN 位置/法线/索引越界、同种子确定性哈希、零网络 fetch、全部舵面正负/开裂方向与限幅、起落架/舱门/开盖/座椅不动/TVC 与锚点微动/尾焰长度与显隐/灯光开关、根变换后世界坐标、切档句柄身份与当前状态保持、Evidence Lens 原材质精确复原、涂装仅材质切换、dispose 幂等与 20 次循环零漏释放、非 P2 抛错、config 深合并且不污染全局常量。
- `npx tsc --noEmit --pretty false` → **exit 0**（含其他 lane 当前源码）。
- `npx vitest run tests/model tests/smoke` → **51 tests passed**（含模块边界守卫：`src/model` 只引用 `three`、自身与 `src/shared`）。
- 预览/工具文件单独严格检查命令（exit 0）：`npx tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution Bundler --skipLibCheck --types node tests/model/preview.ts tools/model-preview/software-render.ts`。

### 6.2 预览页（`tests/model/preview.html`）

- 交互预览：在项目根运行 `npx vite`，浏览器打开 `http://127.0.0.1:5173/tests/model/preview.html`（加 `?clean=1` 隐藏底部按钮条，仅留左上角遥测小条）。支持预设视角按钮、起落架/座舱盖/减速板/TVC/证据透镜/涂装/画质切换，以及轨道相机鼠标交互；使用 ACESFilmicToneMapping（exposure 1.05）、PCFSoft 阴影与 `RoomEnvironment` PMREM 环境反射，纯程序化无外链资源。
- 控制台 API：`window.__preview` 提供 `ready`、`setView(name)`、`applyState(patch)`、`setQuality(q)`、`resetModel(q)`、`setFinish(v)`、`setOverlay(m)`、`setWireframe(on)`、`stats()`、`hideGround(bool)`、`gpuMemory()`、`runGpuStress(n)`。
- 浏览器自动化截图脚本：`node tools/model-preview/capture.mjs`（进程内 `esbuild-wasm` 打包预览入口 → 本地回环 `http.createServer` 静态服务 → `stdio:'ignore'` 启动 Chrome/Edge headless + CDP WebSocket 截图 13 个视图并运行 20 次 GPU 内存压力测试，输出 `docs/evidence/model/render-stats.json`）。**适用非沙箱或允许浏览器命名管道 IPC 的环境**。

### 6.3 本沙箱的浏览器阻塞与已产出的替代渲染证据

- 按队长通知在本机尝试截图：**浏览器无法在当前 DSH Windows 沙箱内启动**（非模型代码问题）：
  - Node `playwright` 直接 `launch` 因子进程管道 `spawn` 报 EPERM（t3 已记录）；
  - 改用 `spawn(..., { stdio: 'ignore' })` 或 PowerShell `Start-Process` 启动系统 Chrome，进程立即退出，stderr 明确报：
    - 外部 Temp 配置目录：`ProcessSingleton ... Lock file can not be created: 拒绝访问 (0x5)`；
    - 工作区内配置目录：`FATAL:mojo/public/cpp/platform/platform_channel.cc:112 Check failed: . : 拒绝访问。 (0x5)`，随后 `crash server failed to launch, self-terminating`。
  - 根因：沙箱禁止 Chrome 必需的命名管道 / Mojo 平台通道创建（系统策略本身说明“confined modes cannot open named pipes”）。
- **已产出真实几何渲染图（非浏览器 WebGL）**：为不让评审完全无图可看，额外编写了确定性纯 CPU 软件光栅器 `tools/model-preview/software-render.ts` + 运行器 `render-software.mjs`（进程内 `esbuild-wasm` 打包真实 `createAircraft` 场景图 → 逐三角形透视裁剪 + 精确深度缓冲 + 1024² 太阳正交阴影图 PCF 四采样 + 半球光/方向光/Blinn-Phong 高光/菲涅尔 + ACES 近似色调映射 + 干盐湖地面网格与接地阴影，输出合法 PNG）。
- 已保存到 `docs/evidence/model/` 的 **12 张 1280×860 PNG**（High LOD 真实 Three.js 场景网格渲染，零 bloom 过曝伪影）：
  - 必审三视图：`front.png`（正视）、`top.png`（俯视，机头朝上，收起起落架看清纯平面形）、`rear-quarter.png`（后 3/4 透视）；
  - 其他轮廓与状态视图：`front-quarter.png`、`rear.png`（正后三喷口）、`side.png`（侧视轮廓/起落架站姿）、`m6-airbrake.png`（减速板左右上/下 45° 张开 + 放起落架形态，对应 A 级证据 M6）、`underside.png`（机腹 DSI/中央与侧舱/起落架舱布局）；
  - 特写：`canopy-closeup.png`（双座宽泡盖/金色 EO/短空速管）、`canopy-open.png`（后铰链开盖露双座双 HUD）、`nozzle-closeup.png`（三组 2D 锯齿喷口钛灰调节片与深色内道）、`gear-closeup.png`（并排双轮小车与锯齿舱门）。
- 同时保存 `docs/evidence/model/render-stats.json`（含三档 `qualityTiersDefaultVisual` 精确统计、每视图统计与浏览器阻塞原文记录）与 `software-render-manifest.json`（含逐图边界与渲染耗时）。
- **检查方法与局限（如实记录）**：本 agent 模型（与 t1 相同）不支持图像输入（`read_image` 报 model 不支持 image input），因此未能以人眼方式直接“看”PNG。已做的定量与文字化目检替代：
  1. **精确蒙版 ASCII 轮廓检查**：从渲染器输出逐像素 0/1 模型掩码生成字符画，逐图核对了无尾菱形/曲柄三角外轮廓、展向左右对称（`top` 左右列对称）、机头细尖与宽 LERX 过渡、正视双轮主起对称外张、后视/后 3/4 三组喷口和尾翼面站位；
  2. **特写亮度 ASCII 与曝光统计**：`nozzle-closeup` 可见三组高光钛灰金属块与内道阴影分区、`gear-closeup` 可见双轮/支柱结构；全 12 张图平均亮度 108.8–181.6、纯黑死区 `<0.06%`、高光截断 `>250` 基本为 `0.000%`（M6 尾焰在降低软渲 additive 系数后无过曝块）；
  3. **仍建议**：由队长或具备图像输入能力的评审/整合 agent 在非沙箱环境打开 `preview.html` 运行 WebGL 预览或复核 `docs/evidence/model/*.png`，做最终色彩/材质细腻度与外形比例主观复核（对应底稿 RC-30 独立视觉复核流程）。

### 6.4 已知视觉差距与简化（Known Gaps）

1. **曲线精度无实测照片直接拟合**：底稿因模型无图像输入未给出精确翼身站位曲线，本模型的 LERX/机翼后掠、弦长、厚度、进气道鼓包曲线与唇角全部为自洽 blockout（非实测）；后续若取得清晰官方俯视/正投影像，可在 `planform.ts` 的 `LE_U/LE_ZN`、`TE_U/TE_ZN` 与 `PROF_U/YU/YL` 表中二次拟合，无需改动句柄与接口。
2. **机体主蒙皮语义部件归属**：`AIRFRAME_PART_IDS` 24 项没有“通用机翼/机身蒙皮”专属 ID，因此将机身中央固定蒙皮网格挂在 `center-bay` 部件组（grade A）、左/右外侧固定翼蒙皮挂在 `elevon-left/right` 组（grade A），使主翼面在 Evidence Lens 下正确呈 A 级绿而非 C 级橙；点击机翼主体区域会选中相邻襟副翼/中央舱语义部件。所有 24 个热点锚点位置准确对应其命名特征。
3. **Low 档细节取舍**：Low 档为压进 ≤45 draw call（实测 42）与 ≤45k 三角形（实测 17.1k），将喷嘴合并为单 mesh、关闭尾焰与部分独立盖板/灯条/贴花 mesh（保留几何主形、17 舵面偏转、6 轮收放与开合）；Low 档开舱时外框为细轨加后隔板。
4. **轮胎滚动与悬挂压缩未单独建模**：`AircraftVisualState` 合同字段中无轮速/滑跑距离或压缩量输入，因此轮胎绕 X 滚动未接入（避免凭空造状态）；接地高度严格匹配 `cgHeightAboveGroundM`。
5. **尾焰为视觉近似**：不模拟真实喷流激波物理，仅用 additive shader 与气压缩放近似干推/加力外形（已按 visual-direction 标为视觉表现而非推力实测标定）。
6. **座舱内设备细节克制**：双座椅为几何体块与头枕/肩带条近似（无高精度弹射座椅曲面），两 HUD 反光用绿色高亮度顶点色材质片示意（呼应 S7 描述而非精确光学模型）；风挡框架刻意简化以符合“早期照片不见明显框弓”的描述。

---

## 7. 文件清单（均在 t5 inScope 内）

- 源码：`src/model/index.ts`、`createAircraft.ts`、`planform.ts`、`geometry.ts`、`body.ts`、`intakes.ts`、`surfaces.ts`、`nozzles.ts`、`gear.ts`、`details.ts`、`materials.ts`、`textures.ts`、`mathUtils.ts`。
- 测试与预览：`tests/model/handles.test.ts`、`geometry.test.ts`、`articulation.test.ts`、`dispose.test.ts`、（t12 新增）`canopy-nozzle-repair.test.ts`、`preview.html`、`preview.ts`。
- 预览工具：`tools/model-preview/capture.mjs`（WebGL/CDP 路径）、`software-render.ts` 与 `render-software.mjs`（CPU 几何渲染路径）、`README.md`。
- 文档与证据：`docs/model-notes.md`、`docs/evidence/model/*.png`（12 张）、`render-stats.json`、`software-render-manifest.json`。
- 未修改 `src/shared`、`src/app`、`src/ui`、`src/sim`、`src/environment` 或任何 package 清单文件。
