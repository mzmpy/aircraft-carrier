# J-36 公开资料证据底稿（Public-Source Evidence Dossier）

| 项 | 内容 |
|---|---|
| 任务 | t1 — 公开资料调研：J-36 可证外形、细节与机动证据底稿 |
| 编写 | research-analyst（j36-flight-lab） |
| 版本 / 完成日期 | v1.0 / 2026-12-29（UTC+8） |
| 资料访问日期 | 2026-12-29（UTC+8，除另注） |
| 范围 | 仅公开、非涉密资料；不含产品代码 |
| 交付路径 | docs/research/j36-source-dossier.md |

> 一句话：公开影像足以支持一架「大型无尾、三发、背部+腹部三进气道、并列双座、双轮起落架、每翼五片尾缘操纵面」的合理重建；但官方命名、角色、发动机型号、尺寸与任何性能数字均未被确认。任何 3D 演示必须把这些标注为「基于公开影像的非官方重建」。

## 0. 速览（给队长与下游的一页）

1. **命名**："J-36" 是媒体/爱好者根据机身编号前缀使用的**非官方**称谓；中国国防部与官方媒体未确认（TWZ 2024-12-26："There has also been no official comment from the Chinese Ministry of Defense or state media so far."）。另有 "JH-36"（A&SF）等叫法。勿与沈飞较小的双发无尾机 J-XDS/J-50 混淆。
2. **"六代机"** 是模糊的能力集合标签，不是正式标准（TWZ）。
3. **最硬的公开事实（影像可见，A 级）**：无尾、无垂尾/鸭翼/腹鳍；带机头边条的大改型三角/菱形体；**三台发动机**（背部 1 个进气道 + 机腹两侧 2 个进气道，三台发动机纵向排列）；宽座舱盖，**并列双座**（2025-06 地面照见两个 HUD 反光；未官方确认）；前三点起落架，机轮均为双轮；每侧 5 片尾缘操纵面，最外侧为开裂式（split）舵面/减速板；机头两侧各有大型 EO 窗口与 RF 孔径；第一架原型为碎片迷彩。
4. **两架构型显著不同**：P1（2024-12 首现）为 YF-23 式内凹尾槽喷口 + 梯形 caret 下进气道 + 串列双轮主起落架；P2（2025-10 首现）改为 **3 个 2D 推力矢量喷口** + 下进气道改 DSI + 并排双轮主起落架。2026-09 TWZ 称已知至少 4 架、可能 5 架原型，后续影像的架号归属常不清楚。
5. **尺寸**：最直接的测量是 TWZ 2025-11-04 对 Planet Labs 2025-08-27 卫星图的估计：**翼展约 65 ft（19.8 m）、全长约 62 ft（18.9 m）**。这与更早的「至少和 J-20（约 70 ft）一样长」及 A&SF「比 70 ft 的 J-20S 大约 30%」（约 91 ft）**冲突**。本底稿以翼展=1.0 归一化，建议建模全长≈0.95（并保留冲突说明）。
6. **无任何经证实的性能数字**：发动机型号（传 WS-10C）、推力、超音速巡航、升限、作战半径、最大起飞重量、过载、RCS 全部未知；公开的都是分析者的猜测。
7. **机动证据极薄**：公开影像只显示起飞/着陆/通场（放起落架）。**没有任何公开影像显示高过载盘旋、大迎角、过失速或矢量喷口机动**。第 6 节的 9 个候选机动中，只有「开裂式舵面减速进场」是影像直接支持的；其余属「仿真合理性」。
8. **版权**：TWZ 页面图片来自社交媒体用户、Planet Labs 等，受版权保护。**不得打包进应用**；3D 外形与贴图应完全原创程序化生成。

## 1. 方法、可达性与限制（如实记录）

- **web_search 工具不可用**：调用返回 HTTP 401 Authentication Fails（DeepSeek API key invalid）。未重试成功；未使用该工具的结果。
- **改用直接 HTTP 抓取**（Node fetch）：
  - 可达：www.twz.com（含 WordPress REST API，可绕开单页 100,000 字符截断取到全文）、www.airandspaceforces.com、www.defensenews.com、www.navalnews.com、www.flightglobal.com、news.qq.com、www.guancha.cn、www.wikidata.org、www.ecosia.org（返回 Bing 结果但无有效结果）。
  - 不可达 / 超时 / 拦截：en.wikipedia.org、reuters.com、apnews.com、scmp.com、theaviationist.com（Cloudflare 403）、aviationweek.com（403）、thediplomat.com、defenseone.com、breakingdefense.com、iiss.org、csis.org、bbc.com、cnn.com 等。
  - 搜索引擎：Google/Brave/DDG/Startpage 连接失败；Bing 中文版只对部分中文查询返回结果（多轮查询后结果退化为仅匹配首字，不可靠）；GDELT 返回 429 / 连接失败。未获得可用的网页搜索索引。
  - baike.baidu.com 被安全验证拦截，未采用。
- **取全文的透明说明**：TWZ 文章通过其公开 WordPress REST API（https://www.twz.com/wp-json/wp/v2/posts?slug=...&_fields=...）读取，内容与网页正文一致；本底稿引用的所有英文原句均来自该正文。A&SF 同样通过其 WP API 读取全文。
- **图像限制**：本次运行所用模型不支持图像输入（read_image 报错），**无法直接目视核对照片**。曾把 TWZ 正文内嵌的 16 张关键图片下载到 docs/research/_tmp_img/ 做可用性确认（仅临时，已删除，不入库）；所有"可见"描述均来自 TWZ/A&SF 的正文与图注。**建议下游/评审用视觉模型复核剪影与比例**。
- **日期**：文章日期取 WP API 的 date 字段（多为美国东部时间，本稿只显示日期部分）；中文文章取页面 article:published_time。所有 URL 的访问日期均为 2026-12-29（UTC+8）。
- 只使用公开、非涉密材料；未使用任何内部、泄密或付费墙绕过手段。

## 2. 命名、时间线与证据分级

### 2.1 命名注意

- TWZ（2025-01-15）："the larger of the two designs, now being referred to very unofficially by some as the 'J-36' due to its serial number and notional fighter designation progression in China (which we will adopt just for convenience)"。
- 2024-12-26 TWZ 更新："The designation of the new combat aircraft ... has now been reported — albeit unconfirmed — as the J-36. A new photo of the jet shows it with a code number displayed on the forward fuselage, with the first two digits being '36,' although the remainder has been censored."
- A&SF 用 "speculatively dubbed JH-36 by the aviation press for the 'bort' number seen in some images"。
- 中文媒体常用"歼-36"（非官方）。**建议应用内首次出现时写**："J-36（非官方称谓）"或"J-36（媒体惯称，未获官方确认）"。
- 2026-09 TWZ：可能多个原型共用编号 "36011"（"the possibility has now been raised that Chengdu may be using a single serial number (36011) on at least some of the J-36 prototypes"），并称可能出于反情报/误导目的 —— 编号不能当作架号证据。
- 别混淆：同日出现的较小双发无尾机为沈飞 J-XDS/J-50；本底稿只谈成都的 J-36。

### 2.2 时间线（公开报道日期）

