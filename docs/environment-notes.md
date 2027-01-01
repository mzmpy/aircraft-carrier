# RANGE-02 环境 lane 说明（t6）— 大气、云系、地形与相对气流

> 适用代码：`src/environment/**`（t6）。测试：`tests/env/**`。预览：`public/env/preview.html`。
> 本文件记录**物理近似、程序化资产来源、画质档位、实测成本与已知限制**。所有"实测"均为 Node 22.20.0 下的 CPU 侧测量或解析式统计；**本沙箱无法启动真实浏览器（见 §9）**，因此没有 GPU 帧时间或浏览器截图。

## 1. 交付物

| 文件 | 作用 |
|---|---|
| `src/environment/index.ts` | 公开桶：`createEnvironment`（冻结合同）+ 纯函数/常量再导出 |
| `src/environment/createEnvironment.ts` | 句柄实现：update / setQuality / getStats / dispose，场景所有权与雾/PMREM 编排 |
| `src/environment/pure.ts` | 无 THREE 的纯函数：`computeSkySample`、`sampleCloudDensityWorld`、云团列表、云影采样、太阳方向、地平线俯角、曲率下沉 |
| `src/environment/uniforms.ts` | 共享 uniform 值对象（一份对象被所有环境材质引用） |
| `src/environment/shaders.ts` | 天空、地形、海面、云、气流、PMREM 环境天空的 GLSL |
| `src/environment/sky.ts` | 天空穹顶、太阳/半球光、方向光阴影相机、节流 PMREM 烘焙 |
| `src/environment/terrain.ts` | 4 圈相机跟随世界网格、裙边、LOD 裁剪、曲率下沉 |
| `src/environment/water.ts` | 海面圆盘（y = 0） |
| `src/environment/clouds.ts` | 分层实例云 billboard（逐帧排序）、CPU 烘焙云影贴图 |
| `src/environment/airflow.ts` | 相对气流示踪条带（共享风场驱动） |
| `tests/env/*.test.ts` | 5 个测试文件，45 项断言（见 §10） |
| `tests/env/preview/**`、`public/env/**` | 可选浏览器预览与打包产物（见 §9） |
| `docs/evidence/environment/**` | 成本测量原始记录、验证限制说明 |

## 2. 公共 API 与合同一致性（docs/contracts.md §E）

```ts
// src/environment/index.ts
export declare function createEnvironment(options: CreateEnvironmentOptions): EnvironmentHandle;
// src/environment/pure.ts
export interface SkySample { zenithHex; horizonHex; hazeDensity; sunLightIntensity;
  sunLightColorHex; hemiIntensity; starVisibility; skyOpticalDepthScale }
export declare function computeSkySample(altitudeM: number, sunElevationDeg: number, quality: QualityTier): SkySample;
export declare function sampleCloudDensityWorld(x: number, y: number, z: number, timeSimS: number, seed: number): number;
```

- 签名**零漂移**：`EnvironmentHandle` 的 `root`、`quality` getter、`update(input)`、`setQuality`、`sampleGroundHeightM`、`getInCloudFactor`、`getStats`、`dispose` 全部按合同实现；`EnvironmentUpdateInput` / `EnvironmentRenderStats` / `EnvironmentFlags` 字段逐项消费/产出。
- `createEnvironment` 把 `root`（`name = 'env-root'`）加入 `scene`；创建前保存 `scene.fog / environment / background`，`dispose()` 原样恢复（即使中途 PMREM 失败、从未改过 `scene.environment` 也一样）。
- `sampleGroundHeightM(x, z)` **直接返回** `sampleTerrainHeightM(x, z, seed)`（同一函数、同一 seed；测试用 `toBe` 断言逐位相等，误差 0）。
- `getStats().terrainIsProceduralLabel` 恒为 `'程序化地形 · 非真实地理'`。
- `update(input)` 是幂等画质检查点：`input.quality !== handle.quality` 时内部执行与 `setQuality` 相同的重建，再用**同一帧 input** 刷新全部缓冲；同档重复 update 不重建地形几何（测试比对几何对象身份）。
- `timeSimS` 回退（sim reset）：`timeSimS < lastTimeSimS` 时重置气流示踪相位到 seed 初值并强制重建云实例；云与气流都按**绝对时间**求值，不累计 elapsed，无 NaN、无卡死。
- `getStats()` 在**创建时**已跑过一次默认 update（相机 420 m、太阳 26°），因此首次外部 update 之前也返回合法数值；返回对象每次新建，外部修改不影响内部状态。
- 无任何网络请求、无外部图片/模型；全部程序化。Node 下传入最小 mock renderer 也可构造与 update（`renderer.getContext` 不存在时跳过 PMREM）。

## 3. 坐标、尺度与确定性

- 世界：+X 东、+Y 上、**−Z 北**；所有送入 Three 的位置 = `worldPos − renderOriginWorldM`（`renderOrigin.y ≡ 0`）。地形环以**世界米制**采样高度，仅把 mesh 位置设为 `snappedCenter − renderOrigin`，因此重定基瞬间顶点在世界系不动。
- 相机渲染位置取 `camera.position`（渲染系）；世界坐标取 `cameraPositionWorldM`。天空穹顶、海面圆盘随相机渲染位置移动；地形、云、气流用世界坐标 + renderOrigin 换算。
- 随机性：**只用** `mulberry32(seed ^ 0x9e3779b9)`（气流初值）与 `hashInt2`（云团、风场、GLSL 外的噪声）；无 `Math.random`、无 `Date.now`。同 seed 同输入序列 → 两次构造的 `getStats()` 深度相等（测试覆盖 4 帧序列）。
- seed 影响：地形高度（共享函数）、云团存在/位置/半径/强度、气流初值。太阳方位固定 `SUN_AZIMUTH_RAD = 0.62 rad`（约 35.5°，从 +X 转向 +Z），只有高度角可调（合同只给 elevation）。

## 4. 天空、光照与大气（`pure.ts` / `sky.ts` / `SKY_FRAGMENT`）

### 4.1 纯函数 `computeSkySample(alt, sunEl, quality)`
输入夹紧：`alt ∈ [0, 32000] m`，`sunEl ∈ [−4, 75]°`（非有限值回退）。`skyOpticalDepthScale = exp(−alt / 8500)`（8.5 km 标高，代表 Rayleigh 柱光学厚度的指数衰减代理）。其余：

| 量 | 公式 / 关键帧 |
|---|---|
| 天顶/地平线色 | 夜（`#050912` / `#0E1726`）→ 暮光（`#1A2547→#0C1730` / `#E58A52→#D8A47C`）→ 白天（`#2A5F9E→#0B2350` / `#B9D3E8→#8FB2D6`），按 `smoothstep(−4,0.5)`、`smoothstep(2,16)` 与 `altF=smoothstep(0,20000,alt)` 混合（高空天顶更深、地平线更冷更淡） |
| 雾霾消光系数 `hazeDensity` | `3.0e-5 · opticalDepth · (1 + 0.3(1−toDay)) · tierHaze`（1/m；low/medium 档 ×1.08/×1.03 用于遮盖远 LOD） |
| 太阳光强 | `(0.04 + 3.0 · smoothstep(−4,18,sunEl)^1.2) · (0.92 + 0.12(1−opticalDepth))` |
| 太阳光色 | `#FFF7EC → #FFB36B`（低日高度变暖），夜间再向 `#8CA0C8` 混 |
| 半球光强 | `0.1 + 0.95·smoothstep(−4,20,sunEl) + 0.1(1−opticalDepth)` |
| 星可见度 | `max(1 − smoothstep(−4,3,sunEl), 0.35·smoothstep(12000,22000,alt)·(1 − 0.6·smoothstep(20,60,sunEl)))` → 海平面白天 0、夜 >0.8、20 km 白天约 0.35（太阳越高越淡） |

### 4.2 天空穹顶 shader（半径 120 km，BackSide，`depthWrite:false`，`renderOrder −100`，`gl_Position.z = w` 固定远平面）
- 视线仰角 `elev` 相对**视地平俯角** `dip = acos(R/(R+h))`（R = 6,371,000 m，真实几何；10 km ≈ 3.2°，20 km ≈ 4.5°）：`h = elev + dip`。`h<0` 区域填充"地球/霾"色（`uHaze` 向 `uGround` 渐暗），与远处地形雾化色一致 → 高空可见**低于水平面的地平线弧**，不是平面天空盒。
- 天顶—地平线渐变 `pow(h/(π/2), 0.5)`；地平线暖带随太阳方位增强；Mie 式太阳晕（`mu^6 / mu^48 / mu^600` 三项）；太阳圆盘 `smoothstep(0.999972, 0.999992, mu)`（约 0.27° 半径量级）在 `sunEl<−1.5°` 后隐藏；`uSunDisk = clamp((sunEl+1.5)/2,0,1)`。
- 星点：**纯 GLSL 方向格 hash**（两层：scale 230 阈值 0.9955，scale 95 阈值 0.998），随 `starVisibility` 与 `h` 淡入，不闪烁、无贴图。
- 近地平线再向 `uHaze` 混（`exp(−|h|·24)·0.55`）；入云时整屏向 `uCloudFogColor` 混合（`uInCloud`）。
- 片元末尾走 three 的 `tonemapping_fragment` + `colorspace_fragment`（应用 renderer 的 ACESFilmic / sRGB 输出）。

