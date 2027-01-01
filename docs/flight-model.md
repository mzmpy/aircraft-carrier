# RANGE-02 · 6-DOF 飞行动力学、大气与物理驱动机动系统模型说明

| 项 | 内容 |
|---|---|
| 文档 | `docs/flight-model.md` · flight-dynamics lane（t4）交付 |
| 实现范围 | `src/sim/**`、`tests/sim/**`、本文件 |
| 验证命令 | `npx vitest run tests/sim`（≈4.5 s，6 个测试文件，74 个测试） |
| 参数性质 | **全部气动 / 推进 / 惯量 / 控制律数值都是 SIM 研究假设（research-assumption），不是 J-36 官方数据，也不是其实测性能。** |

> **诚实声明（先读）**：公开资料没有 J-36 的升力曲线、阻力极曲线、惯量、发动机推力、耗油率或飞控律。
> 本文件列出的每一个数字都是为“让通用 6-DOF 物理能闭合且方向正确”而选的仿真占位，登记在
> [traceability.md](./traceability.md) §4 的 `SA-01`–`SA-20`。M1 只是**分析预期 C（未证实）**；M2/M3/M5 是
> **D 级通用仿真推演**；M4 是 **WHAT-IF · P2 TVC 假设（硬件外观 A，行为 D）**；M6 的**用途**有 A 级影像支持
> （放起落架 + 外侧开裂式舵面作减速板），但 30–50° 开度、8–12° 迎角、Mach 0.27、轨迹与所有参数仍是 SIM 假设。
> 本模型不产出、也不得被引用为 J-36 的真实过载、升限、航程、超巡、RCS 或飞控数据。

## 1. 文件地图

| 文件 | 职责 |
|---|---|
| `src/sim/index.ts`、`factory.ts` | 合同桶：仅导出 `createSimEngine`、`sampleISAAtmosphere`（并导出实现类供诊断） |
| `src/sim/atmosphere.ts` | ISA 1976 三层的温度/压强/密度/声速/Sutherland 粘度（纯函数） |
| `src/sim/aero.ts` | 非线性升力/阻力/侧力、静稳、阻尼、交叉耦合、失速后气动、控制面增量、SIM 高迎角抬头凸包 |
| `src/sim/propulsion.ts` | 三发推力目标/加力门限/高度-Mach 衰减/一阶滞后、TVC 矢量与余弦损失、三喷口 `r×F` 力矩、耗油 |
| `src/sim/controlAllocation.ts` | 杆量 → 17 舵面/TVC 目标混控、输入消毒与夹紧、`SAFE_FALLBACK_CONTROL` |
| `src/sim/actuators.ts` | 舵面/TVC 位置与速率限制、起落架行程、作动器公共快照 |
| `src/sim/ground.ts` | 地形/水面高程、AGL、软接触弹簧-阻尼、摩擦、穿透安全底 |
| `src/sim/guidance.ts` | 手动 SAS / 包线保护（只生成杆量）、自动改出控制律、内环 PID/配平辅助 |
| `src/sim/warnings.ts` | 告警阈值与确定性有序告警列表 |
| `src/sim/maneuvers/controllers.ts` | M1–M6 闭环控制器、`ATTRACT` 演出自动驾驶；只读 `ControllerContext`、只返回 `ControlInput` |
| `src/sim/maneuvers/runner.ts` | 运行状态、阶段进度权重、指标、快照克隆等纯函数 |
| `src/sim/SimEngine.ts` | 固定步引擎：状态、RK4、步骤顺序、运行器/状态机、快照、数值保护、静态 API |
| `tests/sim/*.test.ts` | atmosphere / frames / aero-propulsion / sim-engine / maneuvers / performance |

## 2. 单位、坐标系与符号约定

* 内部全部 **SI**：m、kg、s、rad、rad/s、N、N·m、Pa、K；角度字段名带 `Deg` 的为度（`tvcPitchDeg`、`surfacesDeg`）。
* 世界系：`+X` 东、`+Y` 上（海拔 MSL）、`−Z` 北、`+Z` 南；航向 `headingRad` 自北顺时针，`[0, 2π)`。
* 机体系：`+X` 右舷、`+Y` 机背、`−Z` 机头、`+Z` 机尾；右手系。
* 姿态：`orientationWorld` 是 Hamilton 四元数 `(x,y,z,w)`，**把机体系向量旋转到世界系**，始终归一化；`qRotateVec3(q, vBody)` 得世界向量。
  `dq/dt = 0.5·q ⊗ (ωx,ωy,ωz,0)`（体轴角速度右乘）。引擎只用四元数积分，绝不积分欧拉角；显示/控制器反馈用
  `flightEulerFromQuat(q)`，在 ±90° 俯仰时按合同确定性回退 `heading=0, roll=0, pitch=±π/2`，不影响物理。
* 体轴角速度/力矩正方向（architecture §3.3）：

| 分量 | 轴 | 正方向物理效果 | 操纵映射 |
|---|---|---|---|
| `ωx` / `Mx` | `+X` 右翼方向 | 抬头（pitch up） | `ControlInput.pitch>0` 拉杆 → Mx>0、ωx 增大 |
| `ωy` / `My` | `+Y` 机背 | 向左偏航（nose left） | `yaw>0` 右偏航 → My<0、ωy 变负 |
| `ωz` / `Mz` | `+Z` 机尾 | 向左滚（左翼下沉） | `roll>0` 右滚 → Mz<0、ωz 变负 |

* 气动角：`vAirWorld = vGround − wind`；`vAirB = qConj(q) ⊗ vAirWorld`；`u=−vAirB.z` 为前向分量。
  `alphaRad = atan2(−vAirB.y, −vAirB.z)`（V<1 时取 0），`betaRad = asin(clamp(vAirB.x/V,−1,1))`。
  正 α 表示相对来流从机腹方向来（抬头）；正 β 表示来流带右翼→左舷分量（右翼来风）。
* `mach = V / a(h)`；`qBar = ½ρV²`；`loadFactorG = (q·(F_aero + F_thrust + F_ground)，体上轴) / (m·g0)`（**不含重力**；地面支撑计入，停机≈+1）。
* 比机械能 `Es = g0·y + ½V²`（用真空速；能量测试关闭风场，避免风做功干扰）。

## 3. 状态、固定步与 RK4 积分器

连续状态 `y = (p(3), v(3), q(4), ω(3))`；另有作动器实际角（17 面 + 2 TVC + 起落架位置）、油门/加力平滑态
`T_smooth`、`afterburner01`、燃油 `fuelKg`、手动杆 `manualInput`、SAS/控制器内部积分器、运行器状态。
`step(dtS = FIXED_DT_S)` 先验证 `0 < dtS ≤ 0.05 && Number.isFinite`，否则同步抛 `RangeError`；`paused || mode==='inspect'` 直接返回。
应用永远传 `FIXED_DT_S = 1/120 s`；此时 `timeSimS = stepIndex · FIXED_DT_S`（无浮点累加毛刺）。传入非标准 dt 时按 `timeSimS += dt`，仅供测试。

**每步顺序**（`SimEngineImpl.step`）：