| 日期 | 事件（据公开报道） | 证据等级 | 主要来源 |
|---|---|---|---|
| 2024-12-26 | 大型无尾成都飞机影像首次公开：与 J-20S 伴飞、起落架放下；无官方评论；当日编号 "36…" 被部分打码 | A / B | TWZ 2024-12-26 |
| 2025-01-02 | A&SF 引述多位专家/前空军官员：可能是"中型隐身轰炸机"；"JH-36"；五片 flaperon/侧 | B / C | A&SF 2025-01-02 |
| 2025-01-15 | TWZ 长篇分析：平面形状、进气道、尾槽、15+ 片操纵面、SLAR 式孔径等 | C（基于 A） | TWZ 2025-01-15 |
| 2025-03-17 | 第二次被观察到飞行；侧视可见背部 DSI 进气道的鼓包；三发加力 | A / B | TWZ 2025-03-17 |
| 2025-04-07 | 成都厂区附近低空掠道路面进场：放起落架；开裂式舵面当减速板；碎片迷彩；前缘浅色区可能是 EO/IR 窗口；可见 3 个尾喷口 | A | TWZ 2025-04-07 |
| 2025-04-23 | 尾视更清晰：尾槽上方有"花瓣"状结构；有人提出可见两个 HUD 反光 | A / C | TWZ 2025-04-23 |
| 2025-05-31 | 首批正面照：宽大泡泡座舱、并列双座可能性、背部 DSI 鼓包、金色 EO 窗口 | A | TWZ 2025-05-31 |
| 2025-06-06 | 地面停放正面照：两个绿色 HUD 反光；疑似三个弹舱；机头两侧大孔径；图有"涂抹/克隆"疑点 | A（有保留） | TWZ 2025-06-06 |
| 2025-10-28 | 第二架原型：三个 2D 矢量喷口、下进气道改 DSI、主起落架改为并排双轮、空速管变小 | A | TWZ 2025-10-28 |
| 2025-11-04 | Planet Labs 2025-08-27 卫星图：翼展约 65 ft、全长约 62 ft；J-36 出现在罗布泊附近基地 | B | TWZ 2025-11-04 |
| 2025-11-24 | 第二架原型后视/仰视：确认三组 2D 矢量喷口外形 | A | TWZ 2025-11-24 |
| 2026-09-23 | 已知至少 4、可能 5 架原型；第 4 架（7 月）见浅色雷达罩；机背浅色共形天线区；AVIC 展板引发激光武器猜测；五角大楼报告称中国六代机"仍处早期，预计 2035 年服役" | A / B / D | TWZ 2026-09-23 |

> 注意：TWZ 多次强调社交媒体的拍摄日期、地点、是否 AI 增强/手机平滑处理无法完全验证（如 2025-06-06 文章指出尾部与背部进气道附近"may have been 'smudged' or 'cloned out'"，主起落架区域"appears to be manipulated"）。"A 级"只表示"多名可信观察者在公开影像中如此描述"，不等于法证级确认。TWZ 2025-04-23 还提醒"Versions of some pictures of the aircraft that have been deliberately enhanced using generative artificial intelligence (AI) ... are known to be circulating online"。

### 2.3 证据等级图例

| 级别 | 名称 | 含义 | 例 |
|---|---|---|---|
| **A** | 公开影像可见 | 直接出现在公开流传的照片/视频中，经 TWZ/A&SF 等可信观察者描述；来源可能为社交媒体，未经独立法证核验 | 三个尾喷口、每翼五片尾缘操纵面、开裂式舵面 |
| **B** | 可信报道/测量 | 有编辑把关的媒体自身报道、商业卫星测量或可核实的公开报告 | TWZ 对 Planet Labs 卫星图的 65/62 ft 估计；A&SF 的专家访谈 |
| **C** | 分析推断 | 专家基于可见特征做的推断，尚未证实 | "很可能追求超音速巡航"；"设计优先直线性能而非机动性"；"可能是 JH-XX 与重型战斗机之间的混合体" |
| **D** | 猜测/未证实 | 传闻、自媒体、CG/同人、展板解读、无法核实的数字 | 3×WS-10C 传闻；3000 km 作战半径；激光武器；"可变循环发动机" |

## 3. 外形与细节简报（程序化 Three.js 建模用）

> 约定：以下每节先列**可见证据**（带等级和引文），再列**未知/建模选择**。引文均为原文。

### 3.1 总体构型与两架原型机差异（先决定做哪一架！）

TWZ（2025-01-15）："The aircraft features a large modified delta-diamond-winged tailless configuration with prominent leading-edge extensions blending into the nose section seamlessly."；"The lack of tails, canards, and strakes will greatly enhance the aircraft's 'broadband' stealth capabilities."；"the aircraft appears longer and much wider than the J-20"。

**两架已公开原型的关键差异**（这决定模型的细节，务必在 UI 里写明选的是哪一架）：

| 部位 | 原型 1（2024-12-26 首现） | 原型 2（2025-10-28 首现） |
|---|---|---|
| 尾喷口 | 内凹尾槽（trough-like，YF-23 式），位于尾缘内侧上方 | 三个棱角分明的 **2D 推力矢量喷口**（F-22 式），后体上缘重新设计，发动机舱后移至尾缘 |
| 下进气道 | 梯形/caret 式，类 F-22，带分流隔板 | 改为 **DSI**，下唇前掠；"DSIs all around" |
| 背进气道 | DSI（鼓包 + 前倾上唇） | 仍为 DSI |
| 主起落架 | 每侧 **串列双轮**（tandem），大门外翻 | 每侧 **并排双轮**（side-by-side truck），舱门更小 |
| 空速管 | 明显的机头空速管（air data probe） | "less elaborate air data probe"（也可能是压缩伪影） |
| 涂装 | 碎片迷彩（splinter） | 首批图光线差，未看清 |
| 备注 | 初始原型 | 迭代型；TWZ 认为尚不能断定是"进化型"还是"替代构型" |

TWZ 2026-09-23："There are understood to be at least four, and possibly five, J-36 prototypes flying now."；"Whether or not the two recent video clips show the same J-36 prototype is unclear."

> **建模建议**：用 variant: 'P1' | 'P2' 明确切换；P1 无 TVC、P2 有 3 组 2D TVC。不要在同一个模型上混用 P1 的尾槽和 P2 的矢量喷口。

### 3.2 平面形状与比例

**可见 / 报道：**
- 无尾、无垂尾、无鸭翼、无腹鳍（A）。
- "modified delta-diamond" 大三角/菱形翼；"prominent leading-edge extensions blending into the nose section seamlessly"——边条/前缘一直延伸到机头（A/C）。
- 翼身融合，中央机身宽厚；机腹中央"半融合"区域与 J-20 相似（A）。
- 整体 "longer and much wider than the J-20"（C，相对 J-20 的目视判断）。
- 机头很宽（"very broad nose section"），可容纳 "absolutely massive primary array"（C）。
- 尾缘从翼根到翼尖有折线/多片操纵面；翼尖附近为开裂式舵面（A）。
- 进气与排气集中在机腹/机背中轴附近，三个喷口横向排开（A）。

**未知（不要写死）：**
- 前缘后掠角、后缘前掠角、翼面积、翼型、扭转、上反/下反、翼根/翼尖弦长——公开文字均无数字。
- 机翼相对机身的确切高度（上单翼/中单翼/融合体）——照片角度不足，描述只称 "blended"。
- 是否所有原型轮廓一致（P2 的平面形状 TWZ 称 "same overall modified delta design"）。