### 4.3 光照与反射
- `DirectionalLight`（太阳，`castShadow`）位置 = 飞机渲染位置 + `sunDir·1200 m`，目标 = 飞机渲染位置；正交阴影相机 high/medium ±110 m、low ±60 m，near 1 / far 3000，bias −0.0004、normalBias 1.5，贴图 2048/1024/512（`QUALITY_TIER_SPECS.shadowMapSize`）。**只负责机体自阴影**；地形云影用解析烘焙贴图（§6.4）。
- `HemisphereLight`：天光色 = zenith 与 horizon 的 55/45 混合；地反照 = haze·0.42；强度取 `hemiIntensity`。
- `scene.fog = FogExp2`（仅影响环境自有 shader 之外的材质，例如机体）：颜色 = `haze → cloudFog` 按 `inCloud` 混合；密度 = `sqrt(hazeDensity/10000)` 与入云 0.012 之间按 `inCloud` 线性混合（入云时 100 m 处 FogExp2 衰减约 76%）。
- **PMREM**：独立极简天空场景（半径 50 的 BackSide 球，线性输出、`toneMapped:false`）经 `PMREMGenerator.fromScene(…, 0.02, 0.1, 200)` 烘焙到 `scene.environment`。节流：距上次烘焙 `framesSinceBake ≥ 30` 且（`|ΔsunEl| > 1.0°` 或画质档位变化）；首次在创建时烘焙。新 RT 生效前先 `dispose` 旧 RT；`dispose()` 释放 RT 与 generator。**Node/无 `getContext` 的 renderer 直接跳过**，`scene.environment` 保持原值。

## 5. 地形、海面与远距 LOD（`terrain.ts` / `water.ts`）

### 5.1 高度场（不属于 t6，t3 共享合同）
`sampleTerrainHeightM(x, z, seed)`：`r ≤ 9 km` 干盐湖恒 40 m，9–14 km 平滑过渡；陆地 180 m ± 260 m 噪声 + 山脊（最高约 3.6 km）；东侧海岸线约 22 km ± 4.5 km，之外海盆 −145 m；全域约 [−145, 3640] m。**纯程序化、非真实地理**（干盐湖/海岸/山脉均为合成，仅用于尺度与层次）。UI 固定标签 `程序化地形 · 非真实地理`（`getStats().terrainIsProceduralLabel`）。

### 5.2 4 圈相机跟随环（每圈独立 snap 到自身格距）

| 档位 | ring0 | ring1 | ring2 | ring3 |
|---|---|---|---|---|
| high | 110 m × 160（H 8.80 km，裙 90 m） | 440 × 96（H 21.12 km，裙 140） | 1760 × 96（H 84.48 km，裙 240） | 7040 × 32（H 112.64 km） |
| medium | 176 × 128（H 11.264 km，裙 90） | 440 × 80（H 17.60 km，裙 140） | 1760 × 72（H 63.36 km，裙 240） | 7040 × 28（H 98.56 km） |
| low | 256 × 96（H 12.288 km，裙 90） | 512 × 56（H 14.336 km，裙 140） | 2048 × 44（H 45.056 km，裙 240） | 8192 × 20（H 81.92 km） |

- 每圈中心 = `round(cam / spacing)·spacing`（各自 snap），所以相机相对环心的最坏偏移 = `spacing·√½`。**保证覆盖半径**（H − 偏移）：high 8.7 / 20.8 / 83.2 / 107.7 km；medium 11.1 / 17.3 / 62.1 / 93.6 km；low 12.1 / 14.0 / 43.6 / 76.1 km。最远环方形对角 < 远裁剪面 160 km（high 159.3 km、medium 139.4 km、low 115.8 km）。
- ring0（内圈）**增量平移**：相机跨过 110/176/256 m 格线时只移动高度数组并采样新边缘行列，再重算解析法线；几何对象身份不变（测试验证跨一格后世界坐标—高度仍与共享函数一致）。
- ring1–3 在自身 snap 中心变化时整圈重建（`BufferGeometry` 替换并 dispose 旧对象）。
- **无 z-fighting**：外圈在片元 shader 里 `discard` 掉"内一圈中心 ± (H_inner − 1.5·s_inner)"的方形区域，并加 `polygonOffset(1,2)` 推后；在更细环外缘下方保留 1.5 个细格的重叠条带（细环永远画在上面），每条外边界带向下裙边（90/140/240 m）遮住不同细分间的 T 缝。内圈无裙边（外圈在它下面重叠），ring3 无裙边。
- **曲率下沉**：ring2/ring3 的顶点高度减去 `(max(0, d − 25 km))² / (2R)`，d 取到 **ring2 中心**（相机 1.2 km 内代理）的水平距离；两圈共用同一参考中心 → 接缝一致；ring0/ring1 最大 d < 25 km 不受影响（干盐湖 40 m 与 AGL 严格不变）。25 km 内 drop 与一阶导均为 0（连续）。**使用真实地球半径，不夸张**。
- 顶点法线由高度数组中心差分解析计算；`frustumCulled=false`（环永远覆盖视野）。
- **程序化靶场标定纹**：在干盐湖地形片元 shader 内按世界 XZ 画 1 km 同心环（0.5–8 km 范围）、南北/东西十字轴（±6 km）与每 500 m 刻度短线；用 `fwidth` 做屏幕空间抗锯齿（在统一控制流里先取导数），透明度 0.42，随半径淡出。**只是程序化靶场标定标记，不是真实跑道编号/机场**，不占 draw call、无 z-fighting。

### 5.3 地形材质
`ShaderMaterial`（顶点：世界坐标/法线；片元：程序化着色 + 光照 + 雾）。基色：干盐湖暖灰盐碱（`#8D887B` 附近，线性空间 0.205–0.36 调色）带低频斑驳与细裂纹；平原橄榄/土褐 + 田块噪声；陡坡（`N.y` 小）深灰岩；>2200–3100 m 雪线（陡坡少雪）；海岸沙带；水下暗色。直接光 `sunColor·sunIntensity·(1−0.7·shadow)·max(N·L,0)`；环境光 `mix(ground, sky, 0.5+0.5N.y)·hemiIntensity·0.52`；**Beer–Lambert 大气透视** `1−exp(−dist·(hazeDensity + inCloud·0.014))` 向 `mix(hazeColor, cloudFogColor, inCloud)` 混合。近处叠加高频噪声细节，远处按 `exp(−dist/14 km)` 淡出防闪烁。`DoubleSide`、`polygonOffset`、`depthWrite:true`、`fog:false`（自有雾）。
`renderer.toneMappingExposure` 建议 1.05（视觉方向 §10），本 lane 不改 renderer 设置。

### 5.4 海面
`CircleGeometry(130 km, 64)` 圆盘，`y = 0`（干盐湖 40 m 高于它，海面只在东侧 −145 m 海盆露出），随相机 XZ 移动；shader：解析三组正弦波法线扰动（世界坐标定相，不随相机游动）、Fresnel 天空反射（zenith/horizon 混合）、窄/宽两级太阳高光（随 `sunDir.y` 消隐）、同样的 Beer–Lambert 雾与入云消光。不透明、`depthWrite:true`、`renderOrder 1`。

## 6. 云系、云影与入云白化（`pure.ts` / `clouds.ts` / `CLOUD_*_SHADER`）

### 6.1 三层云团（离散椭球簇 + 抖动网格）
| 层 | 形态 | 中心高度 | 半厚 | 网格 | 覆盖率 | 半径 | 漂移 (x,z) m/s | 核心强度 | 云影权重 | 每簇 puff | billboard 不透明度 | 可视半径 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| low | 积云/层云 | 2300 m | 1050 m | 9 km | 0.50 | 2.2–4.2 km | (+7, −3) | 0.90 | 0.85 | 14 | 0.92 | 52 km |
| mid | 高积云片 | 5500 m | 720 m | 14 km | 0.42 | 4.2–7.8 km | (+11, −5) | 0.74 | 0.45 | 9 | 0.72 | 72 km |
| high | 卷云带 | 10000 m | 440 m | 26 km | 0.42 | 7–13 km | (+16, −8) | 0.62 | 0.14 | 5 | 0.50 | 98 km |

高度包络：low 1250–3350 m、mid 4780–6220 m、high 9560–10440 m，落在需求给的低/中/高三个高度带内。每格（ix, iz）由 `hashInt2` 决定有无与中心抖动、半径、厚度、强度（纯函数 `cloudClusterAt`，±1 邻格足以覆盖最大半径）。**漂移是确定性常数**（层风），不依赖运行时风配置，因为 `sampleCloudDensityWorld` 合同签名不带 WindConfig；文档在此明示。

