import { useEffect, useId, useRef, useState } from 'react';

interface GlossaryEntry { key: string; term: string; zh: string; definitionZh: string; simCaveatZh: string; }

const GLOSSARY: readonly GlossaryEntry[] = [
  { key: 'aoa', term: 'AoA', zh: '迎角', definitionZh: '气流方向与机身轴线之间的夹角（迎角）；正迎角通常产生升力。', simCaveatZh: 'SIM：由 6-DOF 气动模型输出，不是实机测量。' },
  { key: 'beta', term: 'β', zh: '侧滑角', definitionZh: '来流速度相对机体对称面的侧向夹角。', simCaveatZh: 'SIM：由风场与 6-DOF 运动状态计算，不是实机传感器读数。' },
  { key: 'nz', term: 'n_z', zh: '法向过载', definitionZh: '机体系法向的比力加速度，以 g 为单位；用于描述机体/乘员承受的法向载荷。', simCaveatZh: 'SIM：气动力/推力与质量惯性假设下的仿真值，非实测过载包线。' },
  { key: 'tas', term: 'TAS', zh: '真空速', definitionZh: '飞行器相对周围空气的真实速度（true airspeed），不同于地面速度或表速。', simCaveatZh: 'SIM：读自 FlightState.airspeedMps；风可能使其与地速不同。' },
  { key: 'mach', term: 'Mach', zh: '马赫数', definitionZh: '真空速与当地声速之比（M = TAS / a）。', simCaveatZh: 'SIM：当地 ISA 声速来自仿真大气模型；高空气动参数均为假设。' },
  { key: 'alt', term: 'AGL / MSL', zh: '离地高度 / 海拔', definitionZh: 'AGL 为相对程序化地形表面的离地高度；MSL 为相对平均海平面的海拔。', simCaveatZh: 'SIM：地形是程序化生成（非真实地理），高度并非实测；悬空/接触判断仅作仿真。' },
  { key: 'tvc', term: 'TVC', zh: '推力矢量控制', definitionZh: '偏转发动机喷流方向以产生附加俯仰/偏航力矩的控制方式；P2 外形为三喷口 2D TVC。', simCaveatZh: 'P2 三喷口 2D 外形为影像支持证据；控制律、角度与效果均为 SIM 假设，非已验证性能。' },
  { key: 'dsi', term: 'DSI', zh: '无附面层隔道超声速进气道', definitionZh: '利用鼓包压缩流场代替附面层隔道的超声速进气道；P2 为背 1 + 腹 2 的 DSI 布局。', simCaveatZh: 'SIM：可见外形按公开影像重建；进气道性能与流量未建模为已验证数据。' },
  { key: 'sat', term: 'SAT', zh: '卫星估计', definitionZh: '以公开卫星/影像像素比例估计尺寸或外形的方法；本作给出冲突的尺寸说法与编辑区间。', simCaveatZh: 'SIM：19.812 m / 18.898 m 等尺寸是带 ±5–8% 判断区间的 blockout，非官方精确测量。' },
];

/** NFR-010: keyboard-focusable, clickable glossary popover with Esc close and focus return. */
export function GlossaryControl() {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const popoverId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open]);
  return (
    <div className="glossary-control">
      <button
        ref={triggerRef}
        type="button"
        className="header-text-button glossary-trigger"
        data-testid="glossary-open"
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label="术语说明：迎角、侧滑、过载、速度与外形缩写"
        onClick={() => setOpen((value) => !value)}
      >术语</button>
      {open ? (
        <section id={popoverId} className="glossary-popover" data-testid="glossary-popover" role="dialog" aria-modal="false" aria-labelledby={titleId}>
          <header className="glossary-popover__head">
            <div><span className="eyebrow">GLOSSARY / SIM EXPLAINER</span><h2 id={titleId}>术语与仿真含义</h2></div>
            <button type="button" className="text-button glossary-close" data-testid="glossary-close" onClick={() => { setOpen(false); triggerRef.current?.focus({ preventScroll: true }); }}>关闭</button>
          </header>
          <p className="glossary-lead">以下为阅读仪表时的术语提示。所有带 SIM 的说明都指仿真假设与限制，不代表 J-36 实机性能或官方数据；Esc 或“关闭”返回。</p>
          <dl className="glossary-list">
            {GLOSSARY.map((entry) => (
              <div key={entry.key} className="glossary-row" data-glossary={entry.key}>
                <dt><strong>{entry.term}</strong> · {entry.zh}</dt>
                <dd>{entry.definitionZh}<small>{entry.simCaveatZh}</small></dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}
    </div>
  );
}