### 3.3 机头与座舱

**可见：**
- 宽大、与机背模线平滑融合的**泡泡座舱盖**（A）："The canopy is very much streamlined with the top mold line of the forward fuselage."（TWZ 2025-03-17）；"very large and broad bubble canopy"（2025-05-31）。
- **并列双座**：2025-06-06 地面照可见 "green-tinted reflections from two separate heads-up displays (HUDs)"；2025-04-07 视频侧视见 "a single pilot's helmet or ejection seat headrest"；TWZ 2026-09 已直接写 "two-seat, side-by-side cockpit configuration"（A/C，非官方确认）。
- 早期照片 "no frame bows are clearly visible"（C）。
- 第一架原型机头有飞行试验空速管（A）。
- 机头两侧各有两块大孔径：一块像 EO 窗口、一块像 RF 传感器（TWZ 2024-12-26）；2025-05-31 正面照见 "one of the jet's unique large aperture electro-optical windows on the side of the nose... glaring gold"（A）。

**未知：**
- 官方乘员数；单座/无人可能性（A&SF 2025-01-02 曾指出图像不清晰、甚至可能无人；后续影像基本排除了无人）。
- 风挡框架形状、座舱盖开启方式、弹射座椅型号。
- 是否有正前方 IRST/EOTS（TWZ："we don't even see an electro-optical target system"）。
- 机头雷达罩尺寸/材料（P4 浅色雷达罩，TWZ 2026-09）。

### 3.4 进气道（三进气道）

**可见：**
- **三个进气道**：机背中部 1 个 + 机腹靠前两侧 2 个（A）。
- 机背进气道：DSI 构型，"prominent hump and forward-raked upper area"（TWZ 2025-03-17）；"its diverterless supersonic inlet (DSI) 'hump,' which appears very large here"（2025-05-31）。
- 机腹进气道：梯形/平行四边形，"reminiscent of the F-22"；"the lower intakes leveraging a similar gapped/splitter design found on the F-22"（TWZ 2025-01-15）。
- 原型 2：下进气道也改成 DSI，"the lower lips of these intakes also sweep forward"（TWZ 2025-10-28）。
- 三条进气道各自通向 "three separate engines mounted in a row at the rear"（A/C）。

**未知：**
- 进气道尺寸、位置坐标、DSI 鼓包曲线。
- 进气道内部是否 S 形（C：TWZ 提到 serpentine ducts 是隐身设计常识，但未证实 J-36 的具体走向）。
- 中央发动机是否可在巡航时关闭/怠速（C，纯推测）。
- 是否可变几何（未见证据）。

### 3.5 三台发动机与尾喷口

**可见：**
- **三台发动机纵列**（"three separate engines mounted in a row at the rear"）；"uniquely three-engined jet"（A）。
- 原型 1：内凹尾槽喷口，类似 YF-23："exhaust trenches sitting inward of the trailing edge, paired with a lower planar shelf-like arrangement terminating at the upper trailing edge"；2025-04 后视见 "petals extending out over the top of the exhaust trenches"（A）。
- 原型 2：三个棱角分明的 2D 推力矢量喷口："three-pack of 2D thrust vectoring nozzles, similar to those found on the F-22"；"more heavily serrated design"；"engine nacelles being pushed back to the trailing edge"（A）。
- 权衡（C）：2D TVC 增加重量/复杂度、喷口效率不如传统锥形喷口；后向隐身可能受一定影响；但在无尾布局上有助于稳定/操纵与高高度性能。
- 另一种可能（C）："just a lower thrust vectoring 'flap'... not a full 2D exhaust system... seems less likely"（TWZ 2025-10-28）。

**未知：**
- 发动机型号。TWZ 2024-12-26："Unconfirmed rumors point to a powerplant comprising three domestically produced WS-10C turbofans"；TWZ 2025-01-15："We just don't know what engines are installed now."
- 推力、是否带加力、是否有自适应循环、是否三台都矢量。
- 喷口材料、锯齿细节、调节片数量。

### 3.6 起落架

**可见：**
- 前三点式；所有机轮为双轮（A）。
- 原型 1 主起落架：每侧**串列双轮**（tandem two-wheel）；"two tandem wheels on each gear"（TWZ 2025-01-15）；"large, molded, outward-hinging doors for the aircraft's large tandem-wheel main landing gear, as well as two smaller doors for the nose gear bay"（TWZ 2025-06-06）。
- 鼻轮：双轮（"A two-wheeled nose gear is also present"）。
- 原型 2 主起落架：**并排双轮**转向架式（"twin-wheel side-by-side truck arrangement"），需要更深的轮舱，但占地更小、舱门更小（TWZ 2025-10-28）。
- 2025-04-07 进场视频："heavy-duty landing gear deployed, featuring twin wheels on each unit"（A）。
- 起落架舱门为锯齿状/硬边隐身设计（"serrated gear doors"）（A）。

**未知：** 轮距、轴距、轮胎规格、收放顺序、舱门铰链细节。

### 3.7 操纵面

**可见：**
- 每翼 **5 片尾缘操纵面**："five trailing edge control surfaces per wing"（TWZ 2024-12-26）；A&SF："five flaperons on each side of the trailing edge of the wing, heavily deflected to near-vertical in some of the images, and moving independently."
- 最外侧为**开裂式**（split）舵面/襟副翼："prominent split flaps close to the wingtips... used differentially to provide yaw control... as well as deploying simultaneously to serve as air brakes"（TWZ 2024-12-26）；"large twin split ruddervons working as stabilizing airbrakes"（TWZ 2025-04-07）。
- 总数口径不同：TWZ 2024-12-26 称 "a whopping 18 separate segments on the aircraft's trailing edge"；TWZ 2025-01-15 称 "no less than 15 individual segmented control surfaces, with split elevons"；A&SF 说每侧 5 片。→ 这是**计数口径**问题，不是确证数量（见 §5）。
- 中央尾段（尾喷口下方）还有 "additional trailing edge segmented surfaces"（TWZ 2024-12-26）。
- 这些中央/喷口下方的面片 "could potentially be used for semi-thrust vectoring coordination... not confirmed"（C）。
- 原型 2 另有 3 组 2D TVC 喷口（A）。
- 没有任何可见的垂尾、方向舵、鸭翼或腹鳍。

**未知：** 铰链线位置、偏转范围、每片面积、控制分配律、是否真有 "ruddervon" 功能（TWZ 用词），以及开裂面的具体开合方式。

### 3.8 弹舱

**可见 / 报道：**
- 机腹大型中央弹舱（A）：2024-12-26 称 "the weapons bay, which looks similar in configuration with the J-20, although it is likely far deeper and possibly longer"。
- TWZ 2025-01-15："a weapons bay somewhat longer, but far deeper than that found on the J-20 would provide ample space for multiple smaller stores and at least a couple of very large ones."；"Additional side bays... may be possible, although there is no clear evidence of them at this time."
- 2025-06-06 地面照："very strong evidence... two smaller weapons bays that flank the jet's large ventral weapons bay"；舱门向外打开；"two auxiliary bays... especially useful for air-to-air missiles and smaller guided air-to-surface weapons"（A，**但该图存在涂抹/克隆疑点**，TWZ 原文保留）。

**未知：** 弹舱尺寸、挂架/旋转发射架、可挂武器、舱门开合方式、侧弹舱是否所有原型都有。

