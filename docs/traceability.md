# RANGE-02 · J-36 飞行试验记录台 — 证据、需求与验证追溯矩阵

| 项 | 内容 |
|---|---|
| 文档编号 / 版本 | TRACE v2.0（t11 最终交付版；t16 独立评审 PASS） |
| 编写 / 日期 | systems-architect（初稿） / frontend-lead（t11 最终刷新） / 2026-12-30 |
| 上游证据底稿 | [docs/research/j36-source-dossier.md](./research/j36-source-dossier.md) v1.0（资料访问日期 2026-12-29 UTC+8） |
| 合同文档 | [requirements.md](./requirements.md) · [architecture.md](./architecture.md) · [contracts.md](./contracts.md) · [visual-direction.md](./visual-direction.md) |

---

## 0. 如何阅读本矩阵与「证据 vs 假设」分类

本文件把可追溯性分成四类来源，绝不混为一谈：

| 前缀 | 含义 | 是否是 J-36 真实测量数据 | 写法规则 |
|---|---|---|---|
| `RC-xx` | **调研证据主张**（底稿等级 A/B/C/D） | 只有 A（公开影像描述）和 B（商业卫星估计/可信报道）接近外部观测；C 是推断、D 是猜测——均非官方实测 | 标注底稿小节、等级与 S 编号；UI 部件/卡片用对应等级徽标 |
| `CAP-01/02` | **队长产品决策**（P2 固定构型、M1–M6 目录与标签） | 否，属产品范围与诚实呈现决策 | 明确写为项目决策，不引用成官方确认 |
| `ENG-*` / `WCAG` | **公开物理定律 / 国际标准 / 工程方法**（刚体动力学、ISA 标准大气、四元数代数、固定步积分、WCAG 2.2） | 方程是普适规律，但代入的 J-36 参数仍是 SIM 假设（见 `SA-*`） | 区分「方程真实」与「飞机参数假设」，不以真实方程给假设参数背书 |
| `SA-xx` | **仿真/建模假设**（对应 `EvidenceGrade` 的 `SIM`） | **否** | 在 contracts 常量、UI 参数抽屉（SIM 斜纹）与 lane 说明文档三处同时标明 |

**最终状态约定（t11 刷新）**：§5 所有 52 项（49 Must + 3 Should）已按 t16 独立评审刷新为 `PASS` 或 `PARTIAL（仅浏览器专属子判据 UNVERIFIED）`。评审统计：49 Must → **PASS 30 / PARTIAL（仅浏览器子判据）19 / FAIL 0**；3 项 Should 全部 PASS（FR-009 带 60 s 标题文案偏差注记）。`PASS` 的浏览器拦截/GPU 子附注仍如实写为 UNVERIFIED，绝不将无浏览器证据的项目改写为实测；`docs/verification-report.md` 是 t9 历史快照，最终状态以 `docs/review-report.md`（t16 round 3 PASS）与 `docs/final-report.md` 为准。

---

## 1. 来源编号与 URL 速查（与 `SOURCE_CITATIONS` 完全一致）

完整标题、作者、发布日期、访问日期 `2026-12-29` 与「确立了什么」同时固化在 `src/shared/contracts.ts` 的 `SOURCE_CITATIONS` 与底稿 §8。下表仅供追溯和用户主动点击：