`sampleCloudDensityWorld(x,y,z,t,seed)`：对三层各查 3×3 邻格，`r = sqrt(nx²+ny²+nz²)`；边界用一层低频 `valueNoise2` 做 ±0.19 的块状扰动；簇密度 `(1 − smoothstep(0.32, 1.0, rr)) · strength`；层间用饱和并集 `1 − Π(1−d)`。结果夹在 [0,1]。
`inCloudFactorFromDensity(d) = smoothstep(0.18, 0.65, d)`：核心 >0.5（实测低层核心 0.86 → 1.0），晴空 <0.1。

### 6.2 实例云 billboard
- 每层一个 `InstancedMesh`（单位四边面 + 每实例 `aSeed/aPuff` 属性）；每簇按 `puffs·puffMul` 生成 puff：确定性角度/半径（`sqrt(h)·0.66·radius`）、垂向 ±(0.42–0.62)·厚度、尺寸 `radius·(0.62+0.38h)·系数`；卷云横向拉长 `sx×1.9, sy×0.42`，高积云 `×1.25, ×0.62`。
- 顶点 shader 做**屏幕对齐 billboard**（view-space 偏移，按 seed 缓慢旋转）；用球面伪法线 `(uv→N, sqrt(1−r²))` 经 `viewMatrixᵀ` 转到世界系。
- 片元：`envFbm` + 高频噪声扰动半径得到软边 `shape`（`r>1 discard`）；光照 = 包裹漫反射 `ndl` 在冷色阴影（`(0.30,0.36,0.46)·wrap·hemi`）与暖色受光（`sunColor·sunIntensity·(0.5+0.5wrap)·0.62`）间混合；顶亮底暗（`N.y`）；**银边**：`pow(1−|N·toCam|, 2.5) · pow(max(dot(−toCam, sunDir),0), 5) · 0.6 · sun`；叠加同样的雾/入云消光。
- 透明与深度：`transparent:true, depthWrite:false, depthTest:true, NormalBlending, DoubleSide`；**每帧每层按到相机距离降序排序**后写入 `instanceMatrix`（远→近），层间 `renderOrder`：high=20、mid=21、low=22（高空先画）；地形/海面不透明先画，`depthTest` 保证云被山体遮挡。近相机 28–85 m 透明度淡出（防硬糊脸），远 72–100% 可视半径淡出。
- 实例列表在相机水平移动 > 9 km 或 sim reset 时重建（`cloudClustersInRange` 按当前漂移相位取簇）；每帧只做漂移 + 排序 + 写矩阵。
- 低档：只保留 low + high 两层（`cloudLayers = 2`），puffMul 0.45、viewMul 0.66、无云影贴图；中/高档三层。

### 6.3 入云白化
`inCloudFactor = flags.clouds ? smoothstep(0.18,0.65, sampleCloudDensityWorld(cameraWorld, timeSimS, seed)) : 0`（**直接**取相机世界位置，未做帧间平滑 → 合同"after last update"可精确复现；由解析云团与 billboard 同一簇列表保证一致）。白化三件套：
1. `uInCloud` 写入共享 uniform → 天空整屏向 `cloudFogHex(sunEl)` 混合（夜 `#141A26`、暮 `#8E93A2`、日 `#E2E6EA`）；
2. 地形/海面/云的雾密度增加 `+0.014·inCloud`（1/m，e 折 71 m），雾色同向 cloudFog 混合 → 远处全白；
3. `scene.fog`（机体等材质）密度向 0.012 混合。
`getInCloudFactor()` 返回同一数值；应用层据此加深 HUD 底衬（t7 负责）。

### 6.4 云影（解析采样 + CPU 烘焙贴图）
- 纯函数 `sampleCloudShadowWorld(x,z,sunEl,t,seed)`：对每层求太阳射线与该层中心高度交点 `(x + dir.x·alt/dir.y, z + dir.z·alt/dir.y)`，取该层云密度 × `shadowWeight`，饱和并集；`sunDir.y ≤ 0.06`（约 3.4°）返回 0。
- 地形 shader 读取一张 **CPU 烘焙的 RGBA8 贴图**：high 256² 覆盖 110 km，medium 128² 覆盖 90 km，low 无。烘焙用**同一簇列表、同一漂移、同一太阳投影**做椭圆 splat（累加 `1−Π(1−d)`）；与解析函数只差边界块状噪声（贴图用光滑椭球核，省 CPU）。贴图中心 snap 到 4 km 网格；在（中心变化 ∨ |ΔsunEl|>1.2° ∨ 时间超过 0.75 s ∨ 时间回退）时重烘（high 256² 实测烘焙开销在 Node 下 <1 ms 量级；未单独计时）。地形片元 `uv=(worldXZ−center)/size+0.5`，边缘 6% 淡出，直接光乘 `(1 − 0.7·shadow)`。`flags.cloudShadows=false` 或低档 → 强度 0（不烘焙）。
- 局限：云影是"云层中心高度切片"的近似，不含云体自阴影、不含体积积分与地形互投；日出日落时投影拉长但用同一半径（无椭圆拉伸）。

## 7. 相对气流与共享风场（`airflow.ts`，2026-12-31 晚重写；详见 §14）

- **形态**：由短线段 `LineSegments` 粒子改为**连续流线带（ribbon）**——每条流线是由 14 段四边形组成的 instanced camera-facing 带，仍是 1 个 draw call；`AIRFLOW_MAX_STREAKS = 1600`、各档条数 = `QUALITY_TIER_SPECS[tier].airflowStreaks`（1600 / 900 / 400）不变。
- **三种角色**（每 10 条按 6/3/1 交错，低档 400 条也保持同比例；种子由 `mulberry32` 生成，确定性）：
  - `aKind=0` 层流流线：横向 ±18 m、垂向 ±8.5 m 的均匀种子；轻微随湍流起伏，绕过机体并在机翼后方下洗。
  - `aKind=1` 翼尖涡丝（30%）：种子聚在两处涡核 `(±9.7, −0.8) m` 周围 0.35–3.2 m 半径内，只在机体后 `s∈[2, 58] m` 出现；顶点 shader 让流线绕向内收缩（9.7→8.1 m）且下沉的涡核旋转（左右反向），射流衰减 `1−exp(−s/25)`，读作一对尾随涡管。
  - `aKind=2` 尾流紊流示踪（10%）：更大的湍流与尾流涡摆幅；湍流强度 > 0 时逐渐转为琥珀色。
- **解析流场**：`airflowCenter()` 在相对风系中直接给出流线位置（不再做逐帧积分/回绕）：`均匀流 (−velocityAir + 阵风锚定)` + 基于世界位置相位的一致性涡波（相邻流线一起弯曲）+ 翼尖涡旋转 + 机翼后下洗/机前上洗 + 尾流涡。流线随 `uConveyor` 从机前向机后（或顺相对风）连续推进并循环；ribbon 宽度为视角距离的 ~0.00135 倍（clamp 0.035–1.4 m），横向软边在片元中抗锯齿。
- **均值统计（保持合同）**：`meanRelativeFlowWorldMps = −velocityAir + input.wind.gustVelocityWorldMps`（有湍流）或 `= −velocityAir`（turbulence=0 或 wind.enabled=false）——与旧实现同一锚定规则，`tests/env/handle.test.ts` 的 1e-6 / 1e-4 断言继续通过。另以 24 个探针在世界坐标采样共享 `sampleWindField`（cfg 的 seed/盛行风来自创建时 `windConfig`，turbulence 跟随输入），把去均值 RMS 归一化为 `uTurbEnergy`，调制流线摆幅与暖色；**该探针只影响局部形态，不改均值**。运行时 `setWindConfig` 改 seed/盛行风的环境层限制仍在（§7 旧注）。
- **颜色/不透明度**：层流 青→青蓝（随空速 40→340 m/s 变亮）；涡丝 浅青白（`swirl` 提高亮度）；紊流示踪及湍流念波向琥珀 `(1.0, 0.52, 0.12)` 混合。`uOpacity=0.58`，端部淡出、脉冲沿流线流动。`flags.airflow=false` 时 mesh 隐藏、`airflowStreaks=0`、均值归零、实例数为 0。
- **记账更新**：流线带是三角形，`getStats().triangles` 现在包含 `airflowStreaks × 14 × 2`（见 §8.2）；`drawCallEstimate` 仍按气流开/关 +1。
- **诚实性/限制**：这是**相对风场的示意性流场**（合成涡与一致性起伏），不是 CFD/RANS 或机体表面压力解；流线会穿过机体体积（片元深度测试会把被不透明机体遮住的部分挡掉，但几乎不与机体表面求交/绕流）；涡核位置与强度是视觉化参数，不是 J-36 实测。

## 8. 画质档位与成本