### 3.9 蒙皮接缝、隐身细节与涂装

**可见：**
- "serrated gear doors, hard angles, and a limited number of them at that"（TWZ 2025-01-15）；锯齿状舱门边缘、硬边、少开口（A）。
- 碎片状迷彩（splinter-type camouflage）——原型 1；背部进气道周围及之后有较浅色面板（A）。
- 前缘浅色区域："lighter-colored areas on portions of the leading edges of the wings indicate the likely presence of apertures for electro-optical/infrared sensors"（C）。
- 可能带镜面类涂层（TWZ："should not be ruled out"）。
- 2026-09：机身浅色雷达罩；背部进气道上方浅色区；"multiple lighter-colored sections that would appear to be additional conformal apertures for various antennas"；进气道周围有浅色矩形轮廓；前缘/后缘为浅色；整体双色调类似 J-20（A/C）。

**未知 / 建模注意：**
- 没有公开的蒙皮分缝图。**不要编造"铆钉级"细节**；用低对比度、与边缘对齐的通用分缝即可，且应在 UI 注明为程序化近似。
- 材料、RAM 涂层、颜色数值未知（只能目测深灰/浅灰）。
- 不要声称任何 RCS 数值。

### 3.10 标记、传感器与天线

**可见：**
- 前机身有编号，"first two digits being '36,'"（其余被打码）；2026-09 提到可能共用 "36011"（A/C）。
- 机头两侧：**EO 窗口 + RF/SLAR 式孔径**各一（TWZ 2024-12-26："two sets of large apertures on either side of the nose. One appears to be an electro-optical window while the other looks like it is for an RF sensor... side-looking airborne radar (SLAR)"；2025-05-31 见金色 EO 窗口）。
- 空速管（P1）；P2 更小（A）。
- 背部进气道浅色区可能是共形天线/BLOS 通信孔径（C，"could be"）。
- 前缘/后缘浅色区可能含天线阵列（C）。
- "Large conformal load-bearing antenna structures are also probably a component"（C）。
- 未见：前视 IRST、EOTS、光电瞄准球；未见明确的天线数量/位置图。

**未知：** 雷达、电子战、数据链、光电系统的具体型号/能力；是否有激光武器（仅 AVIC 展板 CG 猜测，D）。

### 3.11 可见 vs 未知 一览

| 部位 | 可证（A/B） | 未知 / 勿声称 |
|---|---|---|
| 布局 | 无尾、无垂尾、无鸭翼；大改型三角；机头边条 | 具体角度、面积、翼型 |
| 座舱 | 宽泡泡座舱、并列双座（强影像证据） | 官方乘员数、风挡框架、IRST |
| 进气道 | 3 个：背部 1 + 腹部 2；背 DSI；P1 腹 caret → P2 DSI | 尺寸、内部走向、可变几何 |
| 发动机 | 3 台纵列；P1 尾槽 → P2 3×2D TVC | 型号、推力、是否三台都矢量 |
| 起落架 | 前三点；双轮；P1 串列 vs P2 并排 | 轮距/轴距/收放顺序 |
| 操纵面 | 每翼 5 片；外侧开裂式；可差动/减速板 | 铰链、偏角、控制律、总数口径 |
| 弹舱 | 大型中央 + 可能 2 个侧舱（有保留） | 尺寸、挂架、武器 |
| 涂装 | 碎片迷彩（P1）；浅色前缘/雷达罩/共形区 | 色值、材料、RCS |

## 4. 归一化尺寸表与建模坐标建议

### 4.1 有出处的尺寸估计（锚点：翼展 = 1.000）

**锚点来源**：TWZ 2025-11-04 对 Planet Labs 2025-08-27 卫星图的描述："showing it to have a wingspan of approximately 65 feet and an overall length of some 62 feet."（TWZ 在同一文中提醒卫星图的阴影与分辨率会影响判读——该提醒针对 J-XDS 的估计，但对 J-36 同样适用。）

| 项目 | 归一化（span = 1.000） | 米制换算（按 span = 19.81 m） | 推导 | 置信度 |
|---|---:|---:|---|---|
| 翼展（锚点） | **1.000** | 19.81 m（≈65 ft） | 65 ft × 0.3048 | 中（单一来源、商业卫星、约数） |
| 全长 | **0.954** | 18.90 m（≈62 ft） | 62 ÷ 65 = 0.9538 | 中低 |
| 全长 / 翼展 | 0.954 | — | 同上 | 中低 |
| 翼展 / 全长 | 1.048 | — | 65 ÷ 62 | 中低 |
| 另一说：全长 ≥ | ≥1.077 | ≥21.34 m（≥70 ft） | TWZ 2024-12-26："at least as long... The J-20 is close to 70 feet from nose to tail." | 低 |
| 另一说：全长 ≈ | ≈1.40 | ≈27.74 m（≈91 ft） | A&SF："about 30 percent larger than the 70-foot J-20S" → 70×1.3=91 ft；原话未明确是"全长"还是"整体体量" | 低（语义模糊） |
| 每翼尾缘操纵面 | 5 片（离散） | — | TWZ 2024-12-26；A&SF | 中 |
| 尾缘分段总数 | 15–18（口径不同） | — | TWZ 2025-01-15 / 2024-12-26 | 中（数量级可信） |
| 发动机 | 3 台 | — | 多处 | 高（影像） |
| 乘员 | 2（并列） | — | 2025-06 地面照 HUD 反光；TWZ 2026-09 | 中高（非官方） |

**米制推导与不确定度：**
- 65 ft × 0.3048 = **19.812 m**；62 ft × 0.3048 = **18.898 m**；70 ft = 21.336 m；91 ft = 27.737 m。
- TWZ 原文只说 "approximately"；没有给出误差条。**建议把 ±5–8% 作为保守不确定度（±1.0–1.6 m on span）**——这是本底稿的编辑判断，不是来源给出的数字。
- 冲突范围：全长 18.9–27.7 m 的三个数字相差近 47%。在冲突解决前，**3D 模型用归一化比例，并在 UI/文档写明尺寸不确定**。
- 卫星图拍到的到底是哪一架原型机也不清楚（TWZ 未说明），这本身是另一项不确定度。
- 比较锚点（TWZ 原文）：J-16 等 "Flanker" 翼展约 48 ft；F-111 全展开翼展 63 ft；J-20S 约 70 ft 长。

### 4.2 建模默认比例（★ 非测量值，仅为初始 blockout 的「建模选择」）

> 下表数值**不是证据**，是本底稿为了让 Three.js 程序化网格有一个自洽的起点而给出的假设。下游可改；但请保留"非测量"标注。

**坐标约定**：x 向右，y 向上，z 从机头指向机尾；机头 z = 0，翼尖 y = ±0.5，单位 = 翼展。