1. `captureRollback()` 深拷贝本步前状态；构建步前快照。
2. 选控制源：`mode==='maneuver' && run.status==='running'` → 运行中机动的控制器 `computeCommand(ctx)`（`ctx.state` 是本步前的新快照，控制器**不能**写回物理）；`attract` → 演出控制器；否则手动输入。控制器输出经 `sanitizeControllerControl`：任一核心字段非有限 → 回退 `{pitch:0,roll:0,yaw:0,throttle:0.4,afterburner:0,airbrake:0,gearDown:false}` 并置 `status='failed', abortReason='controller-nonfinite'`，本步结束后 `paused=true`。
3. 手动/改出路径：`recoveryActive` → RecoveryController；否则 ManualAssist（`mode==='maneuver'` 但无运行机动时用中立杆 + 手动油门，保持 SAS）。控制器路径直接使用其输出作为“有效杆量”。
4. 混控 `allocateControl` → `updatePhysicalActuators`（逐面速率限制 90/60 °/s、TVC 45 °/s、位置限制、起落架以 1/10 s 线性行程）。
5. 推进：`computeThrustTarget` → `T_smooth += (T_target − T_smooth)·(1 − e^(−dt/τ))`，`afterburner01` 同式；`computeThrustVector`（实际 TVC 角）、`computeThrustMoment`；计算本步耗油。
6. 用本步开始的质量/惯量、当前作动角、`thrustVector`、`thrustMoment` 做**经典 RK4**（四个阶段各自采样该阶段位置的风、ISA、气动与地面接触）。
7. 地面穿透安全底（见 §7）与触地 sink clamp；四元数归一化并保持与上一步同半球（`dot4<0` 取反）。
8. 数值保护：若新状态任一连续量非有限，或 `|ω_axis| > 6 rad/s` 连续超过 30 步（>0.25 s），**回滚到本步之前**（核心状态、作动器、燃油、平滑推力、stepIndex、timeSimS、run 等），`paused=true`，运行中机动置 `failed / 'numerical-guard'`；`guardLatched` 使快照的 warnings 出现 `numerical-guard`，直到下一次 reset/startManeuver。
9. 提交：`core=next`、`stepIndex++`、时间推进、`fuelKg = max(0, fuelKg − flow·dt)`、`refreshForces()` 更新缓存。
10. 若本步开始时是运行中机动：累加阶段时间、用步后快照更新全部指标与平均减速板开度（累计和/样本数）、按权重更新单调 `progress01`；检查 `durationLimitS` 超时、`aglM<15` 硬保护（`aborted / 'envelope-limit'` 并切手动 + 触发改出；起落架已放且下沉率 > −3 m/s 的“合法接地”除外）。
11. 若 `recoveryActive`：累加改出时间；`|α|<10° && |roll|<15°` 或累计 35 s → 交还普通手动 SAS（`run.recoveryActive=false`）。
12. `safetyPause`（controller-nonfinite）时 `paused=true`。

**RK4 细节**（`SimEngineImpl.derivatives` / `integrateRK4`）：

```text
dp/dt = v
dv/dt = [ R(q)·(F_aero_b + F_thrust_b) + F_ground_w ] / m + (0, −g0, 0)
dq/dt = 0.5 · q ⊗ (ωx, ωy, ωz, 0)
dω/dt = I⁻¹ · ( M_aero_b + M_thrust_b − ω × (I·ω) )
```

* 四个 RK4 阶段：k1@y0，k2@y0+dt/2·k1，k3@y0+dt/2·k2，k4@y0+dt·k3；中间阶段四元数先归一化再用于旋转；最终 `q = normalize(q0 + dt/6·(k1+2k2+2k3+k4))`。
* 惯量 `I(m) = max(1000, I_config · m / initialMassKg)`（对角张量，轴：X 俯仰 / Y 偏航 / Z 滚转；**滚转惯量最小**）；`m = dryMass + fuelKg`，`dryMass = initialMassKg − initialFuelKg`。一步内质量取步初值。
* 陀螺项 `ω × (Iω)` 用当前体轴角速度与惯量完整计入（惯性耦合）。
* 引擎**不调用** `Date.now`、`performance.now`、`Math.random`、`eval`（静态测试扫描）；风是 `timeSimS`/位置的解析函数，reset 即相位复位。

## 4. ISA 标准大气（`sampleISAAtmosphere`）

输入先夹紧到 `[-500, 32000] m`（非有限输入按 0 处理），输出夹紧后的 `altitudeM`、`temperatureK`、`pressurePa`、`densityKgM3`、`speedOfSoundMps`、`dynamicViscosityPaS`。

| 层 | 高度 | 温度 | 压强 |
|---|---|---|---|
| 对流层（含 −500 m 向下延拓） | `−500…11000 m` | `T = T0 − L·h`，`L=0.0065 K/m` | `p = p0·(T/T0)^(g0/(R·L))` |
| 等温平流层 | `11000…20000 m` | `T = 216.65 K` | `p = p11·exp(−g0(h−11000)/(R·216.65))` |
| ISA 20–32 km 逆温段 | `20000…32000 m` | `T = 216.65 + 0.001(h−20000)` | `p = p20·(T/216.65)^(−g0/(R·0.001))` |

常数：`g0=9.80665`、`R=287.05287`、`γ=1.4`、`T0=288.15`、`p0=101325`；`p11≈22632.04 Pa`、`p20≈5474.88 Pa`（由公式精确计算）。
`ρ = p/(R·T)`；`a = sqrt(γ·R·T)`；`μ = 1.458e−6·T^1.5/(T+110.4)`（Sutherland）。

测试锚点：0 m `T=288.15, p=101325, ρ≈1.225, a≈340.294, μ≈1.7894e−5`；11 km `T=216.65, p≈22632.04, ρ≈0.363918, a≈295.069`；20 km `T=216.65, p≈5474.88, ρ≈0.088035`；32 km `T≈228.65, p≈868.0, ρ≈0.013225`。跨 11 km / 20 km 取 ±0.1 m 连续；全域压力单调递减、热力学关系逐点一致（测试见 `tests/sim/atmosphere.test.ts`）。

## 5. 气动模型（全部为 SIM 假设）

### 5.1 气动力基向量

设 `v̂=(vx,vy,vz)/V` 为机体系相对气流方向单位向量。
* 阻力方向 `−v̂`；升力方向 `û = normalize(Y − (Y·v̂)v̂)`（机体 +Y 在垂直于来流平面内的投影；α>0 时 `û=(0,cosα,−sinα)` 量级）；
* 侧向基 `ŝ = v̂ × û`（α=β=0 时等于机体 +X）；
* `F_aero_b = L·û − D·v̂ + Y·ŝ + F_control`，其中 `L=qS·CL`、`D=qS·CD`、`Y=qS·CY`，`q=½ρV²`、`S=referenceAreaM2`。

### 5.2 升力曲线 `CL(α)`（`liftCoefficient`）

记 `α_s = alphaStallRad`（默认 0.38 rad ≈ 21.8°）、`a1 = 0.78·α_s`。
* `|α| ≤ a1`：`CL = cl0 + liftSlopePerRad·α`（默认 0.05 + 2.8α）。
* `a1 < |α| ≤ α_s`：`CL = lerp(CL_lin, sign(α)·clMax, smoothstep(a1, α_s, |α|))`，因此在 `α_s` 处连续到达 ±clMax 且斜率为 0（圆滑失速峰）。
* `|α| > α_s`：`CL = lerp(sign(α)·clMax, flatPlateClFactor·sin(2α), smoothstep(0, 0.16, |α|−α_s))` —— 平滑过渡到平板曲线（25–40° 高升力、阻力剧增；>45° 后回落，>90° 反转）。
* 线性段关于零近似奇对称（`CL(α)+CL(−α)=2cl0`）。

### 5.3 阻力 `CD`

```text
CD0(M) = lerp(cd0Subsonic, cd0Supersonic, smoothstep(waveDragMachStart, waveDragMachFull, M))
CD     = CD0(M) + inducedDragFactor·CL² + cdHighAoaFactor·sin²(α)·(1 + 0.25·stallBlend) + cdGearDown·gearPosition + cdAirbrake(侧向分量另算)
```
默认 `CD0: 0.0135→0.0205`（M 0.85→1.30）、`k=0.25`、大迎角项 `0.65·sin²α`、起落架 `0.025·gearPosition`。
`stallBlend = smoothstep(0, 0.16, |α|−α_s)`。

开裂式舵面阻力：左右两侧**各自**按平均张开角 `openSide` 计算 `D_side = qS·cdAirbrakeMax·clamp(openSide/50,0,1.1)`（`cdAirbrakeMax=0.095`），力向量 `(0,0,+D_side)` 施加在 `x=±0.40·b`（SIM）处——由 `r×F` 自动得到偏航力矩 `My=−x·D` 与对称增阻，不手写符号易错的偏航导数。左右对称时总附加阻力等于 `cdAirbrakeMax·qS·(meanAll/50)`。

### 5.4 侧力

`CY = −sideForceBetaSlope·β`（默认 1.4），沿 `ŝ`。正 β（右来风）产生负 X 方向侧力；在 78°+ 大坡度盘旋时该侧力在 **world-up** 有可观分量（模型自洽产生，不是脚本升力）。`α,β` 的 `forceBody` 还含阻力与升力的轴投影，不是单纯的系数乘单位轴。

