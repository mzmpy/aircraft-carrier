import { useEffect, useId } from 'react';
import type { EvidenceGrade } from '../shared/contracts';
import { EVIDENCE_GRADE_COLORS, EVIDENCE_GRADE_META, PART_PROVENANCE, SOURCE_CITATIONS } from '../shared/contracts';
import { Sheet } from './Sheet';

const ANCHORS: Array<[string, string]> = [
  ['naming-disclaimer', '命名与声明'],
  ['size-conflict', '尺寸三说冲突'],
  ['p1-p2-readonly', 'P1 / P2 构型对照（只读）'],
  ['evidence-grades', '证据等级与 SIM'],
  ['do-not-claim', '禁止声称与未证实数字'],
  ['copyright-limits', '版权与研究限制'],
  ['all-sources', '全部来源 S1–S15'],
];

const P1_P2_ROWS: Array<[string, string, string]> = [
  ['尾喷口', 'YF-23 式内凹尾槽，非矢量喷口（仅文字参考）', '三组棱角矩形 2D TVC 喷口（S8、S10）'],
  ['腹部进气道', 'caret 式下进气道', '两侧下唇前掠的 DSI 腹进气道（S8）'],
  ['主起落架', '串列双轮主起落架', '并排双轮小车，每侧两轮横向并排（S8）'],
  ['空速管', '机头空速管较显著', '空速管较小；S8 提醒也可能受图像压缩影响'],
  ['涂装可见性', '公开影像中的碎片迷彩/浅色边缘，仅文字参考', '本模型基准灰与浅色共形区仅为示意；色值未实测（SIM）'],
];

const GRADES: EvidenceGrade[] = ['A', 'B', 'C', 'D', 'SIM'];

export function GradeBadge({ grade, label }: { grade: EvidenceGrade; label?: string }) {
  const meta = EVIDENCE_GRADE_META[grade];
  return (
    <span
      className={`grade-badge grade-badge--${grade}`}
      data-evidence-grade={grade}
      title={meta.labelZh}
    >
      <span className="grade-badge__symbol" aria-hidden="true">{meta.symbol}</span>
      <span>{label ?? meta.labelZh}</span>
    </span>
  );
}

