import { useState } from 'react';
import type { AppErrorInfo, AppState, FlightState } from '../../shared/contracts';
import { P2PlanformSvg } from '../P2PlanformSvg';

export interface ErrorOverlayProps {
  error: AppErrorInfo;
  state: AppState;
  telemetry: FlightState | null;
  onRetryBoot: () => void;
  onRetryQuality: () => void;
  onResetFlight: () => void;
  onOpenSources: () => void;
}

function diagnosticsFor(error: AppErrorInfo, state: AppState, telemetry: FlightState | null): string {
  return JSON.stringify({
    app: 'range-02-j36-flight-lab',
    schemaVersion: 1,
    error,
    quality: state.quality,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    stepIndex: telemetry?.stepIndex,
    timeSimS: telemetry?.timeSimS,
    timestampIso: new Date().toISOString(),
  }, null, 2);
}

/** FAULT REPORT panel: diagnostic table, recovery actions and original blueprint. */
export function ErrorOverlay({ error, state, telemetry, onRetryBoot, onRetryQuality, onResetFlight, onOpenSources }: ErrorOverlayProps) {
  const [manualCopy, setManualCopy] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'manual'>('idle');
  const canLower = error.canRetryQuality && state.quality !== 'low';
  const nextQuality = state.quality === 'high' ? 'medium' : 'low';
  const copy = async (): Promise<void> => {
    const text = diagnosticsFor(error, state, telemetry);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        setCopyState('copied');
        setManualCopy(null);
        return;
      }
    } catch {
      // Clipboard permission can be denied; expose selectable text below instead.
    }
    setManualCopy(text);
    setCopyState('manual');
  };
  return (
    <div className="error-overlay" data-testid="error-overlay" role="alertdialog" aria-modal="true" aria-labelledby="error-overlay-title" aria-describedby="error-overlay-message">
      <div className="fault-report">
        <div className="fault-report__main">
          <p className="eyebrow fault-code">FAULT // {error.code.toUpperCase()}</p>
          <h2 id="error-overlay-title">{error.titleZh}</h2>
          <p id="error-overlay-message" className="fault-message">{error.messageZh}</p>
          {error.diagnosticDetail ? <pre className="fault-detail">{error.diagnosticDetail}</pre> : null}
          {error.code === 'webgl-unavailable' ? (
            <p className="fault-retry-note" data-testid="error-retry-note">重试初始化会重新载入页面，再次探测 WebGL2 三维加速；本地偏好与资料仍可阅读。</p>
          ) : null}
          {error.code === 'context-lost' ? <p className="context-lost-notice" data-testid="context-lost-notice">图形上下文已丢失；物理循环保持暂停，重建成功前不会继续推进。</p> : null}

          <dl className="fault-table">
            <div><dt>画质档位</dt><dd>{state.quality.toUpperCase()}</dd></div>
            <div><dt>当前模式</dt><dd>{state.mode.toUpperCase()}</dd></div>
            <div><dt>步数 stepIndex</dt><dd>{telemetry ? telemetry.stepIndex : '--'}</dd></div>
            <div><dt>仿真时间</dt><dd>{telemetry ? telemetry.timeSimS.toFixed(2) + ' s' : '--'}</dd></div>
            <div><dt>可恢复</dt><dd>{error.recoverable ? '是 · 保留资料与诊断' : '否'}</dd></div>
            <div><dt>错误码</dt><dd>{error.code}</dd></div>
          </dl>

          <div className="fault-actions">
            <button type="button" className="primary-button" data-testid="error-retry-boot" onClick={onRetryBoot} title={error.code === 'webgl-unavailable' ? '重新载入页面并再次探测三维加速' : undefined}>重试初始化</button>
            {canLower ? <button type="button" className="secondary-button" data-testid="error-retry-quality" onClick={onRetryQuality}>降低一档至 {nextQuality} 并重试</button> : null}
            {error.canResetFlight ? <button type="button" className="secondary-button" data-testid="error-reset-flight" onClick={onResetFlight}>复位飞行并恢复</button> : null}
            <button type="button" className="secondary-button" data-testid="error-copy-diagnostics" onClick={() => { void copy(); }}>复制诊断 JSON</button>
            <button type="button" className="text-button" data-testid="error-open-sources" onClick={onOpenSources}>打开来源与说明</button>
          </div>
          {copyState === 'copied' ? <p className="copy-status" role="status">诊断信息已复制到剪贴板。</p> : null}
          {copyState === 'manual' && manualCopy ? (
            <label className="manual-copy">
              <span>剪贴板不可用；请手动选择并复制以下只读诊断文本：</span>
              <textarea readOnly value={manualCopy} rows={8} aria-label="诊断 JSON，只读" />
            </label>
          ) : null}
        </div>
        <div className="fault-report__figure" aria-label="原创 P2 俯视示意线稿">
          <P2PlanformSvg className="error-blueprint" testId="error-blueprint-svg" showAnnotations={false} ariaLabel="原创 P2 俯视示意线稿，用于说明机体平面形，不是照片或官方图纸。" />
          <div className="fault-figure-caption"><span className="eyebrow">ORIGINAL VECTOR / P2 PLANFORM</span><p>原创 P2 俯视示意，不是公开照片、卫星影像或官方蓝图。</p></div>
        </div>
      </div>
    </div>
  );
}