### 5.5 力矩（机体系，绕 CG，N·m）

记 `qSc=qS·c`、`qSb=qS·b`，`V_eff=max(V,5)`，`x̂=ωx·c/(2V_eff)`、`ŷ=ωy·b/(2V_eff)`、`ẑ=ωz·b/(2V_eff)`：

```text
Mx/(qSc) = Cm(α) − pitchDampingDerivative·(1−0.65·sb)·x̂ + 0.02·sin(2α) + stallBump(α) + 涡流不对称项
           + 控制面增量力矩/(qSc)
My/(qSb) = −yawWeathervaneCmPerRad·β − yawDampingDerivative·(1−0.6·sb)·ŷ − 0.04·ẑ − ...
Mz/(qSb) = −rollDampingDerivative·(1−0.55·sb)·ẑ + 0.03·β − 0.042·δrollDiff_rad + 涡流不对称项
Cm(α)   = [pitchStaticCmAlphaPerRad·(1−0.55·sb) + 0.10·sb]·α  + 0.02·sin(2α) + stallBump(α)
```

| 项 | 默认值 | 含义 / 来源 |
|---|---|---|
| `pitchStaticCmAlphaPerRad` | −0.35 | 附件流静稳定：正 α → 低头 Mx<0（SA-10） |
| `pitchDampingDerivative` | 9.0 | ωx 俯仰阻尼（`x̂=ωx c/(2V)` 归一化，SIM） |
| `rollDampingDerivative` | 0.42 | ωz 滚转阻尼（`ẑ=ωz b/(2V)`） |
| `yawDampingDerivative` | 1.8 | ωy 偏航阻尼 |
| `yawWeathervaneCmPerRad` | 0.06 | 正 β → My<0（机头向右来流） |
| `ROLL_CONTROL_MOMENT_COEFF`（内部） | 0.042 | `Cl = −0.042·δrollDiff(rad)`，满杆稳态滚转率约 1.0–1.3 rad/s |
| `ROLL_DUE_TO_BETA`（内部） | 0.03 | 上反效应：正 β → 右翼抬升（Mz>0） |
| `ADVERSE_YAW_FROM_ROLL_RATE`（内部） | 0.04 | 右滚（ωz<0）→ 左偏航（My>0） |
| `STALL_PITCH_UP_COEFF` | 0.10·sb | 失速后剩余低头斜率 `−0.35·0.45+0.10=−0.0575`（SIM 弱稳定） |
| `STALL_STATIC_STABILITY_REDUCTION` / 阻尼降幅 | 0.55 / 0.65,0.55,0.60 | 失速后静稳与俯仰/滚转/偏航阻尼下降 |
| `STALL_APPROACH_PITCH_UP_COEFF` | 0.10 | 0.35–0.75·α_s 起、1.0–1.45·α_s 淡出的 **leading-edge-vortex 抬头凸包**（SIM，仅用于让 M4 的 what-if 能越过 14–22° 抬头势垒） |
| 涡流不对称（仅 sb>0） | `0.010·qSc / 0.006·qSb / 0.007·qSb × sb × sin(2.1t+0.7 / 1.7t+2.1 / 2.9t+4.2)` | 解析、确定性、无 RNG；sb=0 时严格为 0 |

控制面贡献：`δe = mean(elv-l-*, elv-r-*)`（4+4 面），`ΔCL_ctrl = controlEffectivenessScale·controlLiftDeltaPerRad·δe_rad`（默认 0.45/rad），附加升力 `qS·ΔCL_ctrl` 作用于机体系 +Y、力臂 `z=+controlLeverArmM`（4.8 m）→ `Mx = −lever·L_ctrl`。符号验证：拉杆（pitch>0）→ 混控 e0<0 → δe<0（后缘上偏）→ ΔCL<0（向下增量力）→ `Mx>0` 抬头，与 §8.1 一致。
中央 5 段（ctr）与升降副翼一起参与目视/结构混控，但气动控制力矩**只由升降副翼平均偏角**统一建模（SIM 简化；ctr 的气动贡献并入）。

### 5.6 失速/偏离与确定性
* 超过 `α_s` 后升力回落→平板曲线、压差阻力增加、静稳/阻尼下降、出现解析涡流不对称力矩；`pitchTrimStickFromAlpha` 等控制器以同一 `attachedPitchMomentCoefficient` 计算配平前馈。
* 无操纵的大迎角状态不会“奇迹自稳”：阻尼大减 + 不对称力矩 + 可能的抬头凸包；TVC 通道（作动角→推力方向→`r×F`）提供额外抬头/低头力矩。
* 低动压（V→0）时气动力按 q 趋零；真实气动系数仍有定义，`alpha/beta` 在 V<1 m/s 时按合同报 0。

## 6. 推进模型（SIM 三发）

```text
dryTotal = engineCount·dryThrustPerEngineN (3×98 kN = 294 kN)
abTotal  = engineCount·afterburnerThrustPerEngineN (3×132 kN = 396 kN, 默认 T/W≈0.84 @48 t)
dryLever = idle + (1−idle)·throttle
abEff    = fuel>0 && throttle ≥ afterburnerMinThrottle ? clamp(afterburner,0,1) : 0
T_cmd    = (1−abEff)·dryTotal·dryLever + abEff·abTotal
lapse    = clamp( (ρ/ρ0)^0.55 · (1 + 0.18·max(0, M−0.8)), 0.12, 1.35 )
T_target = fuel>0 ? T_cmd·lapse : 0
T_smooth ← T_smooth + (T_target − T_smooth)·(1 − exp(−dt/τ)), τ=1.6 s
```
`throttle01 = clamp(T_smooth / (dryTotal·lapse_now), 0, 1)`（等效干推输出比例；加力时封顶 1）；`afterburner01` 是 `abEff` 经同一滞后。
燃油：`flow = T_smooth·[(1−afterburner01)·2.7e−5 + afterburner01·6.0e−5]` kg/s；`fuel = max(0, fuel − flow·dt)`；`fuel ≤ 0` 时 `abEff=0`、`T_target=0`，发 `fuel-starved`。

TVC：`p=degToRad(tvcPitchDeg)`（±15°）、`y=degToRad(tvcYawDeg)`（±10°，SIM 简化偏航矢量）：
```text
d = ( sin(y)cos(p), sin(p), −cos(p)cos(y) )
cosEff = tvcThrustCosLoss ? cos(p)cos(y) : 1
thrustVectorBodyN = d · T_smooth · cosEff       // |vector| = T_smooth·cosEff
actuators.thrustN = |thrustVectorBodyN|
```
三喷口力作用点 `r_i = (x_i=frac_i·b, y=0.15 m, z=lengthM·(1−cgFrac)−1.0 m)`，每台承受 1/3 推力，`M_thrust = Σ r_i×F_i`（自动产生：负 tvcPitch（尾向下推）→ `Mx>0` 抬头；负 tvcYaw（尾向左推）→ `My<0` 右偏航）。`M_thrust.x = y·Fz − z·Fy`（含 `y·Fz` 小项），`My = z·Fx − x̄·Fz`（x̄=0），`Mz = −y·Fx`。

**闭合验算（默认参数，13 km / M1.4）**：`ρ≈0.2167·ρ0` → `lapse≈0.478` → 干推 3×98 kN×0.478 ≈ **140.5 kN**；`V≈413.1 m/s`、`qS≈4.96 MN`、`CL≈0.095`、`CD≈0.0228` → 阻力 ≈ **113 kN** → 约 +27 kN 正裕度，能小幅加速（实测 60 s 末 430.3 vs 进入 413.1 m/s）。把 `dryThrustPerEngineN` 减半（49 kN/台）后实测 60 s 末 **362.4 m/s**（差 67.9 m/s > 10），证明速度由物理平衡决定而非轨迹脚本。

## 7. 地面约束