function SizeConflictFigure() {
  const uid = useId().replace(/:/g, '');
  const hatchId = `editorial-hatch-${uid}`;
  const scaleM = 18;
  const originX = 80;
  const xAt = (m: number): number => originX + m * scaleM;
  const widths = { sat: 18.898 * scaleM, early: 21.336 * scaleM, large: 27.737 * scaleM };
  const satRight = xAt(18.898);
  return (
    <div className="size-figure">
      <svg
        viewBox="0 0 680 250"
        role="img"
        aria-label="J-36 机长三种公开说法的共享比例尺对比：卫星估计约 18.90 米，早期长度参照至少 21.34 米，体量说法约 27.74 米。"
        style={{ width: '100%', minWidth: '600px', display: 'block' }}
      >
        <defs>
          <pattern id={hatchId} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke="#FFB000" strokeWidth="1.2" opacity="0.85" />
          </pattern>
        </defs>
        <g className="size-figure__grid" stroke="#33403A" strokeWidth="1">
          {[10, 20].map((m) => <line key={m} x1={xAt(m)} y1="28" x2={xAt(m)} y2="202" strokeDasharray="2 5" opacity="0.55" />)}
        </g>
        <g fill="#B8BDB2" fontSize="11.5" fontFamily="var(--font-zh)">
          <text x="24" y="36">卫星估计（S9，B） · 机长≈18.90 m</text>
          <text x="24" y="89">早期长度参照（S1） · ≥ 21.34 m（≥ 70 ft）</text>
          <text x="24" y="139">体量 / 长度说法（S13） · 约 27.74 m（≈ 91 ft）</text>
        </g>
        {/* Bar 1 — satellite estimate, solid oxidised teal. Width is exactly 18.898 m × 18 px. */}
        <rect data-bar="satellite" data-meters="18.898" x={originX} y="44" width={widths.sat} height="24" fill="#64D2C8" />
        <text x="88" y="60.5" fill="#0C0F0E" fontSize="11.5" fontFamily="var(--font-mono)" fontWeight="600">S9 · B</text>
        {/* Editorial ±5–8% uncertainty hatch, not a source error bar. */}
        <rect x={satRight - widths.sat * 0.05} y="41" width={widths.sat * 0.13} height="30" fill={`url(#${hatchId})`} stroke="#FFB000" strokeWidth="0.8" strokeDasharray="3 2" />
        <path d={`M${satRight + widths.sat * 0.08} 56 h10`} stroke="#FFB000" strokeWidth="1" />
        <text x={satRight + widths.sat * 0.08 + 15} y="53" fill="#FFB000" fontSize="11" fontFamily="var(--font-zh)">±5–8% 编辑判断</text>
        <text x={satRight + widths.sat * 0.08 + 15} y="67" fill="#97A298" fontSize="10" fontFamily="var(--font-zh)">非来源误差条</text>
        {/* Bar 2 — early length reference, bone outline + ≥ marker. */}
        <rect data-bar="early" data-meters="21.336" x={originX} y="96" width={widths.early} height="24" fill="rgba(237,231,218,0.04)" stroke="#EDE7DA" strokeWidth="1.2" />
        <text x="88" y="112.5" fill="#EDE7DA" fontSize="11.5" fontFamily="var(--font-mono)">≥ 21.336 m</text>
        <path d={`M${originX + widths.early + 7} 108 h-9 m5 -4 l5 4 l-5 4`} fill="none" stroke="#EDE7DA" strokeWidth="1.2" />
        {/* Bar 3 — larger reported size, dotted/dashed warm ash outline. */}
        <rect data-bar="large" data-meters="27.737" x={originX} y="146" width={widths.large} height="24" fill="rgba(199,184,167,0.05)" stroke="#C7B8A7" strokeWidth="1.2" strokeDasharray="6 4" />
        <text x="88" y="162.5" fill="#C7B8A7" fontSize="11.5" fontFamily="var(--font-mono)">≈ 27.737 m</text>
        {/* Shared metric ruler: every 2 m small tick, 10 m major label. */}
        <line x1={xAt(0)} y1="200" x2={xAt(30)} y2="200" stroke="#64756C" strokeWidth="1" />
        {Array.from({ length: 16 }, (_, i) => i * 2).map((m) => (
          <g key={m}>
            <line x1={xAt(m)} y1="200" x2={xAt(m)} y2={m % 10 === 0 ? 210 : 205} stroke="#97A298" strokeWidth="1" />
            {m % 10 === 0 ? (
              <text x={xAt(m)} y="225" textAnchor="middle" fill="#B8BDB2" fontSize="10.5" fontFamily="var(--font-mono)">{m}{m === 30 ? ' m' : ''}</text>
            ) : null}
          </g>
        ))}
      </svg>
    </div>
  );
}

export interface SourcesSheetProps {
  onClose: () => void;
  focusTarget?: string | null;
  reducedMotion?: boolean;
}