### 8.1 各档开关
| | high | medium | low |
|---|---|---|---|
| 地形格距（内→外） | 110/440/1760/7040 m | 176/440/1760/7040 | 256/512/2048/8192 |
| 云层 | low+mid+high（3） | low+mid+high（3） | low+high（2） |
| puff 倍率 / 可视半径倍率 | 1.0 / 1.0 | 0.72 / 0.82 | 0.45 / 0.66 |
| 云影贴图 | 256² / 110 km | 128² / 90 km | 关闭 |
| 气流流线带（每条 14 段四边形） | 1600 | 900 | 400 |
| 方向光阴影贴图 | 2048² | 1024² | 512²（阴影相机 ±60 m） |
| 建议 pixelRatio 上限 | 1.75 | 1.25 | 1.0（由应用设置 renderer） |
| `cloudDetailScale`（合同字段） | 1.0 | 0.72 | 0.45（本 lane 的 puffMul 与之一致） |

`setQuality` 重建地形几何（dispose 旧几何/材质）、云实例层与云影贴图、太阳阴影贴图尺寸，并重置气流初值；`update` 里的 `input.quality` 变化走同一路径。

### 8.2 实测（Node 22.20.0 / win32；seed 20251028；相机 (0, 3000, z) 高度 3 km 沿 −Z 移动；时间约 10–12 s；全部 flags 开；`docs/evidence/environment/tier-cost-measurements.json` 为原始输出）

| 档位 | 三角形（解析式） | drawCallEstimate | 云层 | billboard 实例 | 气流条带 | envMaxTriangles / 占比 | envMaxDrawCalls / 占比 |
|---|---|---|---|---|---|---|---|
| high | 143,276 | 10 | 3 | 1,638 | 1,600 | 450,000 / 31.8% | 65 / 15.4% |
| medium | 88,776 | 10 | 3 | 780 | 900 | 240,000 / 37.0% | 45 / 22.2% |
| low | 44,864 | 9 | 2 | 224 | 400 | 120,000 / 37.4% | 30 / 30.0% |

> 以上数值为 2026-12-31 晚升级后由 `createEnvironment(...).getStats()` 在默认输入（seed 20251028、全部 flags 开）下实测；旧版 97,370 / 63,006 / 33,536 是气流仅线段的旧口径。

**统计口径**（与合同 "non-shadow-pass geometry triangles incl. instances" 一致）：
- `triangles = 天空穹顶 2,208 + 地形各环（顶面格 + 裙边三角形）+ 海面圆盘 64 + 2 × 当前可见云实例数 + 28 × 当前可见气流条带数`（每条流线带 14 段 × 2 三角 = 28；气流关闭或不可见时为 0）。不含：方向光阴影 pass、PMREM 烘焙、机体模型与任何应用层对象。实例云每 puff 2 三角形（1 四边形）。`tests/env/natural-visuals.test.ts` 断言该等式逐档成立。
- 分档地形三角形：high 92,928（ring0 52,480 含裙 1,280；ring1 19,200 含裙 768；ring2 19,200 含裙 768；ring3 2,048）；medium 59,744；low 30,944。
- `drawCallEstimate = 1（天空）+ (1 + 环数 4)（地形 4 个 mesh，即使被 discard 仍各 1 次）+ 1（海面）+ 可见云层数 +（气流开 ? 1 : 0）` → high/medium 10、low 9（全开）。不含阴影 pass、PMREM、应用对象。**这是解析式上界**：实际 `renderer.info.render.calls` 还会含方向光阴影 pass 与机体 draw calls，故验收时应以"环境自身 draw 预算"对比。
- 实测随相机位置/时间略有变化（进入可视范围的云簇数）；地形三角形数恒定。billboard 数统计的是**可见且 clouds 开**的实例数（clouds 关时 cloudLayers/cloudBillboards 都报 0）。

**CPU 侧 update 耗时**（`performance.now()`，120 帧、6 帧预热后；Node 单线程；含云影烘焙/地形重建等偶发尖峰）：
| 档位 | 创建（含首次 update） | 平均 | p95 | 最大 |
|---|---|---|---|---|
| high | 71.9 ms | 0.77 ms | 2.31 ms | 4.78 ms |
| medium | 18.6 ms | 0.46 ms | 1.03 ms | 5.44 ms |
| low | 11.2 ms | 0.16 ms | 0.36 ms | 1.58 ms |

**这不是 GPU 帧时间**；本沙箱没有可用的浏览器/WebGL 上下文（§9），因此"60 fps"只能作为设计目标与降级路径，而非已测结论。风险点：高档次屏幕填充（地形/云的大面积透明混合）与 PMREM 烘焙偶发（每 ≥30 帧且 Δsun>1°）可能造成帧时间尖峰。**集成方回退**：帧预算超限时优先 `setQuality('medium' → 'low')`（三角形与云实例降至约 1/3 与 1/7）；再关 `flags.cloudShadows`、`flags.clouds`；`flags.airflow=false` 可省 1 draw call 与 1600 条线。

## 9. 浏览器预览与验证现状（重要限制）

- **已提供**：`public/env/preview.html` + `public/env/preview.bundle.js`（由 `tests/env/preview/main.ts` 经 in-process esbuild-wasm 打包；重建：`node --import ./tests/smoke/support/esbuild-wasm-preload.mjs tests/env/preview/build.mjs`）。`npm run dev` 后打开 `http://127.0.0.1:5173/env/preview.html`。
  - URL 参数：`scenario=chase|high|ground|twilight|cirrus|infloud|clear`、`quality=high|medium|low`、`sun`（−4..75）、`alt`、`speed`、`cam=chase|fixed|orbit`、`ox/oy/oz`、`camx/camy/camz`、`airflow=0|1`、`clouds=0|1`、`cloudshadows=0|1`、`turbulence`、`still=1`（固定 1/60 步长 30 帧后停，便于截图）、`proxy=0|1`。
  - 预览里有一个**占位代理机体**（三角翼 + 机身盒，约 19.8 m 展长）仅用于尺度/受光/PMREM 反射参照，**不是 t5 机体模型**；HUD 显示 fps、`renderer.info` 的 calls/triangles、环境 stats、GL error 计数；`window.__ENV_PREVIEW__` 暴露 errors/stats/info，`document.title` 变为 `ENV-READY …`。
  - 注意：该 bundle 是**环境 lane 的验证工具**，不参与应用构建；`npm run build`（tsc + vite build）不打包它。`tests/env/preview/main.ts` 不在根 tsconfig 的 include（仅 `src`）内。
- **未完成**：真实 WebGL 渲染验证与截图。原因（本机 DSH Windows 沙箱）：直接启动 Chrome/Edge headless 在 mojo 命名管道处被拒绝（`platform_channel.cc Check failed: 拒绝访问 (0x5)`，exit −36863）；`--single-process` 同样失败；Playwright 的 Node 子进程管道也被拒；CUA 的 Edge 应用授权超时（`APP_APPROVAL_UNAVAILABLE` / `APP_ACCESS_TIMED_OUT`）。**因此**：
  - shader 未经真实驱动编译；我们以 `tests/env/shader-static.test.ts` 做静态校验（uniform/attribute 是否都被提供、fragment varying 是否都在 vertex 声明、括号平衡、纯 ASCII、数值 `smoothstep` 边沿升序、片元包含 tonemapping/colorspace 块）。
  - 没有 GPU 帧时间/截图证据；`docs/evidence/environment/` 只有测量 JSON 与说明。
  - 若后续环境可启动浏览器，请按上述 URL 场景逐一截图（建议 chase/high/ground/twilight/incloud 各一张，`still=1`），并检查 `__ENV_PREVIEW__.errors` 为空、`glError=0`。

## 10. 测试（`npx vitest run tests/env` → 5 files / 45 tests，全部通过）

| 文件 | 覆盖 |
|---|---|
| `tests/env/pure-atmosphere.test.ts` (10) | `computeSkySample` 全域有限/hex 合法；光学厚度与雾密度随高度下降、白天高度↑天顶变暗；夜→暮→昼光强/色温单调；星可见度（海平面白天 0、夜 >0.8、20 km 白天 0.1–0.5）；夹紧与 NaN 输入；档位差异小且确定；`sunDirection` 单位向量与仰角一致；地平线俯角单调且 10 km≈0.056 rad；曲率下沉 25 km 内 0、之外二次 |
| `tests/env/clouds.test.ts` (10) | 三层高度带落在 1.2–3.5 / 4.5–6.5 / 9–11 km 且形态比不同；档位层数/puff 倍率；云密度 [0,1] 确定且随 seed 变；簇存在率约= coverage；簇核心密度 >0.4 → 入云因子 >0.5、晴空 <0.1；垂向局域化；漂移后密度=原核心；`cloudClustersInRange` 边界；云影 [0,1] 确定、低太阳为 0、已知云团地面投影点阴影 >0.3、晴点 <0.05 |
| `tests/env/terrain.test.ts` (8) | `sampleGroundHeightM === sampleTerrainHeightM` 逐位相等；干盐湖 40 m、海盆 <−100、山 >1500；跨实例确定；各档 4 环保证覆盖（内 >8 km、外 >60 km）且三角形/draw 预算内、high>medium>low；ring0 顶点高度=共享函数（Float32 精确）、法线单位；ring2 角点高度=共享函数−曲率下沉、中心无下沉；外圈 cut uniform 中心/半宽与内圈一致、polygonOffset；移动/重定基后世界高度仍一致且 ring0 几何对象复用；程序化标签与海面圆盘 y=0、半径 130 km |
| `tests/env/handle.test.ts` (14) | root 入场景、初始 stats 有限、stats 防御性拷贝；dispose 恢复 fog/environment/background；update 消费全部输入且天空采样取相机高度；flags 开关（airflow/clouds/cloudShadows）；`input.quality` 自动切档、getter 一致、同档幂等（几何对象不变）、各档预算与成本递减；高度 0–30 km × 太阳 −4–75° × 三档扫描全有限且不超预算、场景内顶点/实例矩阵无 NaN；时间回退确定可复现；入云因子/雾密度随相机进云变白、出云恢复；**气流**：turbulence=0 时均值=−vAir（1e-6）且随 vAir 反向；turbulence=0.4 时均值=−vAir+wind.gust（1e-4）；wind.enabled=false；三档条带数精确；同 seed 两环境 4 帧 stats 全等；dispose 后遍历到的每个 geometry/material/texture 都恰好被 dispose、二次 dispose 幂等、dispose 后 update/setQuality 不抛错且 stats 有限 |
| `tests/env/shader-static.test.ts` (3) | 所有 ShaderMaterial 的 uniform 都有提供、attribute 在几何里存在、fragment varying 都在 vertex 声明；源码括号平衡/ASCII/smoothstep 升序/含 tone mapping 块；云材质透明+不写深度+NormalBlending+用 instanceMatrix、三层 renderOrder 顺序；天空 BackSide+不写深度+renderOrder −100；地形 DoubleSide+polygonOffset+不透明 |