* `groundSurfaceM(x,z) = max(sampleTerrainHeightM(x,z,seed), 0)`（与地形网格同一纯函数/seed；干盐湖内恒 40 m）。`aglM = y − groundSurfaceM`。
* 支架净空：`gearPosition>0.95` → `cgHeightAboveGroundM=2.6 m`；否则机腹安全带 `bellyClearanceM=1.5 m`。
* 穿透 `pen = groundY + clearance − y > 0` 时：`a_n = min(6g, K·pen + C·max(0,−vy))`，`K=18 s⁻²`、`C=7 s⁻¹`；`F_ground_w.y = m·a_n`，并加 `μ=0.02·a_n` 的水平滚动摩擦（反向于水平地速，V_h>1e-6 时）。
* **穿透安全底**（补充合同“防止穿地”）：`pen > g0/K ≈ 0.5448 m`（静弹簧下沉量）时，硬把 `y` 夹到 `ground+clearance−pen_max` 并把 `vy<0` 置 0。该值使静止时的弹簧支撑恰为 `mg`（`loadFactorG≈1`），也保证硬着陆瞬时穿透 ≤ 该值（起落架放下时 AGL 最小 ≈2.055 m）。
* 近触地：`0 < pen ≤ 0.05 m` 且 `vy < −0.5` 时把 `vy` 夹到 `−0.5 m/s`。
* 地面力计入 `loadFactorG` 分子（停机 ≈1 g）。

测试：`sim-engine.test.ts` 从 150 m、95 m/s、无动力滑落 60 s → 最小 AGL 2.055 m、末态 AGL≈2.09 m、末态 `|vy|<0.001`、`n≈1.00`、无 NaN。

## 8. 控制分配、作动器、手动 SAS

### 8.1 混控（`allocateControl`，全部夹紧）
```text
e0 = −22·pitch (°)
elv-l-k = clamp((e0 + 14·roll)·W[k], −25, 25),  elv-r-k = clamp((e0 − 14·roll)·W[k], −25, 25), W=[0.7,0.9,1,1]
ctr-j = clamp(e0·0.55, −20, 20)   (5 段)
openRight = clamp(50·airbrake + 20·yaw, 0, 55),  openLeft = clamp(50·airbrake − 20·yaw, 0, 55) → 两侧 sbr up/lo 同值
tvcPitchDeg = clamp(−tvcMaxPitchDeg·pitch, ±15),  tvcYawDeg = clamp(−tvcMaxYawDeg·yaw, ±10)
```
正 pitch=拉杆=抬头 → e0<0（后缘上偏）→ 对称附加升力向下 → Mx>0；正 roll=右滚 → 左翼下偏增升、右翼上偏减升 → Mz<0；正 yaw=右偏航 → 右侧 sbr 开更多、阻力在右 → My<0；tvcPitch 负/ tvcYaw 负按 r×F 得抬头/右偏航。
`sanitizeControllerControl` 对契约字段“缺失/非数/gearDown 非布尔”判 invalid 并回退；有限越界值夹紧。手动 `setManualInput` 只更新有限数值字段（非有限忽略、保留旧值），未知字段忽略。

### 8.2 作动器（`updatePhysicalActuators`）
`elv/ctr` 速率 90 °/s、`sbr` 60 °/s、TVC 45 °/s，每步朝目标最多移动 `rate·dt` 后夹紧到 `SURFACE_DEFLECTION_LIMITS_DEG` / TVC 限制；起落架以 `dt/gearTransitTimeS` 线性 0↔1。初始化（仅 reset/startManeuver/resetManeuver）：舵面直接取初态混控目标（无速率瞬态）、TVC=0、gearPosition=entry.initialGearPosition01（场景 reset 时 gearDown?1:0）。

### 8.3 手动 SAS（`createManualAssistController`，只产出 `ControlInput`）
> 2026-12-31 晚修正（两轮）：① 初版高速“上下摇动”：旧手动 SAS 用固定增益把 n 误差直接乘成杆量（kp 0.32 / kd 0.16，积分 0.08），固定增益在高速段失去阻尼裕度（300 m/s 起步 25 s 内 |ωx| 峰值 ≈20°/s、n∈[−3.37, 5.41]）→ 改为与机动控制器同形的载荷因数→俯仰角速度→杆量级联。② 第二批复现：加力加速到约 **410–420 m/s** 后仍会震动（去风、3000 m 起始、全加力约 125 s 后：V≈419.9 m/s、质量≈45.4 t）。根因是外环“载荷误差→杆量→舵面直接升力”回路增益随 `ρ·V·S/m` 增大，在 420 m/s 附近越过稳定边界，形成周期约 2 s、|ωx| 峰值 ≈5.5°/s、n∈[−1, 3.2] 的俯仰极限环（默认风 turbulence=0.15 时在 V≈417–420 m/s 同样出现）。修复：外环载荷增益随动压/速度调度，使闭环回路增益在全包线保持恒定（见下）。
* `attitudeAssist=true`：
  * 俯仰：`nTarget = 1 + 2.5·pitch`（`|pitch|>0.05`，松杆并把 `h_ref` 更新为当前海拔）；松杆 → `nTarget = 1 + 0.0028(h_ref − h) − 0.038·vy`（`h_ref` 为松杆时的海拔，首次/重置时取当前高度）。级联 `pitchCommandForLoadFactor(state, nTarget, pitchMemory, speedGains, 1/120)`：`speedGains` = `MANUAL_SAS_PITCH_GAINS`（kNPerG 0.2、ωmax 0.6、kOmega 0.5、ki 0.08、iMax 0.6）但外环 `kNPerG_eff = 0.2 / manualSasGainDivisor(state)`；`manualSasGainDivisor(state) = clamp((2·q/V)/160, 1, 8)`（`2q/V = ρV`，kg/(m²·s)；160 为参考值，低于等于它时系数为 1，420 m/s/3 km 时约 2.39）。之后 `ω_cmd = clamp(kNPerG_eff·(nTarget−n_z), ±0.6)`，`ω_err = ω_cmd − ω_x`，用空速调度杆效 `ω_stick = max(0.05, 0.0015·V)` 得 `base = 0.5·ω_err/ω_stick`，条件积分 `ki=0.08` 配平（`iMax 0.6`），杆量 clamp ±1。高度保持增益从 0.0012 / 0.02 提到 0.0028 / 0.038，使低频高度漂移仍能收回（无持续上下摆）。`LOAD_LOOP_GAINS`（kNPerG 0.14、ωmax 0.5、kOmega 1.0、ki 0.2、iMax 0.7）供机动控制器使用，**未被改动**。
  * 滚转：`ωz_cmd = −1.2·roll`（|roll|>0.05）；松杆且 `|roll| ≤ maxBankDeg` → `ωz_cmd = rollRad/2.5`（轻微自动回平）；`effRoll = clamp(−ωz_cmd/1.1 + 0.8(ωz − ωz_cmd), −1, 1)`。
  * 实测（第二轮修正后）：去风 / 默认风(turbulence 0.15)，从 180 m/s 松杆、5 s 后油门 1 + 加力 1 加速 220 s：末速 423 / 422 m/s；120 s 之后（V>415 m/s）最大 |ωx| 0 / 0.27°/s、|ωy| 0 / 0.12°/s、|ωz| 0 / 0.11°/s，过载 1.00–1.00 / 0.88–1.12，高度波动 6.9 / 7.1 m，无垂速/角速度反复换向。配平巡航（去风、4500 m、150/240/340/400/420 m/s、中性杆量 25 s）的瞬态最大 |ωx| 0.60/0.18/0.005/0.06/0.55°/s，8–25 s 段最大 0.27/0.10/0.005/0.03/0.11°/s；过载全程满足测试阈值 minN>0.72、maxN<1.3（150 m/s 起始瞬态最低约 0.78）。高速带杆：去风、3000 m、0.35 杆量 3 s 后松杆 8 s，410/460/500 m/s 起步的最大 |ωx| 1.8/1.8/2.2°/s、最大 n 2.17/2.32/2.31，松杆 6 s 后 |ωx|<0.3°/s 且无换向。