| 特征 | 建议归一化值 | 备注 |
|---|---|---|
| 全长 | 0.954 | 用 TWZ 卫星估计；备选 1.08 / 1.40 见 §4.1 |
| 最大半翼展 | 0.500 | 锚点 |
| 参考平面形：前缘（翼尖） | z ≈ 0.70，y = ±0.5 | 由 LE 后掠约 54.5° 推得（0.70 ÷ 0.5 = tan 54.5°） |
| 参考平面形：后缘（翼尖） | z ≈ 0.86 | 后缘约前掠 10.6° |
| 翼尖弦长 | ≈0.16 | 0.86 − 0.70 |
| 翼根弦长 | ≈0.954 | 全机长 |
| 参考翼面积 | ≈0.557 span² ≈ 219 m² | (0.954+0.16)/2 × 1.0；**只适用于整机升力面/融合体估算** |
| 机头尖点 | z = 0，宽 ≈0 | 边条从机头延伸到翼前缘 |
| 座舱盖 | z ≈ 0.10–0.26；宽 ≈0.12 | 与机背模线融合；宽度据 "broad" 目测 |
| 机头最大宽度 | ≈0.16–0.20 | "very broad nose"；非测量 |
| 背进气道 | z ≈ 0.28–0.55；宽 ≈0.10 | "mid-fuselage"；鼓包向上 |
| 腹进气道（每侧） | z ≈ 0.22–0.40；中心 y ≈ ±0.13；宽 ≈0.08 | "near the nose... on either side of cockpit" |
| 主起落架 | z ≈ 0.52–0.58；轮距 y ≈ ±0.15 | 目测比例；P1 串列 / P2 并排 |
| 前起落架 | z ≈ 0.12 | 双轮 |
| 尾喷口中心 | z ≈ 0.90–0.954；y = 0, ±0.13 | 3 个，横向排开；P1 内凹槽 / P2 2D TVC |
| 每侧操纵面 | 5 片，沿 z≈0.86–0.954 尾缘分布 | 最外 1–2 片为开裂式；内 3–4 片为升降副翼 |
| 翼型厚度 | 翼根 8–10% 弦长，翼尖 5–6% | 程序化需要的最小厚度 |
| 上反角 | 0° | 无证据，取中性 |

> 上表仅为 blockout。**真正建模时应优先用公开剪影（如 TWZ 头图、俯视卫星图）对轮廓做二次拟合**；本底稿因模型无图像输入无法完成这一步（见 §1）。

### 4.3 给 6-DOF 的参数化占位（★ 非证据，必须单独标注为 simulator assumptions）

公开资料**没有**可用于 6-DOF 的惯性/气动/推进数据。以下是"能用起来"的占位，不是 J-36 的性能：

| 参数 | 占位 | 来源/推导 |
|---|---|---|
| 起飞全重（gross） | 45,000–52,000 kg | TWZ 2025-01-15 分析者猜测："well over 100,000 pounds full gross, possibly approaching 115,000 pounds"；100,000 lb = 45,359 kg，115,000 lb = 52,163 kg。**分析师猜测** |
| 参考翼面积 S | ≈219 m²（若 span=19.81 m） | §4.2 的参考平面形；若改比例要同步改 |
| 总推力 | 自选 T/W 0.7–0.9 → 约 310–415 kN | 仅为仿真配平；例：48 t × 9.80665 × 0.8 ≈ 377 kN，3 台 ≈ 126 kN/台 |
| CLmax（亚音速） | 1.0–1.3 | 通用重型无尾机占位；无公开值 |
| 结构过载限制 | 6–7 g（占位） | 无公开值；**不要声称是 J-36 的过载** |
| 控制面偏转 | 升降副翼 ±25°，开裂式 ±50° | 通用占位 |
| TVC | 仅 P2：±15°（俯仰）/ ±10°（偏航） | 通用占位；P1 无 TVC |
| 滚转惯量 | 由质量分布估算 | 需建模 |

> 建议代码里把这些放在 simAssumptions 里，UI 上明确写 "Simulator assumptions — not published J-36 performance"。

## 5. 可信来源之间的分歧与未决问题

1. **尺寸（最大分歧）**：
   - TWZ 2025-11-04 卫星测量：span ≈65 ft、length ≈62 ft → 全长 ≈0.954 span。
   - TWZ 2024-12-26："imagery suggests it is at least as long" as J-20（≈70 ft）→ ≥1.077 span。
   - A&SF 2025-01-02："about 30 percent larger than the 70-foot J-20S" → ≈91 ft ≈1.40 span。
   - 三者互不相容（差 47%）。可能原因：早期目测/透视误差、卫星测量误差、"30 percent larger" 的语义（体量 vs 长度）、卫星图拍到的原型不确定。**未决**。
2. **角色定位**：重型/超重型战斗机 vs 中型/区域隐身轰炸机 vs 战斗轰炸机/指挥节点 vs 新类别。
   - TWZ 2025-01-15：可能同时承担 JH-XX 与下一代重型战斗机角色；"Definitively declaring any new highly advanced platform a 'bomber' in 2025 is also an uninformed simplification"。
   - A&SF 2025-01-02：专家更倾向 "medium-range bomber"（类 FB-22 的隐身中型轰炸机）；"The aircraft could also be 'a technology demonstrator, or even a fighter. We just can't tell at this point,' an industry expert said."
   - TWZ 2026-09：基本设计 "optimized for straight-line performance, combat radius, and payload rather than maneuverability and agility"。
   - TWZ 2026-09 引 Rupprecht 转述 Yang Wei：可成为 "theater-level deep-penetration command combat aircraft"，一种新类别。
3. **尾缘操纵面数量**：每翼 5 片（TWZ/A&SF）vs 全机 15 片（TWZ 深度）vs 全机 18 段（TWZ 初报）。很可能是计数口径差异（是否把喷口附近/中央的段算进去）。**采用"每翼 5 片 + 中央/喷口下另有分段"来描述**。
4. **尾喷口构型**：P1 的内凹尾槽 vs P2 的 3 个 2D TVC 喷口；P2 是"进化型"还是"替代构型"未定；TVC 是完整 2D 还是 "lower thrust vectoring flap" 未定。**不能把 P2 特征套到 P1**。
5. **主起落架**：P1 串列双轮 vs P2 并排双轮。初次报道的 "twin-wheel main landing gear"（2024-12-26）措辞不明确，深度文章澄清为 tandem。
6. **下进气道**：P1 caret/F-22 式 vs P2 DSI。不要只写一种。
7. **乘员**：早期（2024-12 至 2025-01）不能确定单人/双人/无人；2025-06 的 HUD 反光与 2026-09 报道基本确立并列双座。但**官方从未确认**。A&SF 早期甚至提出可能是无人（该说法后被后续影像弱化）。
8. **侧弹舱**：2025-01 说"无清晰证据"；2025-06 地面照 "very strong evidence" 两个侧舱——但该照片本身有涂抹疑点。**保留**。
9. **是否"六代机"**：TWZ 认为 "6th generation" 只是模糊标签；官方无确认。
10. **性能与动力**：发动机型号、推力、超巡、升限、航程、最大起飞重量、过载——全部未知或仅分析师猜测。
11. **原型数量/编号**：至少 4 架、可能 5 架（2026-09）；"36011" 可能多架共用。
12. **激光武器**：仅 AVIC 展板与 CG 视频引发的猜测（TWZ 明确说 "not immediately clear how official... or whether they at all reflect real planned capabilities"）；**D 级**。

**未决问题（Open Questions）**：
- 官方命名/服役编号？是否有官方计划？
- 实际尺寸到底是多少？（需更可靠的公开测量或官方数据）
- 三台发动机型号/推力？为何三发？
- 能否超巡？升限？航程？载弹量？
- P2 的 TVC 是三台全矢量吗？偏转轴？
- 是否已有武器投放/弹舱开启试验？
- 是否已有量产/服役时间表？（五角大楼 2025 年报告：预计 2035 年服役——是评估，不是事实）
- 各架原型机的具体特征矩阵？

