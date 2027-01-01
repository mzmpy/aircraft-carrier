import { Sheet } from './Sheet';

const KEY_GROUPS: Array<{ title: string; rows: Array<[string, string]> }> = [
  {
    title: '姿态与油门 FLIGHT',
    rows: [
      ['W / ↑', '推杆低头（焦点在舞台）'],
      ['S / ↓', '拉杆抬头（焦点在舞台）'],
      ['Shift + W / S（或 ↑ / ↓）', '小杆量 0.2（20%）：推杆 / 拉杆，按住保持；适合平稳爬升到高空'],
      ['Shift + A / D（或 ← / →）', '小杆量 0.2：左滚 / 右滚；普通键仍为满杆 ±1'],
      ['A / ←  ·  D / →', '左滚 / 右滚（焦点在舞台）'],
      ['Q / E', '左偏航 / 右偏航（焦点在舞台）'],
      ['= / PageUp', '油门增加 · 按住 0.45 /s'],
      ['- / PageDown', '油门减少 · 按住 0.45 /s'],
      ['X', '加力开关（油门 < 85% 不产生加力推力）'],
      ['B  ·  G', '减速板开关 · 起落架收/放'],
    ],
  },
  {
    title: '模式与视角 SYSTEMS',
    rows: [
      ['P', '暂停 / 继续'],
      ['R', '复位当前场景'],
      ['C', '循环机位：cinematic → chase → flyby → orbit → nose'],
      ['L', '证据透视（Evidence Lens）'],
      ['M', '手动接管（已在手动时不再切换）'],
      ['O', '气流示踪开关'],
    ],
  },
  {
    title: '资料与帮助 REFERENCE',
    rows: [
      ['H / ?', '打开或关闭本帮助'],
      ['Esc', '关闭最上层抽屉；无抽屉时中止运行/暂停中的机动并改出（recover=true）'],
      ['Tab / Shift+Tab', '在抽屉内循环焦点；关闭后回到触发按钮'],
    ],
  },
]; 

export function HelpSheet({ onClose, runtimeAvailable = false }: { onClose: () => void; runtimeAvailable?: boolean }) {
  return (
    <Sheet
      sheet="help"
      titleId="help-sheet-title"
      testId="help-sheet"
      eyebrow="OPERATOR CARD · RANGE-02"
      title="飞行操作与键盘图例"
      onClose={onClose}
    >
      <p className="sheet-lead">
        本页记录 RANGE-02 的统一键位。焦点保护：字符键在文本输入框、下拉框或抽屉内不会触发飞行；
        方向键仅在三维舞台聚焦时接管。触控用户可以改用纸带下方的模式按钮、部件清单与手动触控控件。
      </p>
      <div className="keyboard-grid">
        {KEY_GROUPS.map((group) => (
          <section key={group.title} className="help-group" aria-label={group.title}>
            <h3>{group.title}</h3>
            <dl className="key-list">
              {group.rows.map(([key, desc]) => (
                <div key={key} className="key-row">
                  <dt><kbd>{key}</kbd></dt>
                  <dd>{desc}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <section className="help-note" aria-labelledby="help-preview-title">
        <h3 id="help-preview-title">{runtimeAvailable ? '当前运行边界' : '壳层预览的边界'}</h3>
        <p>
          {runtimeAvailable
            ? '当前为实装运行态：三维机体、大气场景、相机导演、键盘/触控输入与 HUD 由同一固定步长飞行循环驱动；所有遥测均为 6-DOF 仿真输出（非实机测量）。'
            : '当前是界面基座：按钮、模式、滑杆和抽屉操作会落在真实的应用状态上，但飞行物理、三维机体与大气环境尚未接入。'
          }
        </p>
        {!runtimeAvailable ? (
          <p>
            遥测槽保持 <code>--</code>，直到整合层把真实的 <code>FlightRuntimePort</code> 与 <code>ScenePort</code> 接上。
          </p>
        ) : null}
        <p>
          所有机动徽标、来源、尺寸冲突与不确定性文字都直接读取冻结的共享契约；本界面不复制或改写这些结论。
        </p>
      </section>
    </Sheet>
  );
}