* `attitudeAssist=false`：杆量直通。
* `autoCoordination=true`：`effYaw += clamp(0.35(2.0·β + 0.5·ωy), ±0.5)`（β>0 → 右舵修正；ωy 阻尼）。
* `envelopeProtection=true`：`|α| > 0.85·α_s` 且杆量会让 α 更大 → effPitch=0；`n_z>6.0` 且 effPitch>0 → 0；`n_z<−3.0` 且 effPitch<0 → 0；`V<55 m/s` 且 effPitch>0.15 → 0.15。**只改杆量、不改状态**。
* `setManualSettings` 夹紧 `maxBankDeg∈[5,85]`，布尔量仅接受 boolean。
* 回归测试：`tests/sim/manual-sas.test.ts`（4 项：去风加速到 420 m/s 以上、默认风(0.15) 加速到 420 m/s 以上、150–420 m/s 配平巡航、`manualSasGainDivisor` 调度系数）。其它机动/控制分配/气动/风场公式与 `SimEngine` 状态机均未改。

### 8.4 自动改出（`createRecoveryController`）
`roll = clamp(−1.8·rollRad + 0.35·ωz)`；`α_target=6°`，`pitch = clamp(2.6·errα + I − 0.18·ωx)`（`iMax 0.6`，ki 0.6）；`n_z>5.5` 停拉、`n_z<−2.5` 停推；yaw 协调；`throttle = max(manual.throttle, 0.9)`、AB=0、airbrake=0、gearDown=false（只生成指令）。运行条件与 35 s 超时见 §3 步骤 11。`cancelRecovery()` 立即交还手动 SAS。

### 8.5 高马赫推进 WHAT-IF（最高速度约 M7，2026-12-31 增补）
> **WHAT-IF / SIM 假设**：用户要求“最高速度可以到达 7 马赫”。模型原始冲压/密度失效与 0.0205 高超声速零升阻力在约 M1.9 就推力=阻力，物理上到不了 M7。为演示 M7 包线，在 `DEFAULT_AIRCRAFT_CONFIG.propulsion` 新增**组合循环增推**假设（不是 J-36 公开能力，不是实机数据）：

* 配置字段：`highMachBoostStartMach=1.9`、`highMachBoostFullMach=2.6`、`highMachBoostFadeStartMach=6.85`、`highMachBoostFadeEndMach=7.45`、`highMachThrustMultiplier=8.0`、`highMachTsfcScale=0.2`。
* 推力（`propulsion.ts` 的 `highMachBoostFactor(mach, config)`）：`boost = 1 + (mult−1)·smoothstep(start, full, M)·(1 − smoothstep(fadeStart, fadeEnd, M))`；`computeThrustTarget` 的 `tTargetN = tCommandN · lapseFactor · boost`（`ThrustTargetResult.highMachBoostFactor` 可读）。`M ≤ 1.9` 时 boost 恒为 1，所以所有亚/跨声速行为、M1–M6 机动、TVC/阻力公式、既有测试基线**逐位不变**。
* 耗油（`fuelFlowKgPerS(..., mach=0)`）：增推段按 `1 − (1−highMachTsfcScale)·(boost−1)/(mult−1)` 缩放 TSFC；`SimEngine.step` 传入步初快照的 Mach。低马赫（或省略第 4 参）时系数为 1，与旧公式一致。
* 软上限：增推在 M6.85 之后衰减、M7.45 归 1，配合随 V² 增长的阻力，持续最高速度由推力=阻力自然决定在 **M7.0–7.3**（静风、油门 1、加力 1、松杆）：12 km ≈6.96（从 M7 注入 30 s 后；低于 13 km 阻力更大）、14 km **7.02–7.03**、16 km **7.08–7.09**、18 km 7.12、22 km 7.19、26 km 7.24、30 km 7.27。
* 达到 M7 的实测路径（去风、半自动手动模式、油门 1 + 加力 1）：16000 m 高度、M0.85 起步、松杆保持高度 → M2.0 约 319 s（余油 ≈8,165 kg）→ **首次 M7.0 约 403 s（余油 ≈6,420 kg）**，408 s 达峰值 M7.09，520 s 末 M7.08、余油 ≈1,233 kg；14000 m 同条件 M7.0 约 381 s（余油 ≈5,722 kg）。从低空起飞（键盘 `Shift+S` 小杆量 0.2 或触控摇杆拖到 20%）：1800 m、180 m/s 起步，全加力、pitch 0.20 稳定爬升到 14000 m（约 223 s）后松杆保持高度 → **首次 M7.0 约 554 s（余油 ≈2,867 kg）**，558 s 达 7.03，燃油在约 615 s 耗尽前一直保持 M7 量级。18000 m 从 M0.85 起步因空气稀薄无法维持（会掉速回落），需要先在高速度/更低高度进入。
* 控制稳定性：§8.3 的动压调度让外环回路增益在 M7 仍保持 ≈0.3–0.5（不发散）。注入 M7.0 保持 30 s（去风，手动 SAS 松杆）：16 km 晚段 |ωx|≤0.13°/s、n 0.25–4.52（初始配平瞬态）；22/26/30 km 晚段 |ωx|≤0.04°/s、n 分别 0.76–2.32 / 0.90–1.51 / 0.84–1.07；三轴无持续振荡（|ωy|、|ωz|≈0）。M7.3 注入同理（22–30 km n 0.66–2.63）。M7 下 0.15 杆量 2 s 后松杆（14/16/22 km）：最大 |ωx| 2.1–2.9°/s，松杆 4 s 后 <0.4°/s，无抖振换向。
* 告警/包线：`WARNING_THRESHOLDS.machHigh` 从 2.2 改为 **7.0**（`mach-high` 提示“马赫数超过仿真包线”仅在 M>7.0 时出现）；高度上限仍 20 km（`altitude-ceiling`），M7 正常在 14–17 km 内达成，无需改高度包线。ISA 仍为 −500–32000 m。
* 已知局限（如实）：① 无高超声速气动加热/热结构/进气道畸变/发动机热管理模型；② `cd0` 在 M1.3 以上保持常数 0.0205，升力线斜率/控制效率不随马赫衰减；③ 增推为经验参数（非任何真实发动机循环模型），只是为了可重复地演示 M7 包线的 WHAT-IF；④ 默认场景仍从 3000 m 起飞，爬到 15 km 左右并保持全加力是玩家手动步骤，低空加速仍受原始包线限制（M1.28 @ 3 km）；⑤ 3 km 起飞路径在爬升阶段会有失速/迎角告警，是手动机动导致的，不是 SAS 振荡。
* 回归测试：`tests/sim/high-mach.test.ts`（4 项：增推仅作用于 M>1.9 且 M7.45 归 1、16 km 满加力加速到 ≥M7.0 且高度/俯仰稳定并有余油、注入 M7 在 16–30 km 保持无三轴振荡、`mach-high` 门限 7.0）。

## 9. 机动运行器与控制器

### 9.1 生命周期与状态
| 调用 | 行为 |
|---|---|
| `startManeuver(id, {resetToEntry?=true})` | 默认装载 `MANEUVER_CATALOG[id].entry`（位置、Euler 姿态、`V=mach·a(h)` 水平空速 + 风、gear=initialGearPosition01、油门/加力/减速板初值、油=initialFuelKg）；`time=step=0`、`mode='maneuver'`、`paused=false`、`status='running'`、phase 0、progress 0、指标基准=初态。`resetToEntry=false` 不放置位置/姿态/速度，只清零时钟与运行器。 |
| `resetManeuver(id)` | 装载 entry；`time=step=0`、`mode='maneuver'`、`paused=true`、`status='idle'`、`phaseIndex=-1`、`phaseCount=phases.length`、`progress=0`、指标=基准（ready preview）。 |
| `abortManeuver({recover?=true})` | `status='aborted'`、`abortReason='user-abort'`、`mode='manual'`、`paused=false`；recover → `recoveryActive=true`（`recoveryElapsedS=0`、`run.recoveryActive=true`）；物理状态连续保持。 |
| `setMode('manual')`（机动运行/暂停时） | `status='aborted'`、`abortReason='manual-takeover'`，状态连续；去 attract/其它模式用 `'mode-changed'`；`inspect` 会 `paused=true`。 |
| `setManualInput`（机动 running/paused 时） | 若 patch 中 pitch / roll / yaw 任一绝对值 > 0.05 → 同手动接管（`mode='manual'`、`aborted/manual-takeover`、解除暂停）；仅油门/加力/减速板/起落架不切模式。 |
| `setPaused(true/false)` | 顶层 paused 同步映射 `run.status` running↔paused。 |
| `reset(init?)` | 合并 `DEFAULT_SCENARIO_INIT` 与 init；`mode='attract'`、`paused=false`、时钟/燃油/作动器/指标/运行器复位；控制器与 SAS 内存清零；保留手动辅助设置。 |

