import type { LoadingState } from '../../shared/contracts';
import { P2PlanformSvg } from '../P2PlanformSvg';

export function LoadingOverlay({ boot }: { boot: LoadingState }) {
  const percent = Math.round(Math.min(1, Math.max(0, boot.progress01)) * 100);
  return (
    <div className="boot-overlay" data-testid="loading-overlay" role="dialog" aria-modal="true" aria-label="RANGE-02 启动与加载">
      <div className="boot-overlay__grid" aria-hidden="true" />
      <div className="boot-panel">
        <div className="boot-mark">
          <span className="brand-mark brand-mark--large">R2</span>
          <div><p className="eyebrow">RANGE-02 / FLIGHT TEST RECORDER</p><p className="boot-subject">J-36（非官方称谓） · P2 公开影像重建</p></div>
        </div>
        <div className="boot-blueprint-wrap">
          <P2PlanformSvg className="boot-blueprint" ariaHidden showAnnotations={false} />
          <span className="boot-blueprint__scan" style={{ left: `${percent}%` }} aria-hidden="true" />
          <span className="boot-blueprint__coord">P2 / PLANFORM STUDY · NOT TO SCALE</span>
        </div>
        <div className="boot-progress-block">
          <div className="boot-progress-labels"><span>RECORDER CALIBRATION</span><span>{percent}%</span></div>
          <div
            className="boot-progress"
            data-testid="loading-progress"
            role="progressbar"
            aria-label="记录台初始化进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={`${percent}% · ${boot.labelZh}`}
          >
            <span style={{ width: `${percent}%` }} />
          </div>
          <div className="boot-phase-line"><strong>{boot.labelZh}</strong><span>{boot.detailZh ?? '正在校准记录纸与仪表槽'}</span></div>
          <p className="boot-local-note">完全本地生成 · 不加载第三方照片或卫星影像</p>
        </div>
        <p className="boot-disclaimer">
          J-36 为非官方称谓；本演示为基于公开影像与报道的程序化外形重建，与任何政府或厂商无关。尺寸、性能与部分细节未经官方确认。
        </p>
        <p className="boot-disclaimer boot-disclaimer--en" lang="en">
          Unofficial reconstruction based on publicly available imagery and reporting. Not affiliated with or endorsed by any government or manufacturer.
        </p>
      </div>
    </div>
  );
}
