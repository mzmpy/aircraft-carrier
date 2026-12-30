export function PausedBadge({ paused }: { paused: boolean }) {
  if (!paused) return null;
  return (
    <div className="paused-badge" data-testid="paused-badge" role="status" aria-live="polite">
      <span className="paused-badge__icon" aria-hidden="true">❚❚</span>
      <span>已暂停</span>
      <small>HOLD</small>
    </div>
  );
}