## 6. 候选机动：公开证据 vs 仿真合理性

> 前提：公开影像中 J-36 只出现于起飞、进场、通场（gear down），**没有任何公开证据显示高机动动作**。以下 9 个候选机动按"该构型是否合理"排序，并明确区分证据。

### 总表

| # | 机动 | 构型相关性 | 公开证据 | 仿真合理性 |
|---|---|---|---|---|
| M1 | 高空超音速巡航 / 持续冲刺 (supercruise dash) | 三发、大三角、低阻、大内部容积 | **C**（分析预期） | 合理（需假设推力） |
| M2 | 跃升 / 能量管理爬升 (zoom climb) | 高推重比假设、高升限预期 | **D** | 合理（通用） |
| M3 | 持续高过载水平盘旋 (sustained high-G turn) | 大翼载、无尾、飞翼布局 → 不利 | **D**；TWZ 认为设计不优先机动性 | 可做但不应"炫技" |
| M4 | 大迎角急转 / 过失速抬头 (high-AoA break / post-stall) | 需 TVC（仅 P2）、静不稳定 | **D** | 仅"what-if"；无 TVC 可能失控 |
| M5 | 滚转反转 / S 形机动 (roll reversal) | 开裂式舵面差动、无垂尾 | **D** | 合理（需控制律假设） |
| M6 | 开裂式舵面减速进场 (split-ruddervon airbrake approach) | 外翼开裂面、双轮起落架 | **A**（2025-04-07 视频） | 合理，且有影像支持 |
| M7 | 低空高速冲刺 (low-level dash) | 低阻、结构强度未知 | **A 仅限低空通场**；冲刺为 D | 视觉演示可用，勿称战术 |
| M8 | 矢量喷口慢速通场 / 短距着陆 (slow-speed TVC pass) | P2 的 2D TVC | 硬件 A/B，行为 D | 合理（仅 P2） |
| M9 | 远程巡航 / 久航 (long-range cruise/loiter) | 大内部容积、三发、高燃油系数 | **C**（角色推断） | 合理（需油耗模型） |

### M1 高空超音速巡航 / 持续冲刺（supercruise dash）
- **构型相关性**：三台发动机、低阻无尾大三角、大内部容积 → 适合长航程高速巡航。
- **公开证据（C）**：TWZ 2025-01-15："it's safe to say that China is looking for a long-range aircraft capable of sustaining supercruise ... for longer than any other aircraft currently disclosed." 这是分析预期，**没有公开证据证明 J-36 已实现超巡**，更没有 Mach 数。
- **仿真合理性**：可做。假设：12–15 km，Mach 1.3–1.6，n≈1，不开加力。用推力/阻力平衡决定能否维持；UI 标 "analyst expectation, not confirmed"。

### M2 跃升 / 能量管理爬升（zoom climb）
- **相关性**：三发的推力余量可能支持大角度爬升（推测）。
- **公开证据（D）**：无。
- **仿真**：通用能量机动。示例：8 km、Mach 1.1 进入，拉 2–3 g 抬头到 40–50°，看动能换势能。**不要给"实际升限"数字**；TWZ 的 "above 50,000 ft / just over 60,000 ft" 是分析者猜测。

### M3 持续高过载水平盘旋（sustained high-G turn）
- **相关性**：飞翼/无尾大翼载布局通常不利于持续过载；TWZ 明确说设计师 "opted for better straight-line performance, combat radius, and payload over traditional fighter maneuverability"。
- **公开证据（D）**：无任何盘旋/过载影像。
- **仿真**：可做，但应保守（CLmax 1.0–1.3、结构限制 6–7 g 占位）；预期速度快速衰减、半径大。**不应宣传为 J-36 的强项**。

### M4 大迎角急转 / 过失速抬头（high-AoA break / post-stall）
- **相关性**：只有 P2 的 2D TVC 可能提供一定 post-stall 控制；TWZ 说 TVC 通常 "provides additional maneuverability throughout different areas of the flight envelope... including, in many cases, in the post-stall regime"。
- **公开证据（D）**：无公开过失速/大迎角机动影像。
- **仿真**：标为 "what-if with P2 TVC"。无 TVC 的 P1 很可能在 25–35° AoA 附近失控或需限制。需要有非线性气动模型，否则无意义。

### M5 滚转反转 / S 形机动（roll reversal）
- **相关性**：开裂式外侧舵面差动产生偏航/滚转；无垂尾。
- **公开证据（D）**：无（只有舵面偏转的静态影像）。
- **仿真**：合理。5–8 km、Mach 0.9，滚转 60–90° 后反向；注意惯性耦合与荷兰滚。

### M6 开裂式舵面减速进场（split-ruddervon airbrake approach）★ 证据最强
- **相关性**：外翼开裂式舵面。
- **公开证据（A）**：TWZ 2025-04-07："with its heavy-duty landing gear deployed, featuring twin wheels on each unit, and with its large twin split ruddervons working as stabilizing airbrakes, also clearly visible." 2024-12-26 也指出外翼 split flaps "deploying simultaneously to serve as air brakes"。
- **仿真**：起落架放下、低速、约 8–12° AoA、开裂面 30–50°；这是最"有据可依"的演示场景（也最能展示模型细节）。

### M7 低空高速冲刺（low-level dash）
- **相关性**：低阻外形；结构/飞控未知。
- **公开证据**：**A 仅限 2025-04 的低空进场通场**（"sweeps low over a freeway just outside the airfield perimeter"），不是"冲刺"；"低空突防"是 D。
- **仿真**：可做视觉演示（100–300 m、Mach 0.8–0.95）；**不要暗示这是其战术角色**。

### M8 矢量喷口慢速通场 / 短距着陆（slow-speed TVC pass）
- **相关性**：P2 的 3 个 2D TVC 喷口。
- **公开证据**：TVC 硬件为 A（2025-10-28、2025-11-24）；使用 TVC 的机动行为为 D。
- **仿真**：仅 P2；起落架放下、低速、用 TVC 做俯仰/偏航控制。注意"推力损失/重量增加"。

### M9 远程巡航 / 久航（long-range cruise / loiter）
- **相关性**：大内部容积 → 高燃油系数；三发耗油；"very large combat radius is clearly a top goal"（TWZ）。
- **公开证据（C）**：纯角色推断；TWZ 的 1,500–2,000 miles 是 "would be highly beneficial" 的期望，不是实测。
- **仿真**：10–12 km、Mach 0.8 巡航；做燃油流量与航程演示。**勿显示具体航程数字为事实**。

> 不推荐/不建议作为"证据"的：眼镜蛇、Kulbit、落叶飘等过失速动作（D）；"高 G 稳盘 9G"之类具体数字（无来源）；用 TVC 做"超机动表演"（仅 P2 的 what-if）。

## 7. 不要声称的内容、未证实性能数字与图片版权

### 7.1 Do-not-claim list

