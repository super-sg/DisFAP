const ink = '#191a17',
  paper = '#fffdf5',
  orange = '#ad9cf5';
const line = {
  stroke: ink,
  strokeWidth: 3,
  strokeLinejoin: 'round',
  strokeLinecap: 'round',
  fill: paper,
} as const;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
export function Mark() {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" {...line} strokeWidth="2.3">
      {[12, 6, 0].map((y, i) => (
        <path
          key={y}
          transform={'translate(0 ' + y + ')'}
          fill={i === 2 ? orange : i === 1 ? paper : ink}
          d="M2 14 20 4 38 14 20 24Z"
        />
      ))}
    </svg>
  );
}
export function BadgeArt({ index }: { index: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 112 96" {...line} strokeWidth="3">
      <g transform="rotate(-9 56 50)">
        {index === 0 ? (
          <>
            <path d="M56 31V12" />
            <circle cx="56" cy="11" r="6" fill="#ffce57" />
            <rect x="10" y="43" width="92" height="25" rx="7" fill="#4a97bd" />
            <rect x="18" y="27" width="76" height="55" rx="17" />
            <rect x="26" y="37" width="60" height="31" rx="13" fill={ink} />
            <path d="M43 48V57M69 48V57" stroke="#98dcff" strokeWidth="6" />
            <path d="M49 75H63" />
          </>
        ) : index === 1 ? (
          <>
            {range(5).map((i) => (
              <path key={i} d={`M${32 + 12 * i} 7v82M14 ${24 + 12 * i}h84`} strokeWidth="5" />
            ))}
            <rect x="23" y="15" width="66" height="66" rx="8" fill={paper} />
            <rect x="32" y="24" width="48" height="48" rx="6" fill={ink} />
            <path d="M61 30 43 51H55L51 66 70 44H58Z" stroke="#a2ebb1" fill="#a2ebb1" />
          </>
        ) : index === 2 ? (
          <>
            <rect x="24" y="24" width="74" height="60" rx="6" fill={ink} />
            <rect x="14" y="14" width="74" height="60" rx="6" />
            <path d="M14 31H88M24 23h1m7 0h1m7 0h1" />
            <path d="M43 42 31 53 43 63M59 42 71 53 59 63" fill="none" strokeWidth="4" />
          </>
        ) : (
          <>
            <rect x="17" y="23" width="83" height="60" rx="13" fill={ink} />
            <rect x="12" y="16" width="83" height="60" rx="13" />
            <path d="M44 30V62L70 46Z" fill={orange} />
          </>
        )}
      </g>
    </svg>
  );
}
