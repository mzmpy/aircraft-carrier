export interface ProvenanceSubbarProps {
  onOpenSize: () => void;
}

export function ProvenanceSubbar({ onOpenSize }: ProvenanceSubbarProps) {
  return (
    <div className="provenance-bar" aria-label="构型与证据摘要">
      <div className="prov-name">
        <span>非官方称谓</span><i>·</i><strong>P2</strong><i>·</i><span>非官方重建</span>
      </div>
      <div className="prov-features" aria-label="P2 可见构型特征（A 级外形）">
        <span>3× 2D TVC <b data-evidence-grade="A">A</b></span>
        <span>腹 DSI <b data-evidence-grade="A">A</b></span>
        <span>并排双轮主起 <b data-evidence-grade="A">A</b></span>
      </div>
      <button type="button" className="size-conflict-button" data-testid="size-conflict-link" onClick={onOpenSize}>
        <span className="size-conflict-button__long">尺寸：卫星估计 span≈19.81 m · 三说冲突 ›</span>
        <span className="size-conflict-button__short">尺寸有冲突 ›</span>
      </button>
      <span className="terrain-note">程序化地形 · 非真实地理</span>
    </div>
  );
}
