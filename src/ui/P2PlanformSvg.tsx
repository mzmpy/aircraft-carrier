import { useId } from 'react';

export interface P2PlanformSvgProps {
  className?: string;
  testId?: string;
  ariaLabel?: string;
  ariaHidden?: boolean;
  showAnnotations?: boolean;
}

const PLANFORM_POINTS = '100,10 130,52 158,92 190,136 190,164.8 166,170 144,175 124,179 114,181.7 86,181.7 76,179 56,175 34,170 10,164.8 10,136 42,92 70,52';
const INNER_PLANFORM = '100,23 125,58 150,95 177,136 177,157 150,163 119,170 100,174 81,170 50,163 23,157 23,136 50,95 75,58';

/**
 * Original P2 planform study derived from the blockout anchor polygon in the
 * visual direction. Pure vector; never a photograph or a flight data source.
 */
export function P2PlanformSvg({
  className,
  testId,
  ariaLabel = 'P2 无尾改型三角翼平面示意：宽机头、背部 DSI、双腹 DSI、三组矩形 2D 喷口与外侧开裂尾缘。',
  ariaHidden = false,
  showAnnotations = true,
}: P2PlanformSvgProps) {
  const uid = useId().replace(/:/g, '');
  const skinId = `p2-skin-${uid}`;
  const glassId = `p2-glass-${uid}`;
  return (
    <svg
      className={className}
      viewBox="0 0 440 420"
      data-testid={testId}
      role={ariaHidden ? undefined : 'img'}
      aria-hidden={ariaHidden ? true : undefined}
      aria-label={ariaHidden ? undefined : ariaLabel}
      focusable="false"
    >
      <defs>
        <linearGradient id={skinId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2d3934" />
          <stop offset="0.48" stopColor="#1a2420" />
          <stop offset="1" stopColor="#111816" />
        </linearGradient>
        <linearGradient id={glassId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#263e3a" />
          <stop offset="1" stopColor="#0b1513" />
        </linearGradient>
      </defs>

      {showAnnotations ? (
        <g className="planform-annot" fill="none" stroke="#8d9b93" strokeWidth="0.7" opacity="0.72">
          <path d="M95 54 H345 M95 47 V61 M345 47 V61" />
          <path d="M72 84.5 V299.1 M66 84.5 H78 M66 299.1 H78" />
          <path d="M321 154 H355 M327 237 H355 M310 281 H355" />
          <g fill="#B8BDB2" stroke="none" fontSize="9" letterSpacing="0.08em">
            <text x="220" y="45" textAnchor="middle">SPAN 19.812 m · SATELLITE EST. B</text>
            <text x="59" y="192" textAnchor="middle" transform="rotate(-90 59 192)">LENGTH 18.898 m · BLOCKOUT</text>
            <text x="360" y="152">DORSAL DSI</text>
            <text x="360" y="162" fill="#64D2C8">+ 2× VENTRAL DSI</text>
            <text x="360" y="235">3× 2D NOZZLE</text>
            <text x="360" y="246" fill="#FFB000">P2 TVC OUTLINE · A</text>
            <text x="360" y="279">SPLIT TRAILING</text>
            <text x="360" y="289">EDGE · 2× LEAVES</text>
            <text x="220" y="392" textAnchor="middle" fill="#97A298">NOT TO SCALE · SHAPE STUDY ONLY</text>
          </g>
        </g>
      ) : null}

      <g transform="translate(95 72) scale(1.25)">
        {/* Outer airframe — the frozen blockout anchor polygon. */}
        <polygon points={PLANFORM_POINTS} fill={`url(#${skinId})`} stroke="#d4cfbf" strokeWidth="0.8" strokeLinejoin="miter" />
        <polygon points={INNER_PLANFORM} fill="none" stroke="#98A69D" strokeWidth="0.32" opacity="0.38" />
        <line x1="100" y1="14" x2="100" y2="181.7" stroke="#D8D1C0" strokeWidth="0.35" strokeDasharray="2.2 3" opacity="0.36" />

        {/* Leading-edge strakes and shoulder lines. */}
        <path d="M100 24 L78 76 M100 24 L122 76 M21 153 L43 108 M179 153 L157 108" fill="none" stroke="#BCC5BC" strokeWidth="0.35" opacity="0.34" />
        <path d="M48 132 L152 132 M52 112 L148 112" fill="none" stroke="#89978E" strokeWidth="0.28" opacity="0.25" />

        {/* Wide bubble canopy and twin HUD glints. */}
        <ellipse cx="100" cy="45" rx="8.6" ry="15" fill={`url(#${glassId})`} stroke="#AEB8AE" strokeWidth="0.6" />
        <path d="M92.5 46 C94 53 98 57 100 57.5 M107.5 46 C106 53 102 57 100 57.5" fill="none" stroke="#D8D1C0" strokeWidth="0.32" opacity="0.65" />
        <line x1="100" y1="31" x2="100" y2="59" stroke="#D8D1C0" strokeWidth="0.25" opacity="0.4" />
        <rect x="95.1" y="38" width="2.2" height="3.4" fill="#9ED18B" opacity="0.86" />
        <rect x="102.7" y="40.5" width="2.2" height="3.4" fill="#9ED18B" opacity="0.86" />

        {/* Dorsal DSI bump and two ventral DSI inlets (P2 configuration). */}
        <ellipse cx="100" cy="82" rx="6.8" ry="13.5" fill="#0b1412" stroke="#6FB8B0" strokeWidth="0.55" />
        <ellipse cx="100" cy="79" rx="3.1" ry="8.2" fill="#060b0a" stroke="#64D2C8" strokeWidth="0.3" opacity="0.78" />
        <polygon points="69,68 82,72 80,86 67,82" fill="#0c1513" stroke="#64D2C8" strokeWidth="0.45" opacity="0.9" />
        <polygon points="131,68 118,72 120,86 133,82" fill="#0c1513" stroke="#64D2C8" strokeWidth="0.45" opacity="0.9" />
        <path d="M72 72 L78 74 M128 72 L122 74" fill="none" stroke="#9DB8B0" strokeWidth="0.35" opacity="0.7" />

        {/* Five-station trailing-edge rhythm: inner elevon hinge ticks + split outer leaves. */}
        {[47, 65, 83, 101, 119, 137, 153].map((x) => (
          <line key={x} x1={x} y1={x === 101 || x === 119 ? 163 : 152 + Math.abs(100 - x) * 0.12} x2={x} y2={x < 86 || x > 114 ? 172 : 181.7} stroke="#A9B3AA" strokeWidth="0.32" opacity="0.45" />
        ))}
        <polygon points="10,164.8 34,170 41,153 19,148" fill="rgba(255,176,0,0.07)" stroke="#D5A03B" strokeWidth="0.5" />
        <polygon points="190,164.8 166,170 159,153 181,148" fill="rgba(255,176,0,0.07)" stroke="#D5A03B" strokeWidth="0.5" />
        <path d="M18 160 L24 151 M23 164 L30 154 M29 166 L35 157 M182 160 L176 151 M177 164 L170 154 M171 166 L165 157" fill="none" stroke="#D5A03B" strokeWidth="0.35" opacity="0.75" />
        <line x1="42" y1="153" x2="30" y2="168.5" stroke="#E7B245" strokeWidth="0.45" />
        <line x1="158" y1="153" x2="170" y2="168.5" stroke="#E7B245" strokeWidth="0.45" />

        {/* Three rectangular 2D nozzles, left(-X) / centre / right(+X). */}
        {[76.6, 100, 123.4].map((cx) => (
          <g key={cx}>
            <rect x={cx - 5.1} y="175.6" width="10.2" height="8.5" fill="#070b0a" stroke="#C9C3B4" strokeWidth="0.55" />
            <line x1={cx} y1="176.6" x2={cx} y2="183.2" stroke="#FFB000" strokeWidth="0.45" opacity="0.8" />
            <path d={`M${cx - 3.6} 176.2 L${cx - 3} 178 M${cx + 3.6} 176.2 L${cx + 3} 178`} stroke="#8A978F" strokeWidth="0.32" />
          </g>
        ))}
        <line x1="100" y1="6.5" x2="100" y2="12.5" stroke="#D4CFBF" strokeWidth="0.7" />
      </g>
    </svg>
  );
}
