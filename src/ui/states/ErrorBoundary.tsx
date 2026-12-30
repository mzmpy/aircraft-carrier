import { Component, type ErrorInfo, type ReactNode } from 'react';

export interface ErrorBoundaryProps { children: ReactNode; onError?: (error: Error, info: ErrorInfo) => void; }
interface ErrorBoundaryState { error: Error | null; }

/** React render-error safety net. The live orchestrator may report upward via onError. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    this.props.onError?.(error, info);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div className="error-boundary-fallback" role="alert" aria-label="界面渲染故障">
        <p className="eyebrow">FAULT // REACT ERROR BOUNDARY</p>
        <h2>记录台遇到异常，已安全暂停</h2>
        <p>界面组件在渲染时抛出错误。请重新载入页面；已接入的飞行状态保存在编排器中，刷新前不会继续推进。</p>
        <pre>{this.state.error.message}</pre>
        <button type="button" className="primary-button" onClick={() => window.location.reload()}>重新载入记录台</button>
      </div>
    );
  }
}