- ❌ "J-36 是中国官方编号/正式名称"。→ 用 "J-36（非官方）"。
- ❌ "官方确认的第六代战斗机"。→ 没有官方确认；"六代机"是模糊标签。
- ❌ "它是轰炸机/战斗机/截击机"（任一确定性说法）。→ 说"角色存在争议"。
- ❌ 精确尺寸（例如"翼展 19.8 m、机长 18.9 m"当作事实）。→ 说"商业卫星影像估计约…，与其他估计冲突"。
- ❌ 发动机型号、推力、台数以外的参数（例如"3×WS-10C"）→ 传闻。
- ❌ 超巡/最大速度/Mach 数、升限、航程/作战半径、最大起飞重量、过载极限、RCS 值。
- ❌ "已经服役/小批量生产/2035 年服役"（五角大楼 2035 是评估）。
- ❌ "装备激光武器"（只有展板+CG 猜测）。
- ❌ "三台发动机都带矢量喷口"（只有外观证据显示 P2 有三个 2D TVC 喷口；内部是否全矢量未知）。
- ❌ "所有原型都有 TVC / 都是并排双轮主起落架"。
- ❌ 把同人 CG、AI 增强图、手机平滑图当作照片证据。
- ❌ 把 J-36 与 J-XDS/J-50（沈飞，双发）混为一谈。
- ❌ 把本底稿的"建模默认比例"或"6-DOF 占位"当作真实数据。

### 7.2 流传的未证实性能/规格数字

| 数字 / 说法 | 出处 | 状态 |
|---|---|---|
| 3 台 WS-10C | TWZ 2024-12-26 "Unconfirmed rumors" | 未证实 |
| 最大起飞重量 "well over 100,000 lb, possibly approaching 115,000 lb" | TWZ 2025-01-15 分析者猜测 | 仅分析猜测 |
| 超音速巡航、Mach 1–2 之间、"well under" 2、可能低于 1.5 | TWZ 2025-01-15 分析预期 | 仅推断 |
| 升限 "above 50,000 ft... just over 60,000 ft" | TWZ 2025-01-15 分析预期 | 仅推断 |
| 作战半径 "upwards of 1,500 miles... 2,000 miles extremely attractive" | TWZ 2025-01-15 分析预期 | 仅推断（愿望值） |
| "比 70 ft 的 J-20S 大约 30%"（≈91 ft） | A&SF 2025-01-02 专家说法 | 与卫星估计冲突，未证实 |
| 作战半径 3000 km；三台变循环发动机；"机动性极其出色" | 腾讯新闻自媒体"国平视野" 2025-01-01 | 猜测/营销式，**不要采用** |
| 激光武器跟踪系统 "*00 kW"、<380 kg | AVIC 展板（经 TWZ 转述） | 与 J-36 是否装备无关；CG 渲染；D |
| "36011" 编号 | 公开影像 | 可能多架共用（TWZ 2026-09） |
| 至少 4 架、可能 5 架原型 | TWZ 2026-09 | 报道性估计 |
| 2035 年服役 | 五角大楼年度报告（经 TWZ 2026-09 引用） | 评估/预测，非事实 |

### 7.3 图片与内容版权约束

- TWZ 文章中的图片大多**来自第三方社交媒体用户**（X/微博等），其余为 Planet Labs 商业卫星影像、TWZ 自制图；**版权归原权利人**，TWZ 的刊载不构成对我们的再授权。
- Planet Labs 卫星影像受商业许可限制，**不得复制、再分发**。
- AVIC 展板与 CG 视频受版权保护，且不是证据。
- **应用里不得打包任何未授权图片**：不要下载后放进 assets，也不要通过 canvas 截图转存。若必须用图，只用明确 CC0/公有领域/自有素材，并保留署名。
- 允许：在说明/致谢中以文字列出处名与链接；短引用原文（注明出处）。
- **建议**：3D 外形与贴图 100% 程序化原创；UI 中加"资料与致谢"页，列出来源链接与"非官方重建"免责声明。若在 UI 里显示 "36011" 编号，注明"仅据公开影像的试验编号"。
- 本底稿 §1 提到的临时图片已在分析后删除，未入库。

## 8. 来源清单（访问日期：2026-12-29，UTC+8）

| # | 出版方 / 作者 | 标题（原文） | 日期 | URL | 它确立了什么 |
|---|---|---|---|---|---|
| S1 | TWZ / Thomas Newdick | China Stuns With Heavy Stealth Tactical Jet's Sudden Appearance (Updated) | 2024-12-26 | https://www.twz.com/air/china-stuns-with-heavy-stealth-tactical-jets-sudden-appearance | 首现；五片尾缘面/18 段；三进气；YF-23 式尾槽；双轮主起；机头孔径；空速管；无官方评论；"J-36" 非官方 |
| S2 | TWZ / Tyler Rogoway | What China's Next Generation Stealth Jet Reveal Really Means | 2025-01-15 | https://www.twz.com/air/what-chinas-next-generation-stealth-jet-reveal-really-means | 最详细的构型分析：平面形、进气道、尾槽、15 段、SLAR、载重/航程/超巡均为猜测 |
| S3 | TWZ / Tyler Rogoway | China's J-36 Tailless Stealth Fighter Seen Flying For Second Time | 2025-03-17 | https://www.twz.com/air/chinas-j-36-heavy-stealth-fighter-seen-flying-for-second-time | 第二次飞行；侧视；DSI 鼓包；三发加力；座舱与机背融合 |
| S4 | TWZ / Thomas Newdick | China's J-36 Tailless Fighter Zips Over Road On Landing Giving Us Our Best Look Yet | 2025-04-07 | https://www.twz.com/air/chinas-j-36-tailless-fighter-zips-over-road-on-landing-giving-us-our-best-look-yet | 低空进场视频：起落架、开裂式舵面作减速板、碎片迷彩、浅色前缘、三喷口 |
| S5 | TWZ / Joseph Trevithick | New Views Of China's Next Generation Fighters | 2025-04-23 | https://www.twz.com/air/new-views-of-chinas-next-generation-fighters | 尾槽"花瓣"；HUD 反光可能性（Rupprecht）；提示 AI 增强图流传 |
| S6 | TWZ / Tyler Rogoway | China's J-36 Very Heavy Stealth Tactical Jet Photographed Head-On For First Time | 2025-05-31 | https://www.twz.com/air/chinas-j-36-very-heavy-stealth-tactical-jet-photographed-head-on-for-first-time | 首批正面照：宽泡泡座舱；DSI 鼓包；金色 EO 窗口；腹进气道 |
| S7 | TWZ / Joseph Trevithick | This Could Be Our Best View Yet Of China's J-36 Very Heavy Stealth Tactical Jet | 2025-06-06 | https://www.twz.com/air/this-could-be-our-best-view-yet-of-chinas-j-36-very-heavy-stealth-tactical-jet | 地面照：双 HUD；三个弹舱证据；两侧大孔径；同时指出图像有涂抹/克隆疑点 |
| S8 | TWZ / Tyler Rogoway | China's Massive J-36 Stealth 'Fighter' Gets Major Design Tweaks With Second Prototype | 2025-10-28 | https://www.twz.com/air/chinas-massive-j-36-tailless-fighter-gets-major-design-tweaks-with-second-prototype | 第二架：3×2D TVC；下进气道改 DSI；并排双轮主起；空速管变小 |
| S9 | TWZ / Joseph Trevithick | China's New Tailless Stealth Fighters Both Appear At Secretive Test Base | 2025-11-04 | https://www.twz.com/air/chinas-6th-generation-stealth-fighters-both-appear-at-secretive-test-base | 卫星图：span≈65 ft、length≈62 ft；罗布泊基地；与 J-16/F-111/J-20 比较 |
| S10 | TWZ / Tyler Rogoway | China's J-36 Tailless Stealth Jet's New Thrust Vectoring Nozzles Seen From Behind | 2025-11-24 | https://www.twz.com/air/chinas-j-36-heavy-tactical-jets-new-thrust-vectoring-nozzles-seen-from-behind | 确认 3 组 2D TVC 外形；与 P1 尾槽对比；TVC 利弊 |
| S11 | TWZ / Joseph Trevithick | China's Recent J-36 Heavy Stealth Tactical Jet Testing Offers New Insights Into Its Evolving Design | 2026-09-23 | https://www.twz.com/air/chinas-recent-j-36-heavy-stealth-tactical-jet-testing-offers-new-insights-into-its-evolving-design | 至少 4–5 架原型；浅色雷达罩；共形天线区；36011 疑问；激光猜测；"直线性能优先"；2035 评估 |
| S12 | TWZ 分类页 | J-36 | 持续更新 | https://www.twz.com/category/j-36 | 该系列全部报道入口 |
| S13 | Air & Space Forces Magazine / John Tirpak | Experts: New Chinese Combat Aircraft Likely a Medium-Range Bomber | 2025-01-02 | https://www.airandspaceforces.com/new-chinese-combat-aircraft-medium-range-bomber/ | "JH-36"；比 70 ft J-20S 大 30%；五片 flaperon/侧；三进气道；专家对角色/动力的分歧 |
| S14 | 腾讯新闻 / 国平视野（自媒体） | 成飞新军机称"歼-36"，迄今最好的六代战机，能执行空战和对地攻击 | 2025-01-01 13:41 (+08) | https://news.qq.com/rain/a/20250101A04ULH00 | **反面例子**：3000 km 作战半径、变循环发动机等未证实说法；不可作为证据 |
| S15 | Wikidata | Chengdu J-36 (Q131567332) | — | https://www.wikidata.org/wiki/Q131567332 | 仅有跨语言链接与"首飞 2024-12-26"等基础断言；无尺寸/性能 |

