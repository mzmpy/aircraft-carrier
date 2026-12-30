import { P2PlanformSvg } from './P2PlanformSvg';

/** Static, honest shell-preview composition. No telemetry, no fake aircraft render. */
export function StagePreview() {
  return (
    <>
      <div className="stage-art" aria-hidden="true">
        <span className="range-ring range-ring--xl" />
        <span className="range-ring range-ring--lg" />
        <span className="range-ring range-ring--md" />
        <span className="range-axis range-axis--h" />
        <span className="range-axis range-axis--v" />
        <span className="stage-ruler stage-ruler--top" />
        <span className="stage-ruler stage-ruler--left" />
      </div>

      <div className="stage-id-plate" aria-hidden="true">
        <span className="eyebrow">FIG. P2-01 / PLANFORM</span>
        <span>ORTHO · PUBLIC-IMAGERY STUDY</span>
      </div>
      <div className="stage-view-plate" aria-hidden="true">
        <span>VIEW / PLAN</span>
        <span>NORTH ↑</span>
      </div>

      <div className="stage-planform-wrap" aria-hidden="true">
        <P2PlanformSvg className="stage-planform" ariaHidden showAnnotations />
      </div>

      <div className="stage-spec-strip" aria-label="P2 构型静态说明（非遥测）">
        <div><span className="spec-code">CONFIG</span><strong>P2</strong><small>固定构型 · 无切换器</small></div>
        <div><span className="spec-code">NOZZLES</span><strong>3 × 2D TVC</strong><small>A 级外形 · 控制律 SIM</small></div>
        <div><span className="spec-code">INLET</span><strong>DSI × 3</strong><small>背 1 · 腹 2</small></div>
        <div><span className="spec-code">SPAN EST.</span><strong>19.812 m</strong><small>卫星估计 ±5–8% 判断</small></div>
      </div>

      <div className="stage-caption">
        <div className="stage-caption__line"><span className="stage-caption__rule" aria-hidden="true" />
          <span className="eyebrow">SHELL PREVIEW / 3D + PHYSICS PORTS OFFLINE</span>
        </div>
        <p>当前为<b>二维程序化构型示意</b>，不是飞行照片，也不是实时遥测。接入三维端口后，这里由真实画布接管。</p>
      </div>

    </>
  );
}