export function SourcesSheet({ onClose, focusTarget = null, reducedMotion = false }: SourcesSheetProps) {
  const focusId = focusTarget === 'size-conflict' ? 'size-conflict' : focusTarget && /^S\d+$/.test(focusTarget) ? `source-${focusTarget}` : focusTarget;

  useEffect(() => {
    if (!focusId) return undefined;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(focusId);
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
      }
    }, 40);
    return () => window.clearTimeout(timer);
  }, [focusId, reducedMotion]);

  const scrollTo = (id: string): void => {
    const el = document.getElementById(id);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  };

  return (
    <Sheet
      sheet="sources"
      titleId="sources-sheet-title"
      testId="sources-sheet"
      eyebrow="EVIDENCE LEDGER · 资料访问日期 2026-12-29"
      title="来源、证据与不确定性"
      closeLabel="关闭来源与说明"
      onClose={onClose}
    >
      <nav className="sheet__nav" aria-label="来源抽屉目录">
        {ANCHORS.map(([id, label]) => (
          <button key={id} type="button" onClick={() => scrollTo(id)}>{label}</button>
        ))}
      </nav>

      <p className="ledger-meta">
        SOURCE LEDGER · 15 ITEMS · 原始标题保留英文原文 · 外链仅在用户点击后打开。
      </p>

      <section id="naming-disclaimer" className="ledger-section">
        <h3>01 / 命名与声明 <span>NAMING &amp; DISCLAIMER</span></h3>
        <p className="lede-copy">
          J-36 为媒体惯称的非官方称谓，未获官方确认；本模型为公开影像的 P2 构型非官方重建。
        </p>
        <blockquote>
          <p>J-36 为非官方称谓；本演示为基于公开影像与报道的程序化外形重建，与任何政府或厂商无关。尺寸、性能与部分细节未经官方确认。</p>
          <p lang="en">Unofficial reconstruction based on publicly available imagery and reporting. Not affiliated with or endorsed by any government or manufacturer. 'J-36' is an unofficial designation.</p>
        </blockquote>
        <p>
          “六代机”是媒体与分析者使用的模糊标签，不是本演示确认的官方分类；其远程/打击/制空角色仍有争议。三维模型固定为 P2，不提供原型切换。
        </p>
      </section>

      <section id="size-conflict" data-testid="size-conflict" className="ledger-section">
        <h3>02 / 尺寸三说冲突 <span>SIZE CONFLICT · SAME SCALE</span></h3>
        <p>
          三说共用同一比例尺（<code>x = 80 + meters × 18</code>，30 m 对应 x=620）。卫星估计来自 Planet Labs 商业卫星影像约 65 ft × 62 ft；
          数值仅为估计，且卫星图拍摄的原型归属不明。
        </p>
        <SizeConflictFigure />
        <p className="figure-note">
          65 ft = 19.812 m；62 ft ≈ 18.898 m；70 ft = 21.336 m；91 ft ≈ 27.737 m。最大与最小说法相差约 47%。
          ±5–8% 为底稿编辑保守判断，不是来源给出的误差条；本模型的 19.812 m / 18.898 m 是 blockout 选择，不是官方精确测量。
        </p>
      </section>

      <section id="p1-p2-readonly" className="ledger-section">
        <h3>03 / P1 / P2 构型对照（只读文字） <span>NO PROTOTYPE SWITCH</span></h3>
        <p className="callout-line">当前三维模型固定为 P2，不提供 P1 切换。P1 仅用于文字对照，不混入三维几何。</p>
        <div className="table-scroll" role="region" aria-label="P1 与 P2 只读文字对照表" tabIndex={0}>
          <table className="p1p2-table">
            <thead>
              <tr><th scope="col">部位</th><th scope="col">P1（2024-12，仅文字参考）</th><th scope="col">本模型 P2（2025-10）</th></tr>
            </thead>
            <tbody>
              {P1_P2_ROWS.map(([part, p1, p2]) => (
                <tr key={part}><th scope="row">{part}</th><td>{p1}</td><td>{p2}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="figure-note">S8（2025-10-28）报道 P2 的设计修改；P1 的尾槽/串列主起等描述仅来自早期公开报道，不作为本三维模型几何。</p>
      </section>

      <section id="evidence-grades" className="ledger-section">
        <h3>04 / 证据等级与 SIM <span>LINEAR GRAMMAR, NOT COLOUR ALONE</span></h3>
        <p>等级是证据强度的视觉语法：颜色、字母、符号、边框线型与 45° SIM 斜纹同时编码，不能只靠颜色区分。</p>
        <div className="grade-legend" data-sim="true">
          {GRADES.map((grade) => {
            const meta = EVIDENCE_GRADE_META[grade];
            return (
              <div key={grade} className={`grade-legend__item grade-legend__item--${grade}`} data-evidence-grade={grade} style={{ color: EVIDENCE_GRADE_COLORS[grade] }}>
                <span className="grade-legend__glyph" aria-hidden="true">{meta.symbol}</span>
                <strong>{grade}</strong>
                <span>{meta.labelZh.replace(/^[A-Z]+\s/, '')}</span>
                <code>{grade === 'SIM' ? 'dashed + 45° hatch' : meta.borderStyle + ' border'}</code>
              </div>
            );
          })}
        </div>
        <p>
          SIM 标记数字是同明示假设下的<strong>模拟输出或参数设定</strong>，不是实机测量。M6 的影像支持仅指“开裂式舵面作减速板并放起落架进场”这一可见行为；30–50° 开度、8–12° 迎角和轨迹剖面均为 SIM。
        </p>
      </section>

      <section id="do-not-claim" className="ledger-section">
        <h3>05 / 禁止声称与未证实数字 <span>DO NOT CLAIM</span></h3>
        <ul className="caution-list">
          <li><strong>未证实传闻：</strong>网传 3×WS-10C 发动机——发动机型号、推力与油耗未经任何官方或实测证实。</li>
          <li>“J-36”不是官方编号，“六代机”不是本演示确认的正式分类；载重、航程、超巡、升限、MTOW、过载与 RCS 均无公开实测数据。</li>
          <li>本页没有真实推力、超巡能力、作战半径、3000 km 级航程或“9G 稳盘”等性能声明；这些数字只在虚构/营销叙事中出现，不能当作证据。</li>
          <li>M1 为分析预期（C · 未证实）；M2/M5 为仿真推演（D · 非实测）；M3 为物理研究（D · 非优势项）；M4 为 WHAT-IF · P2 TVC 假设。只有 M6 的可见减速构型有 A 级影像支持，参数仍是仿真。</li>
          <li>发动机是否三台全矢量、真实 2D 喷口偏航能力、内部结构、传感器频段和材料均未知；界面中的矢量偏角与控制律是 SIM 假设。</li>
        </ul>
      </section>

      <section id="copyright-limits" className="ledger-section">
        <h3>06 / 版权与研究限制 <span>COPYRIGHT &amp; RESEARCH LIMITS</span></h3>
        <ul className="caution-list caution-list--plain">
          <li>本演示的三维外形、线稿、贴图、图标与排版全部程序化原创。不打包、不贴用 TWZ、Planet Labs、社交媒体或任何第三方的照片与卫星影像；不嵌 iframe。</li>
          <li>公开影像有距离、压缩、涂抹、克隆和生成式 AI 增强的风险；S7 的照片被来源自身指出局部疑点，S14 自媒体说法列为反面示例，S15 仅提供基础断言。</li>
          <li>地形、盐湖、云层与大气为物理启发程序化模型，不是真实罗布泊坐标或卫星测绘数据；颜色、涂层、面板和部分比例（±5–8% 编辑判断）均为建模示意。</li>
          <li>资料访问日期为 2026-12-29。部分来源在此日期可达，研究抓取环境对若干域名访问受限；未获取的页面不作补写或推断。外链可能随时间变化。</li>
          <li>P1 只以本抽屉的只读文字存在，不参与三维重建。所有外部链接都需要用户主动点击，并带有 <code>rel="noopener noreferrer"</code>。</li>
        </ul>
      </section>

      <section id="all-sources" className="ledger-section">
        <h3>07 / 全部来源 S1–S15 <span>PRIMARY READING LEDGER</span></h3>
        <p>每条保留原始标题、出版方、作者、发布日期与调研访问日期；点击标题或按钮才会在新标签页打开原网页。</p>
        <ol className="source-list">
          {SOURCE_CITATIONS.map((source) => (
            <li key={source.id} id={`source-${source.id}`} data-testid={`source-${source.id}`} className={`source-card source-card--${source.id}`} data-source-id={source.id}>
              <div className="source-card__id"><span>{source.id}</span><small>{source.id === 'S14' ? '反面示例' : source.id === 'S15' ? '信息有限' : 'SOURCE'}</small></div>
              <div className="source-card__body">
                <h4><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a></h4>
                <p className="source-card__meta">{source.publisher} · {source.author} · 发表 {source.publishedDate} · 访问 {source.accessedDate}</p>
                {source.id === 'S14' ? <p className="source-card__flag">反面示例（未证实自媒体说法，不作事实依据）</p> : null}
                {source.id === 'S15' ? <p className="source-card__flag source-card__flag--neutral">信息有限：仅跨语言链接与基础断言，无尺寸或性能实测数据。</p> : null}
                <p className="source-card__establishes">{source.establishesZh}</p>
                <div className="source-card__links">
                  <a href={source.url} target="_blank" rel="noopener noreferrer" aria-label={`${source.id} 原文（新标签页）`}>打开原始来源 ↗</a>
                  <code>{source.url}</code>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <footer className="ledger-footer">
        <p>已建模部件的证据出处数：{Object.keys(PART_PROVENANCE).length} 项部件记录 · 6 个机动场景 · 15 条来源。</p>
        <p>以上是研究底稿与证据等级的可读入口；不是官方 J-36 数据表。</p>
      </footer>
    </Sheet>
  );
}