**附：TWZ 原文中列出的比较锚点**（可用于 UI 的比例参照）：J-20 长约 70 ft；J-16 等 Flanker 翼展约 48 ft；F-111 全展开翼展 63 ft；J-20S 约 70 ft。

## 附录 A：关键引文（原文）

> 供模型/文案直接引用时校对；每条都注明了出处编号。

- "The aircraft features a large modified delta-diamond-winged tailless configuration with prominent leading-edge extensions blending into the nose section seamlessly." — S2
- "The lack of tails, canards, and strakes will greatly enhance the aircraft's 'broadband' stealth capabilities." — S2
- "The trailing edge of the aircraft features no less than 15 individual segmented control surfaces, with split elevons, offering yaw control and air braking, for the outboard sections." — S2
- "five trailing edge control surfaces per wing. These include prominent split flaps close to the wingtips." — S1
- "There appears to be a whopping 18 separate segments on the aircraft's trailing edge." — S1
- "a twin-wheel side-by-side truck arrangement" — S8
- "we see two tandem wheels on each gear" — S2
- "three-pack of 2D thrust vectoring nozzles, similar to those found on the F-22" — S10
- "exhaust trenches sitting inward of the trailing edge, paired with a lower planar shelf-like arrangement terminating at the upper trailing edge" — S2
- "The canopy is very much streamlined with the top mold line of the forward fuselage." — S3
- "green-tinted reflections from two separate heads-up displays (HUDs) are plainly visible" — S7
- "very large and broad bubble canopy" — S6
- "prominent hump and forward-raked upper area" — S3
- "the lower lips of these intakes also sweep forward" — S8
- "showing it to have a wingspan of approximately 65 feet and an overall length of some 62 feet" — S9
- "about 30 percent larger than the 70-foot J-20S" — S13
- "the imagery suggests it is at least as long. The J-20 is close to 70 feet from nose to tail." — S1
- "There has also been no official comment from the Chinese Ministry of Defense or state media so far." — S1
- "Unconfirmed rumors point to a powerplant comprising three domestically produced WS-10C turbofans" — S1
- "we just don't know what engines are installed now" — S2
- "it's safe to say that China is looking for a long-range aircraft capable of sustaining supercruise ... for longer than any other aircraft currently disclosed." — S2
- "The basic design is certainly optimized for straight-line performance, combat radius, and payload rather than maneuverability and agility." — S11
- "There are understood to be at least four, and possibly five, J-36 prototypes flying now." — S11
- "the possibility has now been raised that Chengdu may be using a single serial number (36011) on at least some of the J-36 prototypes" — S11
- "with its heavy-duty landing gear deployed, featuring twin wheels on each unit, and with its large twin split ruddervons working as stabilizing airbrakes" — S4
- "very strong evidence, based on the open doors that are visible, of the presence of two smaller weapons bays that flank the jet's large ventral weapons bay" — S7
- "areas around the rear end of the aircraft and its dorsal inlet look as though they may have been 'smudged' or 'cloned out' to some degree" — S7
- "the term '6th generation' fighter is often thrown around, but that should be viewed as more of a nebulous bucket of capabilities" — S2
- "there is a lot we do not know about these aircraft" — S2

## 附录 B：建模检查表（给程序化外形实现者）

**必做（有证据）**
- [ ] 无尾、无垂尾、无鸭翼；边条从机头延到翼前缘。
- [ ] 三进气道：背部 DSI（鼓包+前倾唇）+ 腹部两侧。P1=caret，P2=DSI。
- [ ] 三喷口；P1=内凹尾槽（上方有"花瓣"片）；P2=三个 2D 矢量喷口。
- [ ] 每翼 5 片尾缘面；最外侧开裂式；可差动（yaw）和同时开（airbrake）。
- [ ] 前三点起落架，全部双轮；P1 主轮串列，P2 主轮并排。
- [ ] 宽泡泡座舱盖，并列双座（两个 HUD 反光可做细节）。
- [ ] 机头两侧 EO 窗 + RF 孔径（金色/深色）。
- [ ] P1 碎片迷彩 + 浅色前缘/背进气道周边浅色区；P2 的浅色雷达罩（第 4 架）可做变体。
- [ ] 弹舱：中央大舱；可选两个侧舱（注明证据有保留）。
- [ ] 机头空速管（P1）。
- [ ] 锯齿状舱门边、硬边、少开口。
- [ ] 前机身 "36…" 编号（可选，注明非官方）。

**不要做（无证据）**
- [ ] 不要画垂尾/腹鳍/鸭翼/翼尖小翼。
- [ ] 不要画外挂武器/副油箱（未见）。
- [ ] 不要给 P1 加矢量喷口。
- [ ] 不要声称 RCS/性能。
- [ ] 不要用第三方图片贴图。
- [ ] 不要把"建模默认比例"当成测量值呈现。

**UI 免责声明建议（中文/English）**
- "J-36 为非官方称谓；本演示为基于公开影像与报道的程序化外形重建，与任何政府或厂商无关。尺寸、性能与部分细节未经官方确认。"
- "Unofficial reconstruction based on publicly available imagery and reporting. Not affiliated with or endorsed by any government or manufacturer. 'J-36' is an unofficial designation."

---

*底稿结束。若需复核：请按 §8 的 URL 重新访问（2026-12-29 时可达），并优先用视觉模型核对 §3 的照片描述。*