`ControllerDecision`：`nextPhaseId` 只在对应 **更后** 阶段时生效（清 `phaseElapsedS=0`、更新 phaseId/label）；`completed` → `status='completed'`、`progress01=1`；`failedReason` → `status='failed'`。无效/非有限决策见 §3。

### 9.2 进度与指标
* 权重 `w_i = expectedDurationS_i / Σ`；原始比例 `= Σ_{j<i} w_j + min(1, phaseElapsed_i/expected_i)·w_i`；引擎逐固定步维护历史最大值 `progress01 = max(历史, 原始)`；`completed` 强制 1；`phaseIndex=-1` 时 0。
* `ManeuverMetrics` 每步由**步后快照**更新：`elapsedS=timeSimS`、`phaseElapsedS`、`max/minNormalG`、`maxAbsAoaDeg`、`maxAbsBetaDeg`、俯仰 min/max、高度 min/max、空速 entry/current/min/max、Mach entry/current、`maxAirbrakeDeg`（4 片 sbr 均值的历史最大）、`meanAirbrakeDeg`（episode 内逐步累计均值）、`specificEnergyJPerKg`、`deltaSpecificEnergyJPerKg = Es − Es_entry`、`currentTurnRadiusM = v_h² / max(|headingRate|,1e-3)`（封顶 999999；`headingRate = −(q·ω)_y`）。初始基准由 entry 快照填入。

### 9.3 各机动控制器（只读 ctx，只返回 ControlInput）
公共：`rollCommandForBank = clamp(kp(bankTarget−roll) + kd·ωz, ±1)`；`yawCommandForCoordination = clamp(gain(2.0β+0.5ωy), ±0.6)`；`aeroLoadFactorCap = 0.92–0.95·clMax·qS/(mg)`；`advanceTimedPhase`：`phaseElapsedS ≥ expectedDurationS` → 下一 phaseId，否则 `completed`。

| 机动 | 控制器策略（全部只通过 `ControlInput`） |
|---|---|
| **M1** | 全程 `throttle=0.95, afterburner=0, airbrake=0, gear=false`；`nTarget=clamp(1 + 0.0012(13000−alt) − 0.025·vy, 0.45, 1.8)` → 载荷环；bank=0 滚转保持；yaw 协调。三阶段 15/60/20 s。 |
| **M2** | 全程 `throttle=1, afterburner=1`。entry-trim(10 s)：载荷环 n→1 但**下压杆量 ≥ −0.1**（避免大负杆瞬时增大尾翼升力导致 >4.5 g 的初始峰值）；pull-up(18 s)：`nTarget=clamp(cosθ + 4.0(42°−θ), 0.15, 3.7)`；zoom-climb(25 s)：`nTarget=clamp(cosθ + 1.4(42°−θ), 0.15, 1.8)`（让重力把速度换成高度）；recovery(25 s)：`nTarget=clamp(cosθ + 1.15(3°−θ), 0.35, 2.2)`。 |
| **M3** | 全程 `throttle=1, afterburner=1`。bank=83°（entry/sustained）；`altTrim=clamp(0.0015(6000−alt)−0.03·vy, −0.9, 1.6)`；entry-bank n 随 bank 从 1 升到 ~4.9；sustained `nTarget=clamp(4.9+altTrim, 0.8, 5.4)` 并受 `aeroLoadFactorCap` 限制；unwind bank=0、n→~1.25。俯仰：`pitchTrimStickFromAlpha(α) + 0.22(nTarget−n_z) + I − 0.1ωx`，`İ=0.04(nTarget−n_z)` 夹 ±0.45；`α>0.85α_s` 时 alpha guard 减杆；`n_z>5.3` 时 `pitch ≤ clamp((5.75−n_z)·2, −0.5, 1)`。 |
| **M4** | entry-trim(10 s) 与 pitch-break 前 13 s：**减能准备** `throttle 0.15/0`、`airbrake=1`（50°）、n≈1 高度保持，把空速从 208 降到 ~110 m/s；pitch-break 后 9 s：`throttle=1, AB=1, airbrake=0`，α 目标 10→27°（2.5 s 斜坡）；high-aoa-hold(18 s)：α 目标 27°；tvc-recovery(25 s)：α 目标 27→3°（6 s）、AB 0.5。α 环 `kp=2.8, ki=0.15, kd=0.22`；`n_z>5.9` 减/反杆；俯仰姿态治理：`θ>62°` 时以 `1.2°/°` 降低 α 需求（下限 8°），避免越过 90°；bank=0。 |
| **M5** | `throttle=0.85, AB=0`；阶段 bank 目标 `+60° / −60° / 0°`；`nTarget=clamp(1/cos(roll) + 0.0008(6500−alt) − 0.012·vy, 0.2, 2.4)`（受 aeroCap 限制）；bank 环、载荷环、yaw 协调。 |
| **M6** | gearDown=true；airbrake：setup `0.72·ramp(t/5)`，stabilized-decel `0.8`（40°），aimpoint `0.75`；速度保持 `throttle=clamp(0.66 + 0.035(90−V), 0.2, 0.98)`；**航迹保持**用载荷环：`nTarget=clamp(1 + 0.035(−1.5−vy), 0.5, 2.0)` 且 ≤ `0.9·aeroCap` —— 约 −1.5 m/s 浅下滑，在 90 m/s 与 40° 开裂面 + 起落架阻力下自然配平于约 10° 迎角（不是直接 α 指令）。 |
| **Attract** | 以原点为中心 R=4500 m 的缓坡圆（航向误差 → bank 目标 ≤25°），高度目标 1800 m，速度目标 200 m/s；载荷/滚转/协调环同上；`throttle=clamp(0.72+1.1(200−V)/200, 0.2, 1.0)`。`ctx.phase` 用内部伪阶段 `attract-cruise`；`run.maneuverId` 保持 null。 |

输入量说明：`advanceTimedPhase` 只用时间触发，不对应任何位置/姿态脚本。控制器文件经静态测试确认没有任何 `positionWorldM/orientationWorld/velocityWorldMps` 赋值，也不 import 引擎。

## 10. 告警与包线阈值（`computeWarnings`）

| code | 触发（SIM 阈值） | severity | value / limit 单位 |
|---|---|---|---|
| `alpha-high` | `abs(α) > 0.85·α_s`（默认 18.52°） | caution | deg / deg |
| `alpha-stall` | `abs(α) > α_s` | warning | deg / deg |
| `beta-high` | `abs(β) > 15°` | caution | deg / deg |
| `g-pos-limit` | `n_z > 6.0` | caution | g / g |
| `g-neg-limit` | `n_z < −3.0` | caution | g / g |
| `mach-high` | `M > 7.0`（仿真建议上限；M>M7 来自 §8.5 高马赫增推 WHAT-IF 的软上限） | caution | – |
| `altitude-floor` | `AGL < 150 m` | caution | m / m |
| `altitude-ceiling` | `altitudeMSL > 20000 m` | caution | m / m |
| `fuel-low` | `fuel < 0.15·fuelCapacityKg` | caution | kg / kg |
| `fuel-starved` | `fuel ≤ 0` | warning | kg / 0 |
| `gear-speed-high` | `gearPosition>0.05 && V>140 m/s` | warning | m/s / m/s |
| `gear-not-down` | `gearPosition<0.95 && AGL<80 m` | caution | m / m |
| `afterburner-gate` | 指令 `afterburner>0.05` 且 `throttle<0.85`（最近一次指令） | info | throttle / gate |
| `numerical-guard` | 数值保护锁存 `guardLatched` | warning | 0 / 0 |

`warnings` 每快照按上表顺序重建（`readonly LimitWarning[]`）。包线并非硬性“不可越过”：告警为提示；保护只作用于手动 SAS 杆量；机动控制器各自有 G/α 限制与姿态治理。硬性 safety：`agl<15 m` 的机动中止/改出、`durationLimitS` 超时、数值保护。