## 11. 物理近似、参考与已知限制

**参考（概念/标准，不含任何拷贝代码或数据）**
- ICAO Doc 7488《Manual of the ICAO Standard Atmosphere》— 标高、ISA 分层（预览/测试里的 ISA 仅用于填 `AtmosphereSample`）。
- Bruneton & Neyret (2008) *Precomputed Atmospheric Scattering*；Preetham et al. (1999) *A Practical Analytic Model for Daylight*；Hillaire (2020) *A Scalable and Production Ready Sky and Atmosphere Rendering Technique* — 单次散射天空色/太阳晕/Mie 前向散射的物理动机。本实现是**调色板 + 解析近似**，不是光谱辐射传输。
- WGS84 平均地球半径 6,371,008.8 m → 本实现取 6,371,000 m（真实几何，用于地平线俯角与远地形下沉，未夸张）。
- Three.js r170 文档（ShaderMaterial / InstancedMesh / PMREMGenerator / FogExp2 / ACESFilmicToneMapping）。

**近似与偏离**

> 注：第 2、3、4、6、11 条是 t6 时点的快照；2026-12-31 地面/水域/云层自然真实感升级后的现状与新增验证见 **§13**。

1. 天空颜色是随高度/太阳高度插值的艺术化关键帧（非积分散射）；雾霾是单一消光系数 Beer–Lambert，无高度分层积分与多次散射；太阳光强/半球光强为经验曲线。
2. 星点/云形/地形细节/盐湖裂纹/标定纹全是 GLSL hash 噪声，无贴图（唯一 DataTexture 是云影烘焙结果与 1×1 占位）。
3. 云是**椭球簇 + billboard 面片**（每簇低/中/高 14/9/5 个 puff 视档位，2026-12-31 晚起；puff 更小更多），不是体积 raymarch：簇内没有真实视差，只有着色器里的解析伪法线/弦长自阴影；层内排序正确，**层间只按高度固定 renderOrder**（当相机位于两层之间且二者屏幕重叠时顺序是近似的）；入云检测用光滑椭球（含块状噪声）而可见边缘由 billboard 噪声决定 → 边界处可能提前/滞后 1 个 puff 宽度。
4. 云影 = 云层中心高度切片的椭圆 splat 投影；无椭圆拉伸/云体自阴影/地形互投。
5. 地形是共享合同的合成高度场（干盐湖 40 m、山最高约 3.6 km、东岸 22 km 外海盆 −145 m），**不是任何真实地点**；4 圈 LOD 用 discard+裙边+polygonOffset 遮缝，不是严格无 T 接缝；环重建时（跨 snap）可能有一次性 CPU 尖峰（Node 实测最大 ~5 ms）；曲率下沉只在 ring2/ring3 且 d>25 km 起算，参考中心是 ring2 的 snap 中心（≈相机 1.2 km 内）。
6. 海面是 y=0 的平圆盘（无曲率下沉/真实海浪/白浪），只在东侧海盆可见；无海底折射/浅水色。
7. 气流（2026-12-31 晚重写）：合成相对流场 + 解析翼尖涡 + 一致性起伏的连续流线带，非 CFD/非机体表面绕流；流线可穿过机体体积（片元深度测试挡住不透明机体后的部分）；局部阵风探针形态取决于创建时的 windConfig（见 §7 限制）；均值锚定是工程近似（保证统计与风样本一致）。
8. PMREM 只反映简化渐变天空（不含云、地形、太阳圆盘），反射色温随太阳高度/档位更新；节流可能让反射滞后 ≤30 帧。
9. 没有体积雾/上帝光/SSAO/泛光/镜头光晕/雨雪；没有屏幕后处理链（应用可自行加）。
10. 曝光/色调映射由应用设置（建议 ACESFilmic、exposure 1.05、SRGB）；本 lane 不修改 renderer 全局设置。
11. 真实 GPU 验证：本轮（2026-12-31 晚）无法启动无头浏览器（`msedge --headless=new` 在本机沙箱以 `0x80000003` 退出），**新 shader 未在 WebGL 驱动中实际编译/截图**；已用 glslang（SPIR-V 310 es 语义，含 uniform block 包装）对四个新 shader 做离线语法/类型编译通过，并用 Node 端 CPU 逐像素镜像（§14）检查观感。真实 WebGL2 编译与截图仍待有浏览器权限的环境补做（§9）。

## 12. 集成注意事项（t8 / t7）

- 每帧在渲染前调用 `environment.update({...})`，字段按合同填；`camera` 必须是当前相机且 `camera.position` 已是渲染系（world−renderOrigin）。`renderDeltaS` 用夹紧后的真实帧时间（≤0.1 s）。
- 环境会写 `scene.fog`（FogExp2）、可能写 `scene.environment`（PMREM 成功时）；不要另外覆盖这两个属性；`dispose` 会恢复创建前的值。
- `flags.cloudShadows` 只是"请求"：低档自动无效（由 `QUALITY_TIER_SPECS.low.cloudShadowsEnabled=false` 决定）。
- `maxPixelRatio` 与 `shadowMapSize`（renderer 侧）由应用/相机 rig 应用；环境只按 `shadowMapSize` 设置自身方向光阴影贴图。`QUALITY_TIER_SPECS[tier].cloudDetailScale` 与 `airflowStreaks` 已被环境使用。
- 机体材质建议 `MeshStandardMaterial` 并 `castShadow=true` 以利用 PMREM 与方向光阴影（阴影相机仅覆盖机体 ±110 m）。地形不接收方向光阴影贴图（用烘焙云影）。
- `getInCloudFactor()` 用于 HUD 底衬加深（t7 的 `--scrim-hud-cloud`）。
- 若 `createEnvironment` 抛错（极端环境），应用按合同展示 `environment-build-failed` 并保留重试/降档能力；本实现构造期对 renderer 的依赖全部 try/catch。
- 预览页 `/env/preview.html` 可随时用于手动/自动视觉回归（见 §9 参数）。

## 13. 地面、水域与云层自然真实感升级（2026-12-31）

> 历史小节：描述当天中午那轮提交的状态。随后当晚的 §14 又重写了云瓣分布/云着色与气流流线带，**云层实例数、云着色与 triangles 口径以 §14 为准**；地面/水域/天空公式未再改。

### 13.1 结构、接口与性能不变量

- **对外接口零破坏**：`createEnvironment` 与 `EnvironmentHandle` 全部方法/字段、`computeSkySample` / `sampleCloudDensityWorld` 等纯函数签名、`sampleGroundHeightM(x,z) === sampleTerrainHeightM(x,z,seed)`、`TERRAIN_TIERS` 网格规格、`CLOUD_LAYERS` 参数与 `CLOUD_TIERS` 层数/puff 倍率全部保持不变。`index.ts` 仅**增量**导出 `ENV_VISUAL_TUNING`（及其类型）供集中调参。
- **零新增渲染通道**：没有加平面反射 RenderTarget、屏幕后处理或场景颜色拷贝；天空/地形/海面/云/气流的 draw call 数与三角形数与原版逐项相等（同一相机下 ABBA 实测 `callsBefore === callsAfter`、三角形数完全相等）。云层实例数不变（仍由 `puffs · puffMul` 决定）。
- **几何与材质生命周期**：地形 4 环网格、裙边、曲率下沉与增量平移逻辑不变。新增的**盐壳裂隙贴图**为一次性 CPU 生成的无缝环面 Voronoi RGBA8 贴图（256² low / 512² high+medium，带 mipmap 与 RepeatWrapping）：CPU 像素数组按 `尺寸+seed` 做上限 6 项的 LRU 缓存（切档/重复创建不重算像素），但**每个 TerrainSystem 持有独立 `THREE.DataTexture`** 并在 `dispose()` 中释放，保持原有单实例 dispose 与测试语义。没有 `Math.random`、无外部图片下载。
- **共享 uniform 每帧原地更新**：新增 `uRenderOrigin`（`world = render + uRenderOrigin`）、`uSeed`（整数高度场 seed）、`uDetailScale`（取 `QUALITY_TIER_SPECS[tier].cloudDetailScale`，1.0 / 0.72 / 0.45）、`uWaveSlopeScale`（随风速夹紧调整）与 `uCloudsVisible`（云开关为 0 时同步关闭水面云反射）。全部是已存在的值对象原地写入，不每帧分配新 `Vector`。