| 编号 | 出版方 / 日期 | 链接 |
|---|---|---|
| S1 | The War Zone (TWZ) · 2024-12-26 | [原文](https://www.twz.com/air/china-stuns-with-heavy-stealth-tactical-jets-sudden-appearance) |
| S2 | The War Zone (TWZ) · 2025-01-15 | [原文](https://www.twz.com/air/what-chinas-next-generation-stealth-jet-reveal-really-means) |
| S3 | The War Zone (TWZ) · 2025-03-17 | [原文](https://www.twz.com/air/chinas-j-36-heavy-stealth-fighter-seen-flying-for-second-time) |
| S4 | The War Zone (TWZ) · 2025-04-07 | [原文](https://www.twz.com/air/chinas-j-36-tailless-fighter-zips-over-road-on-landing-giving-us-our-best-look-yet) |
| S5 | The War Zone (TWZ) · 2025-04-23 | [原文](https://www.twz.com/air/new-views-of-chinas-next-generation-fighters) |
| S6 | The War Zone (TWZ) · 2025-05-31 | [原文](https://www.twz.com/air/chinas-j-36-very-heavy-stealth-tactical-jet-photographed-head-on-for-first-time) |
| S7 | The War Zone (TWZ) · 2025-06-06 | [原文](https://www.twz.com/air/this-could-be-our-best-view-yet-of-chinas-j-36-very-heavy-stealth-tactical-jet) |
| S8 | The War Zone (TWZ) · 2025-10-28 | [原文](https://www.twz.com/air/chinas-massive-j-36-tailless-fighter-gets-major-design-tweaks-with-second-prototype) |
| S9 | The War Zone (TWZ) · 2025-11-04 | [原文](https://www.twz.com/air/chinas-6th-generation-stealth-fighters-both-appear-at-secretive-test-base) |
| S10 | The War Zone (TWZ) · 2025-11-24 | [原文](https://www.twz.com/air/chinas-j-36-heavy-tactical-jets-new-thrust-vectoring-nozzles-seen-from-behind) |
| S11 | The War Zone (TWZ) · 2026-09-23 | [原文](https://www.twz.com/air/chinas-recent-j-36-heavy-stealth-tactical-jet-testing-offers-new-insights-into-its-evolving-design) |
| S12 | The War Zone (TWZ) · 持续更新 | [原文](https://www.twz.com/category/j-36) |
| S13 | Air & Space Forces Magazine · 2025-01-02 | [原文](https://www.airandspaceforces.com/new-chinese-combat-aircraft-medium-range-bomber/) |
| S14 | 腾讯新闻（国平视野自媒体） · 2025-01-01 | [原文](https://news.qq.com/rain/a/20250101A04ULH00) |
| S15 | Wikidata · 未标注 | [原文](https://www.wikidata.org/wiki/Q131567332) |

---

## 2. 调研主张 → 设计决策 → 需求追溯表（`RC-01`–`RC-31`）

| 证据 ID | 调研主张 | 等级/把握 | 底稿位置与来源 | 设计决策 | 关联 FR / NFR |
|---|---|---|---|---|---|
| RC-01 | 「J-36」因机身前两位 36 编号被非正式采用；中国国防部与官方媒体未确认，亦名 JH-36 | 报道 A/B；称谓未确认 | S1, S2, S13（底稿 §2.1、§7.1） | DD-01：顶栏非官方称谓、常驻非官方重建章与 disclaimer | FR-001, FR-036 |
| RC-02 | 「六代机」是模糊能力标签，不是正式标准或官方确认代际 | 概念分析（S2） | S2（底稿 §2.1） | DD-01：来源抽屉专节解释，不作官方代际断言 | FR-036 |
| RC-03 | 无尾、无垂尾、无鸭翼、无腹鳍；大改型三角/菱形翼，前缘边条融入宽机头 | A（可见布局） | S1, S2（底稿 §3.2） | DD-03：放样主体 + 禁用部件命名静态守卫 | FR-003, FR-033 |
| RC-04 | 三台发动机后部横排、三进气道（背中 1 + 腹两侧 2）各自供气，三尾喷口 | A（台数与布局） | S1, S2, S3（底稿 §3.4–3.5） | DD-02/03：三进气与三喷口横排对应站位 | FR-002 |
| RC-05 | 背部 DSI 进气道有明显鼓包与前倾上唇 | A（外形特征） | S3, S6（底稿 §3.4） | DD-03：背 DSI 鼓包几何部件，尺寸曲线标 SIM | FR-002, FR-033 |
| RC-06 | P2 腹进气道改 DSI、下唇前掠；P1 为 caret 式 | A（P2 报道影像） | S8, S1（底稿 §3.1、§3.4） | CAP-01/DD-02：只做腹 DSI，不混 P1 caret | FR-002 |
| RC-07 | P2 三组棱角 2D TVC 喷口 vs P1 内凹尾槽；内部是否全矢量/偏航能力未知 | 硬件 A；内部与行为 C/D | S8, S10（底稿 §3.5、§5） | CAP-01/DD-02/08：只做 P2 TVC 喷口，力矩用 r×F 并标 SIM 角 | FR-002, FR-013, FR-022 |
| RC-08 | 前三点全部双轮；P2 主起并排双轮小车 vs P1 串列双轮 | A（构型可见） | S8, S2, S4（底稿 §3.6） | DD-03：6 个 isTire、gearUnit 组内横向 X 排列断言 | FR-002, FR-005, FR-015 |
| RC-09 | 每翼 5 片尾缘面独立偏转；最外开裂面可差动偏航也可同张作减速板 | A（最强细节群） | S1, S2, S4, S13（底稿 §3.7） | DD-06：4 升降副翼 + 外侧上下开裂叶枢轴与物理阻力/差动 | FR-004, FR-014, FR-024 |
| RC-10 | 中央尾段有额外面片；总段数 15 与 18 口径不一 | A/C（口径差异） | S1, S2（底稿 §3.7、§5） | DD-06：10 翼面站位 + 5 中央段 = 15 逻辑段，2 个开裂位各 2 叶 → 17 物理面并解释口径 | FR-004, FR-036 |
| RC-11 | 宽泡泡融合座舱盖、地面照双 HUD 反光支持并列双座；官方乘员未确认 | 外形 A；双座解读 A/C 非官方确认 | S3, S6, S7（底稿 §3.3） | DD-03/07：双座双 HUD 反光细节 + canopy 非官方/铰链假设说明 | FR-005, FR-006, FR-033 |
| RC-12 | 机头两侧 EO 窗（金色反光描述）与 RF/SLAR 孔径；未见正前 EOTS 球 | EO A；RF 功能 C | S1, S2, S6（底稿 §3.10） | DD-03/07：EO 与 RF 分区建模，RF 功能 grade C，不加前视 IRST 球 | FR-005, FR-006 |
| RC-13 | P1 明显空速管；P2 更小（可能含压缩伪影） | A（有保留） | S8（底稿 §3.1、§3.10） | DD-03：P2 小空速管并在 provenance 写保留 | FR-002, FR-006 |
| RC-14 | 中央大弹舱可见；侧弹舱照片有强证据但有涂抹/克隆疑点 | 中央 A；侧舱保留（稳妥记 C） | S1, S2, S7（底稿 §3.8） | DD-07：仅闭合舱门轮廓，侧舱 grade C 且写明涂抹疑点 | FR-006, FR-033 |
| RC-15 | P1 碎片迷彩与浅色前缘/背进气道区；P2 涂装光线差未看清；浅色共形区/雷达罩色值未知 | 浅色外观 A；功能/色号 C | S4, S11（底稿 §3.9） | DD-03/14：P2 深灰基准涂装 + 浅色区示意，色值全标非实测 | FR-002, FR-006 |
| RC-16 | 锯齿舱门、硬边少开口；无公开分缝图，勿画铆钉级假细节 | A（舱门特征） | S2（底稿 §3.9） | DD-03：锯齿边缘与沿棱线低对比通用分缝 | FR-005 |
| RC-17 | 编号前两字 36；36011 可能多架共用（或误导） | A / C | S1, S11（底稿 §2.1、§3.10） | DD-07：种子常量注明非架号；来源说明共用可能 | FR-036 |
| RC-18 | 尺寸三说冲突：65/62 ft 卫星估计 vs ≥70 ft vs 约 91 ft（差约 47%）；±5–8% 为编辑判断 | B 与低置信冲突并列 | S9, S1, S13（底稿 §4.1、§5） | DD-04：19.812/18.898 m blockout 自洽 + 三说比例尺冲突图 | FR-003, FR-008 |
| RC-19 | 发动机型号未知（WS-10C 仅传闻），推力未知 | D | S1, S2（底稿 §7.1–7.2） | DD-05：推力参数全标 SIM；WS-10C 所在块同写未证实传闻 | FR-007, FR-036, NFR-008 |
| RC-20 | 超巡、极速、升限、航程、MTOW、过载极限、RCS 均无实测公开值 | D / 分析猜测 | 底稿 §4.3、§7.1–7.2 | DD-05：配置 SIM 字段冻结 + SIM 遥测头 + 结算与 CSV 仿真声明 | FR-007, FR-009, FR-036 |
| RC-21 | 角色争议（重型战斗机/中型轰炸机/新类别/指挥节点）；S11 称直线性能/航程/载荷优先 | C（观点分歧） | S2, S11, S13（底稿 §5） | DD-11/14：M3 提示非优势项并引用 S11；来源抽屉并列角色 | FR-021, FR-036 |
| RC-22 | 至少 4 可能 5 架原型；P2 是进化还是替代未定；2035 是评估非事实 | B/C/D | S11（底稿 §5、§7.2） | DD-01/11：写第二架公开原型而非量产定型；2035 标评估 | FR-001, FR-036 |
| RC-23 | 公开只见起飞/着陆/低空通场（放轮），无高 G/大迎角/过失速/TVC 影像 | A（可见边界） | 底稿 §0、§6 引言 | DD-11：演出标仿真，除 M6 外目录全部 C/D/SIM 标注 | FR-007, FR-018, FR-031 |
| RC-24 | M1 超巡：分析预期 C，示例 12–15 km / M1.3–1.6 / n≈1 / 不加力 | C + SIM 参数 | S2（底稿 §6 M1） | DD-11：M1 不加力闭环控制，推力减半对照测试，徽标未证实 | FR-018, FR-020 |
| RC-25 | M2 跃升：D，示例 8 km / M1.1 / 2–3 g / 40–50°，勿报实际升限 | D + SIM | 底稿 §6 M2 | DD-11：能量机动控制器与仿真高度变化报告 | FR-018, FR-021 |
| RC-26 | M3 盘旋：D，不利高翼载，预期掉速度大半径；CLmax 1.0–1.3 与 6–7g 为占位 | D + SIM | 底稿 §4.3、§6 M3 | DD-11：6.5g SIM 限制内尝试盘旋，如实显示速度衰减 | FR-018, FR-021 |
| RC-27 | M4 过失速：P2 TVC 硬件 A/B，机动行为 D；需非线性与 TVC 仅 what-if | 硬件 A/B + 行为 D | 底稿 §6 M4（S8, S10） | DD-08/11：非线性气动 + TVC 力矩；三处 WHAT-IF 提示 | FR-018, FR-022 |
| RC-28 | M5 滚转反转：D，示例 5–8 km / M0.9 / 60–90° 反向，注意荷兰滚 | D + SIM | 底稿 §6 M5 | DD-11：闭环滚转 ±60° 目标反转与坡度正负峰值测试 | FR-018, FR-023 |
| RC-29 | M6 开裂舵面减速进场：A 级视频支持，示例低速 8–12° AoA、30–50° 开度 | 行为 A + 参数 SIM | S4, S1（底稿 §6 M6） | DD-11：默认 M6，初始 gearPosition=1，稳定段指标测试与零阻力对照 | FR-014, FR-018, FR-024 |
| RC-30 | 调研未直接目视照片（模型无图像输入）；存在 AI 增强/涂抹图 | 方法学限制 | 底稿 §1、§2.2 | DD-16：t5 出三视图渲染截图，t9/t10 独立视觉复核剪影 | FR-005, FR-035（流程见 §6） |
| RC-31 | 版权约束：禁打包 TWZ/Planet Labs 图片；100% 程序化原创，来源文字链接 | 许可约束 | 底稿 §7.3 | DD-01/12：DataTexture/shader + 纯文本外链 + 离线零请求测试 | FR-036, FR-042, NFR-008 |

---

## 3. 关键设计决策（`DD-01`–`DD-16`）

| 决策 ID | 决策内容（已在合同冻结） | 驱动来源 | 落点文件 / 契约 |
|---|---|---|---|
| DD-01 | 诚实身份前置：非官方称谓、P2、常驻非官方重建章与斜纹 SIM 遥测不可隐藏；来源抽屉收齐 15 条来源与禁声称清单 | RC-01,02,31 | `TopInstrumentBar.tsx`、`SourcesSheet.tsx`、`SOURCE_CITATIONS` |
| DD-02 | 唯一三维构型固定 P2：`variant` 字面类型仅 `P2`，无切换器；P1 只读文字对照 | CAP-01 + RC-04,06,07,08 | `AircraftVariant`、模型 planform 与部件表 |
| DD-03 | 机体原点在参考 CG，`+X` 右舷、`+Y` 机背、`-Z` 机头；span 归一化 `zNorm` 经 `zBody = zNorm*wingspan - zNose` 转米制，几何与物理共享 `P2_GEOMETRY` | RC-03..16 | `P2_GEOMETRY`、模型 `planform.ts` |
| DD-04 | 尺寸采用卫星 65/62 ft 比例作 blockout，UI 画三说共享比例尺冲突图并注明 ±5–8% 为编辑判断 | RC-18 | `geometry` 常量、`size-conflict` SVG |
| DD-05 | `SimEngine` 是飞行状态唯一真值来源；React 只订阅 ≤20 Hz 快照 + 命令式纸带；stub 态显示 `--` 而非假数；纸带横轴用仿真时间 `timeSimS` | RC-19,20 + t7/t8 反伪造约束 | `SimEngine`、`FlightRuntimePort`、`StripChartCanvas` |
| DD-06 | 尾缘 15 逻辑段 / 17 物理面映射：17 个 `SurfaceId` 固定键与后缘标记节点 `surfaceMarker` | RC-09,10 | `SURFACE_IDS`、模型枢轴契约 |
| DD-07 | 24 个语义部件绑定 `airframePartId`、`partAnchors` 与 `PART_PROVENANCE`；Evidence Lens 用预建材质变体映射以便完全复原 | 证据诚实与检视需求 | `AIRFRAME_PART_IDS`、`PART_PROVENANCE`、`AircraftHandles` |
| DD-08 | 四元数体轴角速度积分 + RK4 固定步 `1/120 s`；合力合力矩后积分，控制只改作动器目标；TVC 与开裂面力矩用 `r × F` 自洽求出 | 物理定律 ENG-RB + RC-07,09,27,29 | `SimEngine`、architecture §3/§5 |
| DD-09 | `FlightLoop` 累加器（maxSubsteps=8、maxFrameDelta=0.1s）+ prev/curr 插值端点规则 + `notifyStateDiscontinuity()`；输入焦点保护与 blur 清键 | ENG-LOOP + t7/t8 合同 | `FlightLoop`、interpolate.ts、inputManager.ts |
| DD-10 | 地形高度与风场放入 `src/shared/` 纯函数由 t3 一次实现，sim 与 env 只读共享，保证空速/AGL/气流可视化同源 | ENG-WIND/TERRAIN + t6 合同 | `terrain.ts`、`wind.ts` |
| DD-11 | 机动目录精确为 M1–M6；元数据放 `MANEUVER_CATALOG` 使 t7 不 import sim；控制器只返回 `ControllerDecision`；进入初态只在初始化边界装载 | CAP-02 + RC-23..29 | `MANEUVER_CATALOG`、`ManeuverController` |
| DD-12 | 环境接收 SimEngine 的大气/风样本与共享采样器；离散云团中心同时驱动实例渲染与入云距离场；Node 测试跳过真实 GL 烘焙并提供纯函数入口 | ENG-SKY/CLOUD + t6 测试约束 | `EnvironmentHandle`、`pure.ts` |
| DD-13 | 三档画质参数集中在 `QUALITY_TIER_SPECS`；自适应 3s 窗口 p75>24ms 降一级、间隔 ≥8s、不自动升档、手动切档关自适应；区分硬件参考机与软件光栅如实记性能 | NFR-002–005 | `QUALITY_TIER_SPECS`、`qualityController.ts` |
| DD-14 | 视觉方向定为「RANGE-02 靶场遥测记录纸台」：Chakra Petch + Sometype Mono + Noto Sans SC（本地包）、深碳/骨白/琥珀/氧化青、铣削切角与示波纸带 | VIS 承诺 + t7 非通用合同 | `visual-direction.md`、`styles/` |
| DD-15 | 无障碍内建：普通按钮组 `aria-pressed`、原生 range 滑杆、模态焦点圈闭、手动遥测播报按钮、唯一无冲突键位表、减少动态固定 chase 与常亮告警 | WCAG 2.2 AA | 需求 §9、contracts §F、VIS §7–8 |
| DD-16 | 对 t1 未直接目视照片的限制做下游补强：t5 交付前/顶/后 3/4 渲染截图并对照附录B；t9/t10 独立视觉核查剪影与穿模 | RC-30 | `docs/evidence/model/`、`model-notes.md`、QA/评审报告 |

---

## 4. 显式仿真假设登记表（`SA-01`–`SA-20`，UI 均以 SIM 标签可见）

### 4.1 不属于 SIM 的真实物理标准（防止混淆）

- **ISA 国际标准大气**（`T0=288.15 K`、`p0=101325 Pa`、`L=0.0065 K/m`、11 km 等温 216.65 K、20–32 km +0.001 K/m 标准层结、`R=287.05287`、`γ=1.4`）：公开标准物理模型，不是 J-36 实测大气，但也不是编造的飞机参数（FR-010 按标准锚点测试）。
- **标准重力 `g0 = 9.80665 m/s²`**、`F=ma`、`M=r×F`、欧拉刚体方程 `I dω/dt + ω×Iω = M` 与四元数运动学：普适物理定律。仿真响应像不像真机取决于下方 `SA-*` 参数。
- **A 级可见拓扑事实**（3 进气道、3 喷口、无尾、每翼 5 站位、外侧开裂面、双轮、P2 并排主轮）：不是 SIM；只有它们的**具体毫米尺寸、曲线角度与内部细节**是 blockout/SIM 近似。

### 4.2 参数假设全表（数值逐字对齐 contracts 常量）

| 假设 ID | 参数路径 | 默认值 | 依据/推导 | 不确定度与 UI 标注 | 关联验证 |
|---|---|---|---|---|---|
| SA-01 | `geometry.wingspanM` | `19.812 m`（65 ft） | S9 商业卫星估计 | 约数；±5–8%（±1.0–1.6 m）是底稿编辑区间非来源误差条；拍摄原型不明 | FR-003, FR-008 |
| SA-02 | `geometry.lengthM` | `18.898 m`（约 62 ft，比值 ~0.954） | S9 卫星估计换算；另有 ≥21.34 与 ~27.74 m 冲突说 | 中低置信、三说最大差 ~47%；尺寸冲突图并列 | FR-003, FR-008 |
| SA-03 | 重心与机腹站位 `cgFromNoseFraction` / `cgHeightAboveGroundM` / `bellyClearanceM` | `0.46` / `2.6 m` / `1.5 m` | blockout 站位估计 | 非测量，影响力臂与地面约束 | `P2_GEOMETRY`、模型 bounds |
| SA-04 | `geometry.referenceAreaM2` / `referenceChordM` | `219 m²` / `11.05 m` | 底稿 §4.2 平面形梯形估算换算；弦长取 S/span | 未测量翼面积/弦长；改展长需同步重算 | flight-model.md、FR-003 |
| SA-05 | `mass.initialMassKg` / `initialFuelKg` / `fuelCapacityKg` | `48,000` / `11,000` / `14,000` kg（干重 37,000 kg） | 初重取底稿 §4.3 分析者猜测 45.36–52.16 t 中值；油量纯 SIM | 分析师猜测非实测 MTOW；耗油率亦为 SIM | `sim-engine.test.ts` |
| SA-06 | `mass.inertiaBodyKgM2`（体轴 X 俯仰/Y 偏航/Z 滚转） | `{x:1650000, y:2100000, z:340000}` kg·m²（按总质量线性缩放） | 回转半径约 5.86 / 6.62 / 2.66 m 估算 | 无质量分布公开数据；对角张量忽略惯性积 | architecture §5.3 |
| SA-07 | 升力参数 `cl0` / `liftSlopePerRad` / `clMax` / `alphaStallRad` / `flatPlateClFactor` | `0.05` / `2.8` / `1.15` / `0.38 rad` / `1.1` | CLmax 在底稿 1.0–1.3 区间；低展弦比 AR≈1.79 对应斜率约 2.6–2.8 | 全非公开气动实测，影响 M3/M4 指标 | `aero-propulsion.test.ts` |
| SA-08 | 阻力参数 `cd0Subsonic` / `cd0Supersonic` / `waveDragMachStart` / `waveDragMachFull` / `inducedDragFactor` / `cdHighAoaFactor` | `0.0135` / `0.0205` / `0.85` / `1.30` / `0.25` / `0.65` | 干净大三角低阻与跨音速波阻/诱导阻力通用量级估算 | 决定 M1 平衡与 M3 掉速幅度；以对照实验证明由力驱动 | FR-020 |
| SA-09 | `cdAirbrakeMax` / `cdGearDown` | `0.095`（按 50° 参考线性缩放）/ `0.025` | 重型机减速板与起落架阻力增量量级估算 | 非实测增量；用开关阻力对照证明非减速脚本 | FR-014, FR-024 |
| SA-10 | 侧力/静稳/阻尼导数（`sideForceBetaSlope` 等 6 项） | `1.4 / -0.35 / 9.0 / 0.42 / 1.8 / 0.06` | 满足恢复力矩与阻尼正确方向的通用无尾参数 | 真实静不稳/增稳配置未知；t4 在 flight-model.md 写归一化公式与阻尼比 | `frames.test.ts` |
| SA-11 | `controlLiftDeltaPerRad` / `controlLeverArmM` / `controlEffectivenessScale` | `0.45` / `4.8 m` / `1.0` | 后缘下偏局部升力增量与重心后力臂近似 | 铰链/面积/分配权重为 SIM 控制律假设 | FR-014, FR-025 |
| SA-12 | 舵面限制与速率、起落架行程时间 | elv/ctr ±25°、sbr 0–55°；速率 90/60/45 °/s；行程 10 s | 底稿 §4.3 ±25/50° 基础上留上限余量；作动速率为通用估计 | 非实测作动速度；避免瞬跳 | `tests/model`、`tests/sim` |
| SA-13 | `dryThrustPerEngineN` / `afterburnerThrustPerEngineN` | `98,000 N` / `132,000 N`（3 台军推 294 kN、加力 396 kN，48t T/W≈0.84） | 落在底稿 §4.3 T/W 0.7–0.9 仿真假设区间 | 发动机型号与真实推力完全未知；与 WS-10C 传闻解耦 | FR-007, FR-020 |
| SA-14 | 慢车/加力门限/时间常数 `idleThrustFraction` / `afterburnerMinThrottle` / `spoolTimeConstantS` | `0.06` / `0.85` / `1.6 s` | 慢车与加力门限、发动机一阶响应通用近似 | 非实测响应特性 | `aero-propulsion.test.ts` |
| SA-15 | 推力衰减与冲压恢复参数（lapse 指数、ram 增益、上下限） | `0.55` / `0.18` / `0.12` / `1.35` | 参数化拟合，使 13km/M1.4 干推约 140.5 kN > 估算阻力 ~113 kN | **直接决定 M1 能否维持的假设**；FR-020 强制推力减半对照 | FR-020 |
| SA-16 | `tsfcDryKgPerNPerS` / `tsfcAbKgPerNPerS` | `2.7e-5` / `6.0e-5 kg/(N·s)` | 通用涡扇干/加力耗油率换算近似 | 非实测油耗，不据此给真实航程公里数（M9 非目标） | fuel-starved 测试 |
| SA-17 | `tvcMaxPitchDeg` / `tvcMaxYawDeg` / `tvcThrustCosLoss` | `15°` / `10°` / `true` | 底稿 §4.3 TVC 占位；推力乘 cos 投影损失 | P2 喷口硬件 A，偏航矢量与全机矢量能力未证实 | FR-013, FR-022 |
| SA-18 | `DEFAULT_WIND_CONFIG` | 东风 10、北风 6 m/s、turbulence 0.15、高度增益 0.35/10km、seed 20251028 | 温和晴空合成风，有界平流正弦阵风 | 合成风非气象预报；seed 是日期数字非编号 | FR-017, FR-029 |
| SA-19 | 程序化地形与云层参数 | 干盐湖标高 40 m、9 km 平地至 14 km 过渡、东侧约 22 km 海岸、海盆 -145 m、山峰约 3.6 km；云带低 1.2–3.5 / 中 4.5–6.5 / 高 9–11 km | 尺度自洽的合成试验场与高空云场 | 非罗布泊真实地理；UI 常驻「程序化地形 · 非真实地理」 | FR-027, FR-028 |
| SA-20 | M1–M6 进入参数与阶段期望时长 | 逐字见 `MANEUVER_CATALOG`（如 M6 y=740 m, z=6500 m, Mach 0.27） | 底稿 §6 示例 + 本模型升力曲线闭合验算（M0.27≈91.1 m/s 对应 α≈8.27°） | 均为仿真初值非实测轨迹；只在初始化边界装载 | FR-018–FR-025 |

---

## 5. 全量 FR / NFR → 实现路径 → 测试/QA 证据 → 最终评审状态（52 项全量覆盖）

本表的实现与测试路径为实际交付时的文件/命令；最终评审状态列链接至 t16 终审与最终报告。评审口径：`PASS` = 该条全部可验证判据通过；`PARTIAL（仅浏览器专属子判据 UNVERIFIED）` = 代码/单测/jsdom/静态证据通过，但真实 WebGL/像素/浏览器 E2E 子判据受沙箱限制尚未实测。

| ID | 优先级 | 要求简述 | 追溯锚点 | 主要实现路径 | 测试/QA 证据与判据（阈值全文见 requirements 对应行） | 验证命令 | 最终评审状态 |
|---|---|---|---|---|---|---|---|
| [FR-001](./requirements.md) | **Must** | 非官方称谓与常驻免责声明 | RC-01 / DD-01 | `TopInstrumentBar.tsx`、`ProvenanceSubbar.tsx`、`SourcesSheet.tsx` | `tests/ui/shell.test.tsx`、`e2e/journeys.spec.ts`（1440/390 `<header>` 含非官方与 P2、中英文免责声明） | `npx vitest run tests/ui`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-002](./requirements.md) | **Must** | 固定 P2 构型（TVC/腹 DSI/并排主起/小空速管） | RC-04,06,07,08,13 / CAP-01 / DD-02 | `src/model/planform.ts`、`airframe/`、`systems/`；contracts（只读） | `tests/model/handles.test.ts`、`geometry.test.ts`（P2 句柄、无切换器）+ E2E 截图 | `npx vitest run tests/model`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-003](./requirements.md) | **Must** | 无尾改型三角/边条与展长比 | RC-03,18 / DD-03 | `src/model/planform.ts` 与机体放样网格 | `tests/model/geometry.test.ts`（width/length 比、禁用部件扫描、翼尖坐标）+ 三视图目检 | `npx vitest run tests/model` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-004](./requirements.md) | **Must** | 每翼 5 站位尾缘面 + 中央段（17 物理面） | RC-09,10 / DD-06 | 模型控制面枢轴模块与 `SURFACE_IDS` | `tests/model/handles.test.ts`、`articulation.test.ts`（17 键、x 升序对称、缝隙与后缘标记） | `npx vitest run tests/model` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-005](./requirements.md) | **Must** | 座舱/双座 HUD/EO-RF/分缝/双轮细节 | RC-08,11,12,14,16 / DD-03 | `src/model/airframe/`、`detail/`、起落架与材质模块 | `tests/model/geometry.test.ts`（6 个 isTire、gearUnit 各 2 轮横向并排、EO/RF）+ 特写截图 | `npx vitest run tests/model` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-006](./requirements.md) | **Must** | 部件 provenance 标签与 Evidence Lens | RC-01,30,31 / DD-07 | `src/model/createAircraft.ts`、`src/ui/InspectionPanel.tsx` | `tests/model/handles.test.ts`（24 键一致、关闭透镜材质复原）；`e2e/inspection.spec.ts` | `npx vitest run tests/model`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-007](./requirements.md) | **Must** | 遥测仅来自 SimEngine 与 SIM 徽标 | RC-19,20 / DD-05 | `src/app/orchestrator.ts`、`ports.ts`（stub）、`src/ui/TelemetryBay.tsx` | `tests/ui/shell.test.tsx`（stub 显 `--`）；E2E（live 读数随仿真变化）；QA 静态扫描 | `npx vitest run tests/ui`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-008](./requirements.md) | **Must** | 尺寸三说冲突 SVG 图 | RC-18 / DD-04 | `src/ui/sheets/SourcesSheet.tsx`（内联 SVG size-conflict） | UI 单测或 E2E（条长比 18.898:21.336:27.737 ±2%，含冲突数值与 ±5%） | `npx vitest run tests/ui`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-009](./requirements.md) | **Should** | 30s 遥测 CSV 导出（Should） | RC-20 / DD-05 | `src/app/telemetryBuffer.ts`（buildTelemetryCsv）与导出按钮 | `tests/ui/telemetry.test.ts`（SIMULATION 注释头、列数与数值一致） | `npx vitest run tests/ui` | PASS（Should；CSV 60 s 文案注记）— [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-010](./requirements.md) | **Must** | ISA 大气 0–20 km 与扩展包线 | ENG-ISA / DD-08 | `src/sim/atmosphere.ts`、`src/sim/index.ts` | `tests/sim/atmosphere.test.ts`（锚点容差、层结边界连续、Sutherland 粘度） | `npx vitest run tests/sim` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-011](./requirements.md) | **Must** | 四元数 6-DOF 固定步积分与惯量耦合 | ENG-RB / DD-08 | `src/sim/SimEngine.ts` 与 RK4 积分器 | `tests/sim/frames.test.ts`、`sim-engine.test.ts`（四元数归一、10k 步有限、力矩方向） | `npx vitest run tests/sim`；`npm run typecheck` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-012](./requirements.md) | **Must** | 统一 ControlInput 物理管线（禁位姿覆写） | t4 约束 / ENG-RB / DD-08 | `src/sim/SimEngine.ts`、`controlAllocation.ts`、`maneuvers/` | 位移积分连续性与控制器无引擎引用测试；QA `tests/qa/` 静态扫描 | `npx vitest run tests/sim`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-013](./requirements.md) | **Must** | P2 TVC 推力矢量、力矩与视觉联动 | RC-07 / SA-17 / DD-08 | `src/sim/propulsion.ts`、`controlAllocation.ts`、模型喷口枢轴 | `tests/sim/aero-propulsion.test.ts`（限制、cos 损失、r×F）与模型喷口枢轴测试 | `npx vitest run tests/sim`；`npx vitest run tests/model` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-014](./requirements.md) | **Must** | 开裂式减速板阻力减速与差动偏航 | RC-09 / SA-09 / DD-08 | `src/sim/aero.ts`、`controlAllocation.ts`、模型控制面枢轴 | 右面大右偏航与对称增阻耗能测试；模型上下叶反向分离测试 | `npx vitest run tests/sim`；`npx vitest run tests/model` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-015](./requirements.md) | **Must** | 起落架收放、共享地形高度与地面约束 | RC-08,29 / ENG-TERRAIN / DD-10 | `src/sim/actuators.ts`、`ground.ts`、`src/shared/terrain.ts`（只读） | `tests/sim/sim-engine.test.ts`（10s 行程、AGL 误差、软接触不穿透）与模型行程测试 | `npx vitest run tests/sim`；`npx vitest run tests/model` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-016](./requirements.md) | **Must** | 辅助手动飞行、暂停冻结与确定性复位 | ENG-RB / DD-09 | `src/sim/guidance.ts`、`SimEngine.ts`、`src/app/inputManager.ts`、`loop.ts` | 回中、暂停 toEqual、reset 复现单测；E2E 键盘 S 响应 | `npx vitest run tests/sim`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-017](./requirements.md) | **Must** | 共享确定性风场与无 Math.random | ENG-WIND / DD-10 | `src/shared/wind.ts`（只读）、sim 空气速度计算、`src/environment/airflow.ts` | 5000 步确定性 toEqual 与 Math.random 抛错 mock；环境风场一致测试 | `npx vitest run tests/sim`；`npx vitest run tests/env` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-018](./requirements.md) | **Must** | M1–M6 目录与精确证据徽标 | RC-23..29 / CAP-02 / DD-11 | `MANEUVER_CATALOG`（shared）与 `src/ui/ManeuverRail.tsx` | `tests/ui/shell.test.tsx`（六卡齐、徽标精确、无 M7）与模块边界测试 | `npx vitest run tests/ui`；`npx vitest run tests/smoke` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-019](./requirements.md) | **Must** | 闭环控制器运行器与阶段/指标状态机 | t4 合同 / DD-11 | `src/sim/maneuvers/runner.ts` 与 M1–M6 控制器 | `tests/sim/maneuvers.test.ts`（六项跑至合法终态、progress 单调、NaN 控制中和、超时） | `npx vitest run tests/sim` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-020](./requirements.md) | **Must** | M1 无加力高空冲刺推力-阻力平衡 | RC-24 / SA-15 / CAP-02 | `src/sim/maneuvers/M1.ts`、`src/sim/propulsion.ts` | `tests/sim/maneuvers.test.ts`（不加力、n≈1、推力减半对照末速显著更低）+ E2E 徽标 | `npx vitest run tests/sim`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-021](./requirements.md) | **Must** | M2 能量跃升与 M3 盘旋衰减现实对照 | RC-25,26 / SA-20 / CAP-02 | `src/sim/maneuvers/M2.ts`、`M3.ts` | `tests/sim/maneuvers.test.ts`（M2 俯仰与过载区间/能量不增；M3 G 上限与速度衰减说明） | `npx vitest run tests/sim` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-022](./requirements.md) | **Must** | M4 P2 TVC what-if 非线性气动与三处标识 | RC-07,27 / SA-17 / CAP-02 | `src/sim/maneuvers/M4.ts`、`aero.ts`、whatif-banner 与摘要 UI | 峰值 AoA ≥20° 与 TVC 作动测试；`e2e/maneuvers.spec.ts` 三处 WHAT-IF | `npx vitest run tests/sim`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-023](./requirements.md) | **Must** | M5 左右滚转反转与横航向耦合 | RC-28 / SA-20 / CAP-02 | `src/sim/maneuvers/M5.ts`、`controlAllocation.ts` | `tests/sim/maneuvers.test.ts`（右滚 ≥+35°、左滚 ≤-35°、阶段 ≥3、位移连续） | `npx vitest run tests/sim` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-024](./requirements.md) | **Must** | M6 开裂面减速进场（唯一 A 级演示） | RC-29 / SA-09,SA-20 / CAP-02 | `src/sim/maneuvers/M6.ts`、`aero.ts`、模型 sbr 枢轴 | 稳定段开角 [25,55]°、AoA [5,16]°、gear≥0.99 与零减速板阻力对照；E2E | `npx vitest run tests/sim`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-025](./requirements.md) | **Must** | 机动开始/暂停/复位/中止改出/接管 | t4 状态机合同 / DD-09,DD-11 | `src/sim/guidance.ts`（Recovery）、`SimEngine.ts`、`src/app/controller.ts` | 改出 30s 收敛测试；`e2e/maneuvers.spec.ts` 按钮序列 | `npx vitest run tests/sim`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-026](./requirements.md) | **Must** | 随高度与太阳变化的天空/光照/PMREM | ENG-SKY / DD-12 | `src/environment/sky.ts`、`lighting.ts`、`pure.ts` | `tests/env/sky-clouds.test.ts`（海拔/太阳/星点响应）与三光照截图、PMREM 有界检查 | `npx vitest run tests/env`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-027](./requirements.md) | **Must** | 共享高度程序化地形/水面/干盐湖与标注 | ENG-TERRAIN / DD-12 | `src/environment/terrainMesh.ts`、`water.ts`、`src/shared/terrain.ts`（只读） | `tests/env/terrain-wind.test.ts`（40m 平地、海域负值、地面采样一致）+ UI 标注检查 | `npx vitest run tests/env`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-028](./requirements.md) | **Must** | 三层云、光照云影与入云白化过渡 | ENG-CLOUD / DD-12 | `src/environment/clouds.ts`、`pure.ts`、`TelemetryBay` scrim 联动 | `tests/env/sky-clouds.test.ts`（云心 >0.5 晴空 <0.1）+ 云上/云内截图目检 | `npx vitest run tests/env`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-029](./requirements.md) | **Must** | 共享风场驱动的相对气流可视化 | ENG-WIND / DD-10 | `src/environment/airflow.ts` 与气流开关 UI | `tests/env/airflow-quality.test.ts`（与 -velocityAirWorldMps 夹角 <5°）+ E2E 开关 | `npx vitest run tests/env`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-030](./requirements.md) | **Must** | 三档画质可测量降级且不中断物理 | DD-13 / QUALITY_TIER_SPECS | 模型与环境 setQuality、`src/app/qualityController.ts` | 三档三角形/绘制/粒子递减单测与 E2E 切档连续性 | `npx vitest run tests/model`；`npx vitest run tests/env`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-031](./requirements.md) | **Must** | 四大体验模式完整与连续切换 | CAP-01,02 / DD-09 | `src/app/controller.ts`、`orchestrator.ts`、`src/ui/TopInstrumentBar.tsx` | `e2e/journeys.spec.ts` 四模式轮转无黑屏、状态一致、进出检视清覆盖 | `npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-032](./requirements.md) | **Must** | 五种相机模式、防撞与键盘微调 | t8 相机合同 / DD-09 | `src/app/cameraRig.ts` 与机位/微调按钮 UI | `e2e/journeys.spec.ts`（C 键循环、aria-pressed、相机防撞、nudge 键盘） | `npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-033](./requirements.md) | **Must** | 检视热点/滑杆/覆盖清理工作流 | RC-05..16 / DD-03,DD-07 | `InspectionPanel.tsx`、`HotspotOverlay.tsx`、模型接口、`mergeInspectionVisual` | 模型作动单测 + controller 测试 + `e2e/inspection.spec.ts` | `npx vitest run tests/model`；`npx vitest run tests/ui`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-034](./requirements.md) | **Must** | 完整实时遥测槽位与三通道示波纸带 | ENG-TELEMETRY / DD-05 | `TelemetryBay.tsx`、`StripChartCanvas.tsx`、`HudOverlay.tsx`、`telemetryBuffer.ts` | 槽位/单位单测与 E2E（Sometype Mono、纸带点数、React ≤20Hz 更新计数） | `npx vitest run tests/ui`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-035](./requirements.md) | **Must** | RANGE-02 视觉系统与字体令牌落地 | DD-14 / VIS §2–§5 | `src/styles/` 令牌与布局 CSS、`@fontsource` 导入 | computed font-family 与禁令字体扫描、非紫渐变检查；双视口截图人工审阅 | `npm run build`；`npx vitest run tests/ui`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-036](./requirements.md) | **Must** | S1–S15 来源抽屉、P1/P2 对照与禁声称守卫 | RC-01..31 多项 / DD-01,DD-04 | `src/ui/sheets/SourcesSheet.tsx` 与 `SOURCE_CITATIONS` | 15 链接 href/rel 一致、WS-10C 同块未证实/传闻单测 + E2E 禁声称文本检查 | `npx vitest run tests/ui`；`npx playwright test` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [FR-037](./requirements.md) | **Must** | 六视口响应式矩阵、无横向溢出与 ≥44px 触控 | WCAG / DD-15 / VIS §5 | `src/styles/responsive.css` 与移动三档抽屉组件 | `e2e/mobile.spec.ts` 与 journeys（六视口无横滚、净空 ≥40%、触控 ≥44px） | `npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-038](./requirements.md) | **Must** | 键盘-only、语义 ARIA、焦点与对比度 | WCAG 2.2 AA / DD-15 | `src/ui/` 语义控件、焦点圈闭、`inputManager.ts` 保护 | `tests/ui/a11y-shell.test.tsx` 与 E2E 纯键盘旅程、focus-visible、live 区检查 | `npx vitest run tests/ui`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-039](./requirements.md) | **Must** | 减少动态全链路（系统媒体查询 + 应用覆盖） | WCAG 2.3 / DD-15 / VIS §7.3 | `store.ts`（reducedMotionEffective）、`orchestrator.ts`、`cameraRig.ts`、CSS | `tests/ui/store.test.tsx` 派生测试 + E2E emulateMedia reduce 下不自动切镜/无位移过渡 | `npx vitest run tests/ui`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-040](./requirements.md) | **Must** | 分阶段加权加载与帧让出进度条 | DD-09 / VIS §8.3 | `orchestrator.ts`（阶段权重与 nextFrame）、`LoadingOverlay.tsx` | 进度单调与 ready=1 单测；E2E role=progressbar 与 aria-valuenow | `npx vitest run tests/ui`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-041](./requirements.md) | **Must** | WebGL 不可用 SVG 降级、上下文与运行错误恢复 | ENG-RESILIENCE / DD-15 | `ErrorOverlay.tsx`、`ErrorBoundary.tsx`、orchestrator contextlost 处理 | `e2e/offline-error.spec.ts`（webgl2 null 仍开来源抽屉、上下文丢失与错误注入恢复） | `npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [FR-042](./requirements.md) | **Must** | 完全离线、零外部请求与无版权图片 | RC-31 / DD-01,DD-12 | 全部 lane（DataTexture/shader 纹理，无网络 Loader）与纯文本外链 | `e2e/offline-error.spec.ts` 外部请求=0；Node 无 DOM 工厂单测；无版权图扫描 | `npx playwright test`；`npx vitest run tests/model`；`npx vitest run tests/env` | PASS（浏览器专属子判据 UNVERIFIED）— [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [NFR-001](./requirements.md) | **Must** | 固定步长与渲染插值跨帧率无关 | ENG-LOOP / DD-09 | `src/app/loop.ts`、`src/shared/interpolate.ts` | `tests/ui/loop.test.ts`（30/60/144 Hz 注入时钟轨迹一致、端点对齐）+ 数学单测 | `npx vitest run tests/ui`；`npx vitest run tests/smoke` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [NFR-002](./requirements.md) | **Must** | 渲染帧预算、实测如实报告与自适应降级 | ENG-PERF / DD-13 | `src/app/qualityController.ts` 与 orchestrator 画质应用 | qualityController 纯逻辑单测 + injectFrameDurations E2E + 实测 FPS 与渲染器字符串记录 | `npx vitest run`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [NFR-003](./requirements.md) | **Must** | 机体三角形/绘制预算与 20 次重建无泄漏 | t5 预算合同 / DD-13 | `src/model/`（共享材质、castShadow 限制）与 dispose Set | 三档预算单测、dispose spy 全覆盖与幂等测试 + 浏览器 20 次 memory 净增 ≤2 | `npx vitest run tests/model`；`npx playwright test` | PASS（浏览器专属子判据 UNVERIFIED）— [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [NFR-004](./requirements.md) | **Must** | 整景绘制/三角形预算与彻底释放清理 | t6/t8 合同 / DD-13 | `src/environment/` 实例化与 LOD、orchestrator dispose 顺序 | `tests/env/dispose.test.ts` 与 E2E `getRenderStats` 预算与重挂载无残留检查 | `npx vitest run tests/env`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [NFR-005](./requirements.md) | **Must** | 物理子步 CPU 预算与 HUD React ≤20 Hz | ENG-PERF / DD-09 | `src/sim/` 快照策略、`src/ui/hooks.ts` 节流订阅 | sim 基准（均值 ≤1.5ms）单测 + E2E 组件渲染计数 ≤115/5s 且纸带增长 | `npx vitest run tests/sim`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [NFR-006](./requirements.md) | **Must** | 启动时间、首屏遮罩与初始 JS 包体预算 | ENG-PERF / DD-14 | 分阶段启动、`index.html` 暗色内联样式、字体 unicode-range | E2E 冷启动时间与构建产物 gzip ≤1.8MB 测量并记录报告 | `npm run build`；`npx playwright test` | PARTIAL — 可验证判据通过；浏览器专属子判据 UNVERIFIED（[t16 终审](./review-report.md) · [final-report](./final-report.md)） |
| [NFR-007](./requirements.md) | **Must** | strict 类型与跨 lane 模块边界 | ENG-MODULES / 架构 §1.2 | 根 `tsconfig.json`、`tests/smoke/module-boundaries.test.ts`、桶文件 | 边界 import 扫描测试 + `npm run typecheck` 零错误 | `npm run typecheck`；`npx vitest run tests/smoke` | PASS — [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [NFR-008](./requirements.md) | **Must** | 本地安全隐私：无上报/eval/远程加载 | RC-31 / 离线无后端目标 | 全部 `src/`（无远程 Loader、无上报、外链 noopener） | 外部请求=0 E2E + eval/new Function 静态扫描 + localStorage 键单测 | `npx playwright test`；`npx vitest run tests/ui` | PASS（浏览器专属子判据 UNVERIFIED）— [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [NFR-009](./requirements.md) | **Should** | 本地偏好持久化容错（Should） | UX 偏好记忆 | `src/app/preferences.ts`（`j36-flight-lab:prefs:v1`） | `tests/ui/preferences.test.ts`（损坏 JSON 容错、读写一致、无免责隐藏键） | `npx vitest run tests/ui` | PASS（Should）— [t16 终审](./review-report.md) · [final-report](./final-report.md) |
| [NFR-010](./requirements.md) | **Should** | 航空术语可聚焦中英说明（Should） | UX 科普清晰度 | `src/ui/` 术语说明按钮组件（focus/click 触发） | 单测或 E2E Tab 聚焦回车显示定义并 Esc 关闭 | `npx vitest run tests/ui`；`npx playwright test` | PASS（Should）— [t16 终审](./review-report.md) · [final-report](./final-report.md) |


### 5.1 最终评审与证据链接（t11 打包）

- [t16 独立评审报告（round 3 · PASS）](./review-report.md) — 49 Must：30 PASS / 19 PARTIAL（仅浏览器子判据）/ 0 FAIL；Should 全部 PASS。
- [最终交付报告](./final-report.md) · [发布说明](./release-notes.md) · [交付索引](./index.md) · [总入口 README](../README.md)
- [QA t9 历史快照](./verification-report.md) — 历史文档；其中旧 D-xx/未决偏差不代表最终打开状态，最终以 t16 与 final-report 为准。
- [集成接线与 RV-01…RV-09 修复记录](./integration-notes.md) · [集成测试结果证据](./evidence/integration/TEST_RESULTS.md) · [浏览器拦截/补拍清单](./evidence/integration/CAPTURE_BLOCKED.md)
- [飞行力学/6-DOF 说明](./flight-model.md) · [模型说明与 12 张 CPU 渲染](./model-notes.md) · [环境说明与分层证据](./environment-notes.md) · [视觉系统](./visual-system.md)
- [12 张 CPU 几何渲染图素材目录](./evidence/model/) · [环境测量证据](./evidence/environment/) · [QA 历史捕获阻塞说明](./evidence/verification/CAPTURE_BLOCKED.md)
- 需求基线：[requirements.md](./requirements.md) · [architecture.md](./architecture.md) · [contracts.md](./contracts.md) · [visual-direction.md](./visual-direction.md)

---

## 6. 研究未决问题与调研限制的系统处理（已决定策略，非阻塞占位）

底稿 §5 的「未决问题」是真实世界尚未公开的信息，工程团队绝不编造答案：

| 研究未决问题 | 系统中确定的处理策略（用户看到什么 / 代码存什么） | 对应需求与契约 |
|---|---|---|
| 官方命名/编号与立项？ | 只写 `J-36（非官方称谓）` 与 `36011` 可能共用说明；不出现官方立项断言 | FR-001, FR-036 |
| 真实尺寸与卫星图原型归属？ | 内部固定自洽米制 19.812/18.898 m 供几何与物理闭合；UI 显示「卫星估计约值、存在冲突」与三说冲突图 | FR-003, FR-008 |
| 发动机型号/推力/为何三发？ | 不写 WS-10C 为事实（提及处标未证实传闻）；推力放 `propulsion` SIM 参数并提供推力对照实验 | FR-007, FR-020, FR-036 |
| 超巡/升限/航程/载弹量实测值？ | 超巡作 M1（C 级预期）仿真检验并由推力阻力决定；不显示「作战半径 XXXX km」或「升限 XX km」事实值；弹舱只闭合轮廓 | FR-020, FR-036、非目标 §4.2 |
| P2 TVC 是否三台全矢量？ | 外观按 A 级建三组 2D 喷口，内部能力在 TVC 部件 `uncertaintyZh` 写明未证实；偏航 ±10° 标简化假设 | FR-013, FR-022、SA-17 |
| 侧弹舱跨原型一致性与开口机构？ | `side-bay-*` 记录 grade 标 `C` 并写明 S7 涂抹疑点；只画闭合低对比轮廓，不做开舱动画 | FR-006, FR-033、`PART_PROVENANCE` |
| 服役/量产/2035 服役/激光武器？ | 来源抽屉禁声称节写明未证实服役、2035 为评估、激光仅展板/CG 猜测（D）；全站不作正面声称 | FR-001, FR-036 |
| 战斗机还是轰炸机？ | 并列展示公开分析观点（S2/S11/S13），副标用中性「P2 公开原型构型重建」 | FR-001, FR-036 |
| t1 未直接目视照片轮廓复核（§1 限制） | DD-16：t5 在 `docs/evidence/model/` 输出前/顶/后 3/4 截图并在 `model-notes.md` 逐项核对附录B；t9 QA 与 t10 reviewer 独立截图目视核对无尾/三进气/三 2D 喷口/5 站位/开裂面/双轮特征；若发现轮廓偏差由 t8/修复轮修正并保留不确定声明 | DD-16、FR-035 视觉验收流程 |

---

## 7. 禁止声称清单 → 可执行防线（底稿 §7.1 逐条对应）

| 底稿禁止声称项 | 代码 / UI / 测试防线 | 验证责任 |
|---|---|---|
| 官方正式编号 | `<header>` 与 `<title>` 带非官方；DOM 禁止肯定句「官方编号为 J-36」 | t7/t8/t9 |
| 官方确认的六代机 | 抽屉解释模糊标签；DOM 禁肯定句「官方确认的第六代」 | t7/t8/t9 |
| 确定是轰炸机或战斗机 | 抽屉并列角色争议；标题用中性记录台与构型名 | t7/reviewer |
| 精确尺寸当事实 | 尺寸文本带「约/估计」；冲突图画三说与误差带 | FR-008 测试 |
| 发动机型号（如 3×WS-10C）当事实 | 参数抽屉只写 SIM kN 不写型号；凡含 WS-10C 的块级祖先同时含未证实与传闻（自动 DOM 测试） | t7/t9 |
| 超巡/速度/升限/航程/MTOW/过载/RCS 当实测 | HUD 标 SIM 遥测；假设抽屉标 SIM 参数；不绑定 RCS 数值显示；结算非包线脚注 | t4/t7/QA |
| 已服役/量产/2035 必服役 | 抽屉写 2035 为评估预测非事实；DOM 禁「J-36 已服役」 | FR-036 E2E |
| 装备激光武器 | 只在「不采信猜测」段说明展板/CG 猜测 D 级；模型无激光武器部件 | t5/reviewer |
| 三机全部已证实矢量 | TVC 部件写「喷口外形可见、内部全矢量未证实」；偏航分量注明简化假设 | PART_PROVENANCE 单测 |
| 所有原型都有 TVC/并排主轮 | 抽屉 P1/P2 只读对照表区分代际差异；模型标 P2 | FR-002, FR-036 |
| 把 CG/AI 增强/涂抹图当证据 | 不打包任何外部照片；来源与 provenance 保留 AI/涂抹提示 | FR-042, FR-036 |
| 混淆沈飞 J-XDS/J-50 | 来源抽屉命名节固定写一句与沈飞双发 J-XDS/J-50 区分 | SourcesSheet 固定文案 + 测试 |
| 把 blockout 或 6-DOF 占位当真数据 | SA-01..SA-20 参数抽屉全带 SIM 标签与 `data-sim="true"`；lane 文档重复声明 | t4/t5/t7 + QA |

---

## 8. 验证命令面、证据目录与后续阶段衔接

### 8.1 命令矩阵（与 architecture §12 及下游任务 verify 完全一致）

| 目的 | 命令 | 通过标准 |
|---|---|---|
| 安装 | `npm ci`（首次 `npm install` 生成锁文件） | exit 0；Node ≥22.12.0、npm ≥10 |
| 开发服务器 | `npm run dev` | `http://127.0.0.1:5173/` 可访问（占用时顺延并打印 URL） |
| 类型检查 | `npm run typecheck`（`tsc --noEmit`） | exit 0，零 TS 错误 |
| 生产构建 | `npm run build`（`tsc --noEmit && vite build`） | exit 0，生成 `dist/`，初始 JS gzip ≤1.8 MB |
| 预览 | `npm run preview` | `http://127.0.0.1:4173/` 可访问 |
| 全量单元测试 | `npm test` 或 `npx vitest run` | 全部 suite 通过 |
| 分 lane 单测（逐字对齐 t4–t7 verify） | `npx vitest run tests/sim`、`npx vitest run tests/model`、`npx vitest run tests/env`、`npx vitest run tests/ui`、`npx vitest run tests/smoke` | 对应目录测试全绿 |
| E2E | 先 `npm run build` 再 `npx playwright test`（或 `npm run test:e2e` 自动先构建） | 桌面与移动项目通过；浏览器二进制下载受阻时用 `J36_BROWSER_CHANNEL=msedge npx playwright test`（Windows Edge）并如实记录 |
| t8 / t9 / t11 verify 原样命令 | `npm run build`、`npx vitest run`、`npx playwright test` | 三条命令按顺序 exit 0 |

### 8.2 各 lane 必须交付的说明文档与证据目录

- t4：`docs/flight-model.md`（方程、符号、积分器、SA 参数 provenance、包线与实测 CPU 基准）。
- t5：`docs/model-notes.md`（证据 vs 推断表、实测三角形/材质/绘制数、三档预算、视觉差距）与 `docs/evidence/model/`（前、顶、后 3/4 及细节截图）。
- t6：`docs/environment-notes.md`（物理近似、程序化来源、三档成本与限制）与 `docs/evidence/environment/`。
- t7：`docs/visual-system.md`（视觉、令牌/字体、组件、响应式、无障碍、端口）与 `docs/evidence/ui-shell/`（1440×900 与 390×844 壳层截图，明确标 SHELL PREVIEW）。
- t8：`docs/integration-notes.md` 与 `docs/evidence/integration/`（巡航、机动、检视、来源与移动端截图，键位与需求 §9.3 一致）。
- t9：`docs/verification-report.md` 与 `docs/evidence/verification/**` 是 t9 历史快照（旧 D-xx 不是最终状态；最终以 t16 review / t11 final report 为准）。
- t10 → t14 → t16：`docs/review-report.md` 独立评审三轮；t16 round 3 final verdict **PASS**。
- t11（frontend-lead 接手）：已刷新本文件 §5 最终状态与 §5.1 链接，并编写 `README.md`、`docs/index.md`、`docs/final-report.md`、`docs/release-notes.md`。

### 8.3 t11 刷新规则

1. t11 不修改 requirements / architecture / contracts（它们在 t11 `outOfScope`）；如确需修契约须由队长另行指定范围。
2. 保持 `FR-001`–`FR-042` 与 `NFR-001`–`NFR-010` 编号不变；新增正式需求必须先进入需求文档再进本表。
3. 只把有实际命令与截图证据支撑的项标为通过；`Should` 未实现要如实说明，不得伪装成 `Must` 完成或自动豁免 `Must`。