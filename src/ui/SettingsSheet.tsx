import type { AppAction, AppState } from '../shared/contracts';
import { Sheet } from './Sheet';

export interface SettingsSheetProps {
  state: AppState;
  dispatch: (action: AppAction) => void;
  onClose: () => void;
}

export function SettingsSheet({ state, dispatch, onClose }: SettingsSheetProps) {
  const reduceSelected = state.motionPreference === 'reduce';
  return (
    <Sheet
      sheet="settings"
      titleId="settings-sheet-title"
      testId="settings-sheet"
      eyebrow="PREFERENCES · LOCAL ONLY"
      title="显示、动态与本地偏好"
      onClose={onClose}
    >
      <p className="sheet-lead">
        偏好只保存在本机 <code>j36-flight-lab:prefs:v1</code>，不会上传。画质、时间倍率、动态偏好与 HUD 开关在下次打开记录台时恢复；
        不保存任何“已读免责声明”状态。
      </p>
      <div className="settings-list">
        <div className="setting-row">
          <div>
            <h3><label htmlFor="motion-preference-select">动态偏好</label></h3>
            <p>系统跟随 <code>prefers-reduced-motion</code>；减少动态会禁用位移型过渡，并把默认机位固定在稳定追踪。</p>
          </div>
          <select
            id="motion-preference-select"
            data-testid="motion-preference-select"
            value={state.motionPreference}
            onChange={(event) => dispatch({ type: 'SET_MOTION_PREFERENCE', preference: event.target.value as AppState['motionPreference'] })}
          >
            <option value="system">跟随系统</option>
            <option value="reduce">减少动态</option>
            <option value="full">完整动效</option>
          </select>
        </div>
        <div className="setting-row">
          <div>
            <h3>减少动态快捷开关</h3>
            <p>当前生效：<strong>{state.reducedMotionEffective ? '是 · 位移与自动动效已停止' : '否 · 允许克制的仪表过渡'}</strong></p>
          </div>
          <button
            type="button"
            className="toggle-button"
            data-testid="reduced-motion-toggle"
            aria-pressed={reduceSelected}
            onClick={() => dispatch({ type: 'SET_MOTION_PREFERENCE', preference: reduceSelected ? 'full' : 'reduce' })}
          >
            <span className="toggle-led" aria-hidden="true" />
            {reduceSelected ? '已减少动态' : '减少动态'}
          </button>
        </div>
        <div className="setting-row">
          <div>
            <h3>中央光学叠加</h3>
            <p>只控制画布上的靶场光学准线与速度矢量标注；不会隐藏右侧遥测舱或常驻 SIM / 非官方标识。</p>
          </div>
          <button
            type="button"
            className="toggle-button"
            data-testid="hud-visible-toggle"
            aria-pressed={state.hudVisible}
            onClick={() => dispatch({ type: 'SET_HUD_VISIBLE', visible: !state.hudVisible })}
          >
            <span className="toggle-led" aria-hidden="true" />
            {state.hudVisible ? '叠加开启' : '叠加隐藏'}
          </button>
        </div>
        <div className="setting-row setting-row--meta">
          <div>
            <h3>三维端口状态</h3>
            <p>
              {state.runtimeAvailable
                ? '整合层已报告运行端口可用；遥测只展示端口返回的 FlightState。'
                : 'SHELL PREVIEW：飞行物理、机体与环境尚未接入。数值槽显示 --，不使用演示数字。'}
            </p>
          </div>
          <span className={`status-chip ${state.runtimeAvailable ? 'status-chip--ok' : 'status-chip--preview'}`}>
            {state.runtimeAvailable ? 'RUNTIME ATTACHED' : 'SHELL PREVIEW'}
          </span>
        </div>
      </div>
      <details className="settings-details">
        <summary>关于本地字体与离线资源</summary>
        <p>
          排版使用随项目本地打包的 Chakra Petch（拉丁展标与编号）、Sometype Mono（数字、单位与证据码）与 Noto Sans SC（中文正文）。
          页面不加载外部字体、照片、卫星影像或遥测上报；唯一的外链是用户点击后才会打开的来源原文。
        </p>
      </details>
    </Sheet>
  );
}