### 13.2 修复：render origin 重定基下的材质/裁剪错位（既有缺陷）

原版 `terrain` / `water` 把 `modelMatrix` 后的**渲染坐标** `vWorld.xz` 当成世界坐标使用：当相机飞到距原点 >20 km（例如东海岸 `x≈25 km`）触发 `origin` 重定基后，会出现 (a) 干盐湖半径 `r` 和靶场标定环被画到海面/山体上，(b) 外环 `uCutCenter`（世界坐标）与 `vWorld`（渲染坐标）不一致导致裁剪失效、外环重叠遮挡海面，(c) 云影 UV 与地形世界位置错位，(d) 水面波相在 rebase 时跳变。

修复：新增 `vWorldPos = wp.xyz + uRenderOrigin` 用于干盐湖半径、材质噪声、标定纹、LOD cut 比较（`abs(vWorldPos.x - uCutCenter.x)`）与云影 UV `(wxz - uShadowCenter)`；水面波长相位与水底高度查询也用 `vWorldPos.xz`，视线/视角向量仍用渲染坐标与 `cameraPosition` 计算。海面在顶点和片元使用一致的曲率下沉近似（>25 km 起算），帮助远海平线与高空地平俯角衔接。截图确认在 `origin≈(25000,0,3000)` 下海岸线贴合正常、海上不再出现盐湖环纹、无 LOD 遮挡板。

### 13.3 地面材质与细节层次（`TERRAIN_FRAGMENT` / `terrain.ts`）

- **干盐湖盐碱壳**：替换原来“标量噪声等值线假裂纹”为**环面无缝 Voronoi 多边形裂隙贴图**，通道为 `R=裂隙线`、`G=盐板个体色差`、`B=盐霜边缘亮带`；按纹素宽度标定裂隙宽度保证不被 mipmap 抹没，远景靠硬件三线性 mipmap 抗锯齿（无黑斑/摩尔纹），用低频噪声轻微扭曲 UV 减少重复感。靶场合成标定纹保留，但降低强度（默认 `calibrationMarkOpacity=0.3`）、加斑驳磨损并随半径更早淡出。
- **陆地分层**：草黄/鼠尾草绿/灌丛暗绿按湿度噪声与坡向（北侧冷湿略偏绿）混合；海岸沙带与**湿润岸线**（`h ∈ [0, wetShoreBandM]` 随高度噪声扰动）变暗并降低粗糙度产生湿沙天空/太阳光泽；坡地岩层按非正交旋转 + 域扭曲的噪声出露（不只依赖 >22° 坡）并带世界高度 `sin` 层理（按 `fwidth(h)` 抗锯齿淡出）和坡脚碎石/倒石堆；雪线按高度、坡度、坡向与多尺度噪声形成沟槽雪指和裸岩，默认 `snowLineM=2140`。水下海床色与海面 shader 共用 `envSeabedColor`，衔接岸缘。
- **微法线（解析导数而非屏幕差分）**：`envNoiseGrad2` 一次采样同时返回 quintic 值噪声值与解析偏导（`30x²(1-x)²`），旋转矩阵 + 低频域扭曲消除值噪声格线；**按像素 footprint（米/像素）做 Nyquist 平滑淡出**（`b1` ~48 m 在 3.5–10 m/px 淡出；`b2` ~8 m 在 0.3–1.05 m/px 淡出），彻底消除早期版本出现的 2×2 像素块与近 Nyquist 细网格摩尔纹。陆地/盐湖按干盐湖权重平滑缩放微坡度，不向几何网格增加顶点。

### 13.4 水域反射、折射、波纹与岸边过渡（`WATER_FRAGMENT` / `water.ts`）

- **波纹**：3 组方向涌浪（含大尺度相位噪声弯曲，避免规则直条纹）+ 3 个非周期旋转格点解析导数碎波（按像素 footprint 分级淡出）+ 风阵斑块调制（平滑风速波纹区与较平静镜面区交替，即“猫爪风纹”效果），坡度由风速通过 `uWaveSlopeScale` 调节并限幅。
- **折射与水深光学**：用 `refract(-V, N, 1/1.333)` 做 Snell 折射方向，水平折射位移按水深与视线入射角计算（上限 34 m）；水底高度由 **GLSL 精确复刻 `hashInt2`（uint 位运算）+ quintic FBM 的 `sampleTerrainHeightM`** 求得（两处早退严格恒等：`x>34000` 与 `coastT` 已饱和为 1 的外海返回 `-145`，不是近似）。高档在近浅滩（<16 m）做第二次水底采样求折射后的水深。随后按光程长做 RGB Beer–Lambert 吸收（默认 `[0.30, 0.078, 0.048]` /m，红光最快被吸收）+ 水体散射色 + 浅滩动态焦散 + 向阳波峰浅绿次表面散射。深水 `x>34 km` 几乎零 hash 开销，焦散/泡沫/底部颗粒都只在浅水或岸线带分支内求值。
- **反射与高光**：Schlick Fresnel（`F0=0.02`）反射**与天空共用的大气散射函数** `envSkyBaseRadiance`（地平线霾色与天顶色随高度/太阳高度实时一致）+ 低云平面交点的柔和云层反射（`flags.clouds=false` 或低档时关闭）+ 近岸低仰角反射光线的陡岸遮挡（近岸山体暗色倒影，让岸线“落地”）；高光在高档/中高档用无 `pow` 的 GGX 微表面模型（有界防萤火虫），low 档用简化高光；海面同时采样云影贴图，云影下的海面高光与焦散同步减弱。
- **岸边过渡**：地形侧湿沙暗化与微光泽 + 海面侧浅滩水色/焦散 + **破碎蕾丝状拍岸泡沫与向岸推进的波纹相位**（由泡沫噪声打散，非完整白描边），泡沫强度随距离 6–26 km 淡出（避免高空俯瞰像矢量地图白线）；强风浪（`uWaveSlopeScale` 高）下出现稀疏波峰白冠。

### 13.5 云层形态、光照、阴影与大气融合（`clouds.ts` / `CLOUD_FRAGMENT` / `pure` 不变）

- **云团空间结构（实例数不变）**：低层积云改为“1 个核心高塔 + 外层黄金角分布肩部云瓣”围绕统一**凝结高度云底**排布，云瓣底部对齐云底、顶部呈圆顶塔状；中层高积云为宽扁层片；高层卷云按层风方向拉长成纤维条带（带轻微风切变斜拉），不再竖直圆饼旋转。
- **世界竖直圆柱 billboard**：顶点用 `viewMatrix` 中的世界上方向构造 right/up 正交基，**去掉随 seed 的 2D 自旋**，因此云的法线顶部永远朝上、底部朝下，光照不再因旋转错乱；伪椭球法线在同一方向生成。
- **单次噪声场 + 解析球弦自阴影（性能关键）**：每个被着色的云片像素只求值一次 3 八度 FBM + 1 次细节噪声（连续抛物面云瓣密度 `sqrt(dome)`，无内部平台），自阴影利用局部椭球内点沿太阳方向的**解析球内弦长**与局部密度算光学透射率（`exp(-chord·…)`），不需要第二次偏移噪声场求值——既没有纸片“白描边”，也消除了二次噪声成本。用同场景 shader 热替换对照，云的耗时与原版**基本持平**（某些视角更低）。早 alpha 剔除在任何光照前丢弃 `alpha<0.004` 的薄晕像素，降低多层透明叠加填充成本。
- **光照与融合**：双向 Henyey–Greenstein 前向/后向散射相位（用 `b*sqrt(b)` 代替 `pow`）、天顶蓝环境光与地面暖反弹环境光按云瓣厚度做内部遮蔽；银边只在前向散射（视线朝太阳 `mu>0`）且光学薄时触发；加入地平线霾融合与 Beer–Lambert 远雾（云的渲染消光系数取 `0.88×hazeDensity` 让近中景云形更透）；近相机 `uNearFadeMeters` 内按云团中心距离平滑淡出（与解析 `inCloudFactor` 白化接力，避免面片切脸硬边）。排序高度项改用真实 `camWorldY`。云影烘焙改为**沿太阳方位随低日角拉长的椭圆 splat + 更宽软半影 + 可分离 `[1,2,1]/4` 模糊**，减少地面硬椭圆影。
- **天空/大气**：天空渐变曲线与地平线霾带平滑衔接视地平俯角，加抗太阳方向的暮光维纳斯带（低太阳高度可见）与大气层 Mie 散射一致反射；地面/海面高度修正雾光程并向太阳方向做暖色前向散射（渲染消光校准系数：地面 `0.68×hazeDensity`、海面 `0.88×hazeDensity`、云 `0.88×hazeDensity`；`computeSkySample` 返回的合同值与 `scene.fog` 密度公式均保持不变）。入云白化三件套逻辑与 `getInCloudFactor()` 未变。