**包线（本模型可用域，SIM 约定）**：ISA `[-500, 32000] m`；初始场景 0–20 km 之外仍有 32 km ISA 扩展；速度建议 `M ≤ 7.0`（M7 由 §8.5 的 WHAT-IF 组合循环增推实现；M≤1.9 段与旧模型逐位一致）；过载提示 ±6/−3 g；任何越界都产生确定性的告警或保护，而不是静默。

## 11. 参数来源与不确定度

* 几何/质量/惯量/气动/推进/控制律数值**全部来自 shared 合同 `DEFAULT_AIRCRAFT_CONFIG` 与 `P2_GEOMETRY`**，逐项登记在 [traceability.md](./traceability.md) `SA-01`–`SA-20`；本 lane 没有另立官方数据。
* 各量级的不确定度（编辑判断，仅供理解敏感性，不是统计置信区间）：气动导数 / CLmax / 失速 α / 诱导阻力因子 **±30–60%**；推力与油耗 **±30–50%**；惯量 **±30%**；作动速率与 TVC 权限 **±50%**。M1 的能否“维持”完全取决于推力衰减/波阻假设（已用推力减半对照证明物理敏感）；M3 的过载与能量衰减强烈依赖 `clMax`、`cd0Supersonic`、`inducedDragFactor`；M4 的大迎角行为依赖 `STALL_APPROACH_PITCH_UP_COEFF` 等 SIM 凸包参数，是 **what-if** 而非预测。
* 内部未进 config 的 SIM 常数（`aero.ts` / `guidance.ts` / `ground.ts` / `warnings.ts` 顶部导出，便于审计）：`ROLL_CONTROL_MOMENT_COEFF=0.042`、`ROLL_DUE_TO_BETA=0.03`、`ADVERSE_YAW_FROM_ROLL_RATE=0.04`、`STALL_PITCH_UP_COEFF=0.10`、`STALL_APPROACH_PITCH_UP_COEFF=0.10`、`STALL_*_REDUCTION`（0.55/0.65/0.55/0.60）、`POST_STALL_BLEND_RAD=0.16`、`ATTACHED_ROUNDOFF_FRACTION=0.78`、`SBR_DRAG_X_FRACTION=0.40`、`LOAD_LOOP_GAINS`、`MANUAL_ASSIST_GAINS`、`RECOVERY_GAINS`、`WARNING_THRESHOLDS`、`GROUND_*`、`MAX_GROUND_PENETRATION_M=g0/K`。这些常数是为让闭环稳定、方向正确并能量化而做的工程选择，不是公开测量。
* 数值修约/单位换算风险：`ISA_RHO0` 由合同固定 1.225（与 p0/(R T0)=1.2250 一致）；`g0` 用 9.80665。

## 12. 测试与实测结果

### 12.1 运行命令与覆盖
`npx vitest run tests/sim` → **8 files / 82 tests passed**（本机，2026-12-31 更新；含新增 `manual-sas.test.ts` 4 项与 `high-mach.test.ts` 4 项）。

| 测试文件 | 主要断言 |
|---|---|
| `atmosphere.test.ts` (5) | 4 个锚点、Sutherland、0–32 km 单调/热力学一致、−500/32000 夹紧与非有限输入、11/20 km ±0.1 m 连续 |
| `frames.test.ts` (7) | 四元数方向/往返、10,000 步连续杆量下单位四元数与有限、±90° 俯仰无奇异、姿态角速度符号、载荷因子约定 |
| `aero-propulsion.test.ts` (14) | 升/阻/Mach/β/静稳/阻尼/控制面/失速后凸包方向与量级、TVC 解析式/cos 损失/r×F、加力门限、耗油/停车、作动器速率耦合 |
| `sim-engine.test.ts` (27) | 配置深度合并/冻结/P2 校验、风合并/seed、快照隔离、dt 校验/暂停冻结、inspect、5,000 步确定性、任意帧分块一致、reset 可重现、`Math.random` 禁用、无动力滑翔能量不增、着陆不穿地、起落架 10 s、SAS/包线/改出、生命周期/接管、静态扫描（无 RNG/时钟、控制器不写状态、只 import shared+sim） |
| `maneuvers.test.ts` (19) | M1–M6 全部完成、进度单调、各阶段访问、M1 无加力/n≈1/推力减半对照、M2 俯仰与 G 区间、M3 G 上限与速度衰减/诱导阻力、M4 AoA/TVC/姿态、M5 ±滚转/侧滑、M6 减速段窗口/减速板对照、生命周期/接管/恢复/确定性/消毒器 |
| `performance.test.ts` (2) | NFR-005 步耗时上界（热身 500 步、测量 2,000 步）；长时运行与 reset 后状态清洁 |
| `manual-sas.test.ts` (4) | 去风/默认风(0.15) 从 180 m/s 加速到 420 m/s 以上的中性杆量稳定性、150–420 m/s 配平巡航、`manualSasGainDivisor` 动压调度系数 |
| `high-mach.test.ts` (4) | 高马赫 WHAT-IF 增推窗口与燃油缩放、16 km 满加力加速到 M7+ 且高度/俯仰稳定并有余油、注入 M7 保持 16–30 km 无振荡、`mach-high` 门限 7.0 |

### 12.2 实测机动结果（`runManeuver`，风关闭；默认 48 t/11 t 燃油）

| 机动 | 耗时 s | 状态 | max n_z (g) | min n_z | max abs α (°) | max abs β (°) | max θ (°) | 滚转范围 (°) | max TVC (°) | 最小 AGL m | 末空速 / 进入 (m/s) | 高度变化 m | ΔEs J/kg |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| M1 | 95.01 | completed | 1.067 | 0.299 | 1.28 | 0 | 1.57 | 0…0 | 2.19 | 12735 | 437.7 / 413.1 (M 1.400→1.483) | 13000→13004 | +10515 |
| M2 | 78.01 | completed | 4.285 (t≈0.03 s 入口) | −0.216 | 5.85 | 0 | 37.82 | 0…0 | 9.02 | 7960 | 231.5 / 338.9 (M 1.10→0.784) | 8000→16523 | +52956 |
| M3 | 77.01 | completed | 4.918 | 0.724 | 17.57 | 4.40 | 6.90 | 0…82.42 | 13.39 | 5148 | 235.1 / 278.5（sustained 末 **146.4**；min 145.0） | 6000→5280（max 6089） | −18185 |
| M4 | 75.01 | completed | 2.124 | 0.289 | 29.80 | 0.53 | 62.94 | −1.20…1.06 | 9.39 | 3961 | 231.6 / 208.3（min 46.7） | 5000→4001（max 5362） | −4688 |
| M5 | 48.01 | completed | 1.802 | 0.730 | 2.09 | 1.85 | 3.47 | −59.37…+59.26 | 3.46 | 6417 | 330.8 / 282.9 (M 0.90→1.056) | 6500→6766 | +17311 |
| M6 | 100.01 | completed | 1.036 | 0.246 | 10.37 | 0 | 8.75 | 0…0 | 8.78 | 258 | 85.4 / 91.1 (M 0.27→0.252) | 740→298 | −4844 |