### 13.6 需要关注的参数（`src/environment/visualTuning.ts`）

修改 `ENV_VISUAL_TUNING` 中默认值（在调用 `createEnvironment` 之前改全局对象，或直接改对应 mesh 的 `material.uniforms.<name>.value`）：

| 参数路径 | 默认值 | 作用与调节建议 |
|---|---|---|
| `terrain.bumpStrength` (`uBumpStrength`) | `1.0` | 微法线强度（0–2）。>1.5 在掠射光下容易显硬/噪声感；low 档已自动弱化 |
| `terrain.crackCellM` (`uCrackCellM`) | `3.2` | 盐壳平均多边形边长（m），直接缩放贴图 UV，改后无需重建纹理 |
| `terrain.crackStrength` (`uCrackStrength`) | `1.0` | 裂隙线可见度；`crackCellM` 极小且相机很远时建议降低防视觉噪点 |
| `terrain.snowLineM` (`uSnowLineM`) | `2140` | 基准雪线高度（m）；抬高到 2400–2600 雪更少，降到 1800 雪线压低 |
| `terrain.wetShoreBandM` (`uWetBandM`) | `7.5` | 湿岸变暗与光泽带高度（m）；过宽（>20）会让缓坡海滩像油污带 |
| `terrain.sunInscatter` | `0.28` | 大气透视中朝太阳方向的暖色散射；日落视角偏高会更金、更暖 |
| `water.waveSlopeScale` (`uWaveSlopeScale` 基础倍率) | `1.15` | 整体波纹坡度倍率；实际值还会乘风速因子 `clamp(0.72+speed·windSlopeGain, 0.7, 1.6)`。想更镜面降到 0.7–0.9，更汹涌升到 1.5–1.8（白冠随之出现） |
| `water.windSlopeGain` | `0.035` | 风速对波纹坡度因子的增益；默认来自 `input.wind.velocityWorldMps` 水平风速 |
| `water.refractionStrength` (`uRefractionStrength`) | `1.0` | 水下折射水平位移强度（0–2）；过大在近岸波面陡峭处会显得拉伸过度 |
| `water.absorptionRgb` (`uAbsorption`) / `absorptionScale` | `[0.30,0.078,0.048]` / `1.0` | RGB 每米消光系数。浅水“更透更绿”降低 R 之外项或整体 `absorptionScale` 到 0.6–0.8；更深邃蓝绿提高 G/B 比例 |
| `water.shallowColorRgb` / `deepColorRgb` | `[0.028,0.145,0.125]` / `[0.006,0.036,0.058]` | **线性空间** RGB 散射色（不是 sRGB hex） |
| `water.foamDepthM` (`uFoamDepthM`) / `foamIntensity` | `7.0` / `0.9` | 拍岸泡沫水深带宽（m，内部夹紧 ≥1.2）与强度（0 关闭） |
| `water.glintRoughness` (`uGlintRoughness`) | `0.15` | 太阳耀光微表面粗糙度（0.08 细碎星芒 .. 0.28 宽绒高光）；过大高光会糊成一片白斑 |
| `water.reflectionStrength` (`uReflectionStrength`) | `1.0` | 天空/云反射混合倍率（物理 Fresnel 之上的美术缩放，建议 0.7–1.2） |
| `clouds.selfShadowStrength` (`uSelfShadow`) | `1.0` | 云体弦长自阴影强度（0–2）；过低云体会平白、过高背光面偏暗 |
| `clouds.densityExtinction` | `[3.6, 2.8, 1.9]` | 各层单云片光学厚度系数（低/中/高）；调高积云更实，调低更缥缈 |
| `clouds.silverLining` / `horizonFusion` | `0.9` / `0.36` | 前向银边强度与远地平线云霾融合比例（0–1） |
| `clouds.nearFadeMeters` (`uNearFadeM`) | `[1350, 950, 680]` | 各层 puff 中心近相机完全可见距离（m）：内圈起始约 `0.28×` 该值。调太小近穿云更容易看到单个面片边缘，调太大近处云过早透明 |
| `clouds.opacityScale` | `[1.0, 0.95, 1.0]` | 在 `CLOUD_LAYERS.opacity` 之上的整体透明度倍率 |

档位对 shader 开销的自动降级（无需用户手动设置）：
- **high（`uDetailScale=1.0`）**：完整解析梯度微法线、材质高光、近浅滩二次水底折射采样、3 八度云反射 + 近岸山体反射、水面完整 GGX 高光与云片全部细节。
- **medium（`uDetailScale=0.72`）**：微法线保留；水面云反射降为 2 次噪声、无二次水底高度采样；地形细颗粒退化为普通 `envNoise2`；云反射高光仍为 GGX。
- **low（`uDetailScale=0.45`）**：保留云层层数（2 层）与盐壳贴图抗锯齿，但关微法线解析导数（法线回退几何法线）、关地形高光 `pow` 与云反射、水面波列降为 2 组涌浪 + 基础碎波、太阳高光简化为单次 Blinn `pow`、泡沫单层噪声，同时原有云影贴图关闭、云实例与三角形大幅减少。应用层已有自适应控制器（3 s 滑窗、`p75>24 ms`、≥8 s 冷却）会自动触发 `setQuality` 降档。

### 13.7 本轮验证与边界（诚实记录）

- **类型与构建**：`npm run typecheck` 与 `npm run build` 均 exit 0（生产 bundle 仍只有既有 Vite >500 kB 体积提示）；已用文档命令重建 `public/env/preview.bundle.js`，故 `/env/preview.html` 直接运行新代码。

## 14. 气流连续流线与云层体积感升级（2026-12-31 晚）

### 14.1 动机与不变量

- 用户反馈：① 飞机湍流渲染不够好，希望是**连续的、可形象反映气流流体特征**的可视化；② 云层仍达不到预期、希望更真实；③ 速度提高后飞机会上下摇动（见 `docs/flight-model.md` §8.3 的手动 SAS 修复，本轮与本节同批交付）。
- 不变量：`EnvironmentHandle` 方法/字段、`EnvironmentRenderStats` 字段、`CLOUD_LAYERS` 高度/覆盖率/半径/漂移、`CLOUD_TIERS` 层数与 puff 倍率、`QUALITY_TIER_SPECS.airflowStreaks`（1600/900/400）、每档云层数（3/3/2）、1 个气流 draw call、`sampleCloudDensityWorld`/`sampleCloudShadowWorld` 纯函数、入云白化逻辑均不变。环境三角形**统计口径**更新为包含气流流线带（§8.2），预算仍逐档满足。
- 修改文件：`src/environment/airflow.ts`（重写）、`src/environment/clouds.ts`（puff 空间分布与材质 uniform）、`src/environment/shaders.ts`（`CLOUD_VERTEX/FRAGMENT` 与 `AIRFLOW_VERTEX/FRAGMENT` 重写）、`src/environment/pure.ts`（仅 `CLOUD_LAYERS[].puffs` 9/6/4 → 14/9/5）、`src/environment/createEnvironment.ts`（仅 triangles 记账加气流）、`src/environment/index.ts`（增量导出 `AIRFLOW_RIBBON_SEGMENTS`）。

### 14.2 气流：连续流线带（连续、可读的流体形态）

- **几何**：`InstancedBufferGeometry` 单位 ribbon（14 段 × 2 三角 = 28 三角/条，15 个截面 × 2 边 = 30 顶点），实例数 = 当前档位条数；每实例属性 `aSeed`（归一化初始横向/垂向坐标、推进相位、长度/脉动相位）与 `aKind`（0 层流 / 1 翼尖涡丝 / 2 尾流紊流示踪）。每 10 条按 6/3/1 交错，低档 400 条仍为 240/120/40，三档角色配比一致。
- **解析流场**（`AIRFLOW_VERTEX` 的 `airflowCenter`）：相对风方向 A、单位上向 U 与横向 R 构造坐标系；流线中心 = 均匀相对流推送 `A·s` + 一致性涡波（相位取流线世界位置，邻近流线一起弯曲）+ 翼尖涡旋转（涡核位于 ±9.7 m、向下 0.8 m，随 s 略向内收缩并下沉；旋转角 `theta = sideCore·wakeAmt·vortexGain·5.6·(1−e^(−s/25))/(0.085r²+0.8)`，左右反向，涡丝 `vortexGain=1.75`、层流 0.20）+ 机翼后下洗 2.6 m·spanW/机前上洗 0.75 m + 尾流涡。
- **角色**：层流流线在机体前 `s∈[−38, 58] m` 全程推移、摆动幅度为湍流基幅的 0.40；涡丝种子聚在两处涡核周围 0.35–3.2 m，只在机体后 `s∈[2, 58] m` 出现并被涡核旋转卷成螺旋束；尾流紊流示踪摆动 1.75×、尾涡 2.0×，湍流 >2% 后逐渐转为琥珀色。三档均由同一 shader 渲染，无 CPU 逐帧几何更新。
- **时间推进**：`frac = fract(seed.z + uTime·uConveyor)`，`uConveyor = clamp(0.55·|相对风|/96, 0.06, 1.3)`；流线从机前向机后（或顺相对风）连续滑行，端部沿长度方向淡出，不再有旧版粒子回绕造成的跳现。
- **颜色与流速读数**：层流 青 `(0.16,0.55,0.98)` → 青蓝 `(0.15,0.86,0.98)`（按 40→340 m/s 变亮）；涡丝/涡区混入浅青白 `(0.80,0.97,1.0)`（随涡区衰减）；紊流示踪及层流上的小幅湍流暖色向琥珀 `(1.0,0.52,0.12)` 混合（湍流强度、探针能量、相位波共同决定）。片元里横向软边（中心亮、抬升为渐变透明）叠在 NormalBlending、`depthWrite:false`、`toneMapped:false` 的材质上；不透明机体可正确遮挡其后的流线。
- **uTurbEnergy 探针**：`AirflowSystem.update` 每帧在机体周围 24 个固定偏移点采样共享 `sampleWindField`，去均值后的 RMS 归一化到 `12·turbulence`（0..1.5）；仅用于调制摆幅/暖色。均值仍按 `−velocityAir (+ gust)` 精确锚定，`meanRelativeFlowWorldMps` 合同值不变。
- `flags.airflow=false`：`mesh.visible=false`、`instanceCount=0`、`activeCount/airflowStreaks=0`、均值归零、`triangles` 不含气流；`uOpacity=0.58`。

### 14.3 云：更细的云瓣分布 + 无硬边体积感着色

- **每簇 puff 9/6/4 → 14/9/5**（高/中/低档仍按 `puffMul` 1.0/0.72/0.45 缩放）；默认输入下 billboard 实例数 high 1,638 / medium 780 / low 224（旧 1,085 / 495 / 160），仍 < 2,500 测试上限。
- **低层积云分布重写**：1 个核心高塔 + 13 个黄金角肩部圆顶云瓣；共用云底（`altitude − 0.62·thickness`），云瓣半径按 `pow(u,0.72)` 向外增大、顶部高度按圆顶包络下降、半宽从旧 0.27–0.42R 缩小到约 0.10–0.27R（更小更多的花椰菜状云瓣）；核心/肩/边缘的密度与厚度分别随机化。
- **中层高积云**：沿层风方向排布的 9 个更小、更扁的碎云片（半宽约 0.11–0.23R、高度 0.52–1.08×厚度），中心略高、外缘略低。
- **高层卷云**：5 条沿层风断续排布的长条纱幕（沿风向长度 ±0.75R，半宽 0.26–0.40R，`sy ≥ 280`），不再是一排孤立椭圆。
- **顶点 shader**：世界竖直圆柱 billboard 基（去掉自旋）不变；新增 `vP`（`uv*2−1`）、`vHalfSize`、`vPlaneOffsetW`（片元相对云片中心的世界系位移，用于不受拉伸影响的风向条纹采样与真实世界尺度的噪声）；伪球面法线保持。
- **片元 shader**：
  - `boundary = 1 − smoothstep(0.82, 1.0, |p|)` 先于一切：每片在 billboard 边界以内已衰减为 0，**消除旧版被四边形边缘硬切的平顶/直边**（旧截图中云顶平切的主因）。
  - `cloudVolume()`（全片元仍只有 1 次调用，`tests/env/natural-visuals.test.ts` 的计数不变）：低/中层 = 一次 3 八度 FBM + 一次细节值噪声侵蚀（`erosion = (f−0.5)·0.84/1.02 + (df−0.5)·0.34·detailScale·distanceDetail`），`body = 1 − smoothstep(0.32/0.38, 0.94, r + erosion)`，云瓣圆顶厚度 `sqrt(1−r²)` 与密实度分离；`distanceDetail` 在 8→32 km 从 1 衰减到 0.38（远云轮廓更柔、不显噪点）；中层叠加大尺度透光孔洞（`mix(0.42,1.0, holes)`）与更低基座；低层底部轻衰减成软云底。
  - 卷云：在沿风向/横风向世界坐标里取 FBM 与细纤维噪声（随风漂移），椭圆包络 × 纤维条纹 × 密度起伏；结果 `(density, thickness)` 结构与旧合同一致但增加纤维尺度与沿风向拉伸。
  - 光照：解析弦长自阴影（`optical = chord·(0.75+1.45·d0)·selfShadow·shadowScale·2.0`，卷云 0.18 / 高积云 0.82 / 积云 1.0）→ `sunTrans`；天光/暖地面反射按垂直度混合并乘核心遮蔽（厚核 0.40、卷云 0.80）；环境整体偏冷 `(0.92,0.97,1.07)`、加暖阳直射 `sunIntensity·1.0·direct`；前向散射银边只在薄且朝日时出现，加少量冷边 `rim`。
  - 雾/大气：云消光 `0.80/0.90×hazeDensity`，距离雾从 1.2 km 起算（避免近云被雾洗白），地平线融合带不变；入云白化（`uInCloud`）沿用。
  - 透明/排序：`NormalBlending`、`depthWrite:false`、`depthTest:true`、`DoubleSide`、层内远→近排序、层间 renderOrder 20/21/22 不变。
- **未改变的近似**：仍是 billboard 面片，不是体积 raymarch；无真实簇内视差/多次散射/屏幕空间后处理；云影仍是解析切片烘焙。

### 14.4 验证与证据

- **离线 GLSL 编译（新增）**：以 `@webgpu/glslang@0.0.15` 的 wasm 构建，将 `CLOUD_VERTEX/FRAGMENT` 与 `AIRFLOW_VERTEX/FRAGMENT` 去掉 three 注入前缀、转换 `attribute/varying/gl_FragColor` 并加 Vulkan uniform block 与显式 location 后，`compileGLSL(..., 'vertex'/'fragment', true)` 四个全部 **OK**（SPIR-V 310 es 语义）。这是离线语法/类型验证，不等于 WebGL2 驱动实测。
- **CPU 镜像预览（新增，非 WebGL 截图）**：`docs/evidence/environment/flow-cloud/` 下有 5 张 PNG 与 README：用 Node 把新 shader 逐像素移植后渲染真实 `createEnvironment` 的实例与 uniform。云层可见**小云瓣堆积的花椰菜轮廓、软边无平切、明暗受光层次**；气流可见**两束浅青白翼尖涡管 + 层流细线 + 湍流时增多的琥珀尾流示踪**；turb=0 时为纯层流 + 翼尖涡，low 档 + turb=0.8 时 400 条仍保留涡管并出现更多紊乱与暖色。CPU 镜像脚本是 `.workbuddy/` 内临时工具（已被 gitignore），未入库。
- **真实 WebGL/截图限制**：本轮 `msedge.exe --headless=new` 仍以 `0x80000003` 退出（沙箱命名管道受限），CUA 请求 Edge 访问超时，未获授权；**因此没有新的真实 WebGL2 编译日志、截图或 GPU 帧时间**。`docs/evidence/environment/natural/*.png` 是本轮之前的真实 SwiftShader 截图，仅作历史对照。请在可启动浏览器处按 §9 执行预览页/Playwright 补拍。
- **测试**：`npx vitest run --reporter=dot` → **43 files / 328 tests passed**（新增 `tests/env/flow-cloud-upgrade.test.ts` 3 项：流线带几何/实例/预算/角色配比/流场 uniform、云实例数与噪声边界/卷云风向 uniform；新增 `tests/sim/manual-sas.test.ts` 4 项：去风/默认风 180→420+ m/s 加速稳定性、150–420 m/s 配平巡航俯仰率/过载、`manualSasGainDivisor` 动压调度系数；`natural-visuals.test.ts` 三角形等式更新为含 `airflowStreaks × 14 × 2`）。
- **类型与构建**：`npx tsc --noEmit` exit 0；`npx vite build` exit 0（仅有既有 Vite >500 kB 体积提示与字体引用提示）；环境预览包 `public/env/preview.bundle.js` 已用 `node --import ./tests/smoke/support/esbuild-wasm-preload.mjs tests/env/preview/build.mjs` 重建。
- **性能口径**：`drawCallEstimate` 不变（high/medium 10、low 9）；`triangles` high 143,276 / medium 88,776 / low 44,864（含气流 44,800 / 25,200 / 11,200），均在 envMaxTriangles 内。云片数量增加带来的透明混合填充增量与 GPU 帧时间**未测量**（无 WebGL 环境）；若实际帧预算紧张，可先降档（medium/low 的 billboard 数约减半/减至 1/7）或关闭气流/云影。