* M1：`|n_z−1|<0.35` 的前 60 s 占比 **99.6%**；`afterburner` 指令全程为 0、`afterburner01` max = 0；干推减半对照 60 s 末 **362.4 vs 430.3 m/s**（差 67.9）。
* M2：`phases` 4/4；高度从 8000 升到 16523 m（平均高度高于入口）；峰值俯仰 **37.82°** ≥ 32°；min n_z −0.216（recovery 的轻微负过载，仍 > −1）。
* M3：sustained-pull 末空速 **146.4 m/s**（< 278.5 − 20）；最小空速 145.0；最大坡度 82.4°；G 全程 ≤ 4.918（远低于 7.2 硬上界）；能量 −18.2 kJ/kg。
* M4：`max|α| = 29.8°` ≥ 20；`max|tvcPitchDeg| = 9.39°` ≥ 3；姿态治理使一直接近“拉杆过顶”，峰值俯仰 62.94°、滚转最大 1.2°。
* M5：右滚 max +59.26°、左滚 min −59.37°（目标 ±60°）；3 个阶段全部访问；`max|β| = 1.85°`（<35°）。
* M6：`stabilized-decel` 窗口 5,400 个固定步样本全部在带内——平均开裂面 **40.0°**（[25,55]）、平均 AoA **10.29°**（[5,16]）、最小 `gearPosition = 1`；全程最小 AGL 257.7 m。减速板对照 15 s：关 → 130.9 m/s，开 → 65.6 m/s，比动能差 ≈ **6,416 J/kg**（≥400），空速差 65.3 m/s（≥3）。
* **接管/改出**：M4 拉到 α>24° 后 `abortManeuver({recover:true})`，30 s 后 `|α|<12°`、`|roll|<25°`、位移连续（每步 ≤ v·dt·1.2+0.05），`recoveryActive` 变为 false；从 reset(pitch 30°, roll 75°) 的 30 s 改出同样满足。M6 生命周期（开始→暂停→继续→复位→开始→中止改出）通过。
* **确定性**：同种子/同输入 5,000 步 `toEqual`；帧分块 [1,3,2,5,1,4,8,2,6,1] 与一次性 1,200 步 `toEqual`；M4 整段重跑 `finalState` 与 `run` `toEqual`；reset 后 3 s 与全新引擎 `toEqual`。
* **性能**（NFR-005，本机 Node 22 / Vitest threads）：热身 500 步后测 2,000 步 → 平均 **0.0519 ms/步**、中位 **0.0468 ms**、p95 0.1029 ms（硬上限均值 ≤1.5 ms）。

## 13. 局限与非目标（如实列出）

1. **不是 J-36 的经证实模型**：全部参数是假定的；结果只说明“在这组假设下物理如何演化”，不能用于真实性能推断、宣传或作战评估。M1 的 Mach 维持、M3 的过载衰减、M4 的大迎角可控性都可在改参数后改变。
2. **气动简化**：无粘/可压 CFD 的替代极曲线；无马赫数对升力线/失速 α 的影响（只对 CD0 做波阻平滑）；无雷诺数相关项（ISA 只给粘度）；无上反/方向舵交叉导数的严格风洞拟合；无发动机安装干扰、进气畸变；无气动弹性/颤振。
3. **M4 的抬头凸包（`STALL_APPROACH_PITCH_UP_COEFF=0.10`）是为了让 post-stall what-if 在模型内可演示而设计的 SIM 非线性项**——真实无尾布局的高迎角俯仰力矩可能完全相反（低头/上仰）且无法由公开证据判定。
4. **仿真假设的操纵面简化**：中央 5 段不单独产生气动力矩；开裂式上下叶各半、共用开度；无铰链力矩/伺服饱和等；偏航主要靠开裂面差动阻力，偏航 TVC ±10° 是简化假设且未必真实存在。
5. **推进**：三发恒为同油门/同加力（无单发失效/不对称）；TVC 三喷口同向、无独立的俯仰/偏航作动结构；油门/加力滞后是一阶线性；耗油不随 Mach/高度细节变化；没有进气畸变/熄火/再点火状态机。
6. **刚体与积分**：固定步 RK4（1/120 s），一步内质量/惯量冻结；无地球自转/科里奥利/曲率（局部切平面近似，≤30 km 与几十分钟尺度下影响很小）；无结构与弹性模态；无起落架支柱动态（地面仅点弹簧-阻尼）；地面摩擦是等向小摩擦，不含侧偏/刹车方向控制。
7. **风**：共享风场是解析、有界的合成风（非气象预报）：只影响相对气流与气动力，环境示踪与引擎读同一函数。能量“不增”结论只在 wind.enabled=false 下成立（风可对飞机做功）。
8. **数值保护**：`|ω|>6 rad/s` 持续超过 30 步或任意非有限即回滚本步、暂停并失败当前机动；回滚覆盖连续状态/作动器/燃油/运行器，不覆盖控制器内部积分器（它们下一步会继续收敛）。`guardLatched` 告警直到 reset/startManeuver。
9. **控制器**：增益与限幅是 SIM 控制律假设，不是任何实机飞控软件；M3 的峰值 G 受能量与安全限幅共同约束（实测 4.92 g）；M2 峰值 G 4.285 出现在入口瞬时（进入时 α=5° 的 4.22 g），随后调节到约 1 g；M6 的 −1.5 m/s 航迹目标与 90 m/s 速度保持是仿真选择；M1 的 13 km/M1.4 仅是示例而非证据。
10. **状态机覆盖范围**：`timeout` 与 `envelope-limit` 的保护代码已实现（`run.metrics.elapsedS ≥ durationLimitS`；`aglM<15 m` 且非合法接地；数值保护），正常 M1–M6 运行在超时前自然完成，故未在测试中人为触发 `timeout`。`controller-nonfinite` 路径由消毒器纯函数测试覆盖（引擎在非有限决策时会使用安全回退杆并暂停）。
11. **显示相关的派生量**：`headingRad/pitchRad/rollRad` 仅用于显示/控制反馈，可能在高俯仰有欧拉角翻转（M4 已用姿态治理避免）；物理姿态始终是四元数。
12. **触地安全底**使静止穿入为 `g0/K≈0.545 m`（相对支架净空），故起落架放下着陆后 AGL≈2.06 m 而不是 2.6 m；这是为了让静止法向力≈mg（n_z≈1）并满足“不穿地”的权衡。

## 14. 需求追溯（本 lane）

| 需求 | 实现位置 | 测试 |
|---|---|---|
| FR-010 ISA | `atmosphere.ts` | `atmosphere.test.ts` |
| FR-011 6-DOF / 四元数 / RK4 / 陀螺项 | `SimEngine.ts`（`integrateRK4`、`derivatives`） | `frames.test.ts`、`sim-engine.test.ts` |
| FR-012 同一控制管线 / 无状态覆写 | `controlAllocation.ts`、`actuators.ts`、`controllers.ts` | `maneuvers.test.ts`、静态扫描 |
| FR-013 TVC 物理 | `propulsion.ts`、`controlAllocation.ts` | `aero-propulsion.test.ts` |
| FR-014 开裂面物理 | `aero.ts`、`controlAllocation.ts` | `aero-propulsion.test.ts`、`maneuvers.test.ts` |
| FR-015 起落架/地面 | `actuators.ts`、`ground.ts`、`SimEngine.ts` | `sim-engine.test.ts` |
| FR-016 手动 SAS/暂停/reset | `guidance.ts`、`SimEngine.ts` | `sim-engine.test.ts`、`frames.test.ts` |
| FR-017 确定性与风场 | `SimEngine.ts`、`wind.ts`（shared） | `sim-engine.test.ts`、`maneuvers.test.ts` |
| FR-018 目录 M1–M6 | shared `MANEUVER_CATALOG`（只读使用） | `maneuvers.test.ts` |
| FR-019 闭环/进度/状态机/失败路径 | `maneuvers/controllers.ts`、`runner.ts`、`SimEngine.ts` | `maneuvers.test.ts` |
| FR-020 M1 | `createM1Controller` | `maneuvers.test.ts`（n≈1 99.6%、无加力、推力减半） |
| FR-021 M2/M3 | `createM2Controller`、`createM3Controller` | `maneuvers.test.ts` |
| FR-022 M4 | `createM4Controller`、`aero.ts`（凸包/失速） | `maneuvers.test.ts` |
| FR-023 M5 | `createM5Controller` | `maneuvers.test.ts` |
| FR-024 M6 | `createM6Controller`、`aero.ts`（sbr 阻力） | `maneuvers.test.ts`（窗口 + 对照） |
| FR-025 生命周期/改出 | `SimEngine.ts`、`guidance.ts` | `sim-engine.test.ts`、`maneuvers.test.ts` |
| NFR-001 固定步与渲染帧解耦 | RK4 固定步 + 快照（插值属 t3/t7） | `sim-engine.test.ts` 分块一致 |
| NFR-005 步耗时 | RK4 实现 | `performance.test.ts`（mean ≈0.052 ms） |
| NFR-007 严格类型与边界 | `src/sim/**` 无 `any`、无越界 import | `npm run typecheck`、`tests/smoke/module-boundaries.test.ts` |

*文档结束 · 所有数字为仿真假设或仿真输出（SIM），不得作为 J-36 官方性能引用。*
