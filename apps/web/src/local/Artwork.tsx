const ink = '#191a17',
  paper = '#fffdf5',
  lavender = '#ad9cf5';
const line = {
  stroke: ink,
  strokeWidth: 3,
  strokeLinejoin: 'round',
  strokeLinecap: 'round',
  fill: paper,
} as const;
export function Mark() {
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" {...line} strokeWidth="2.3">
      {[12, 6, 0].map((y, i) => (
        <path
          key={y}
          transform={'translate(0 ' + y + ')'}
          fill={i === 2 ? lavender : i === 1 ? paper : ink}
          d="M2 14 20 4 38 14 20 24Z"
        />
      ))}
    </svg>
  );
}

export function BadgeArt({ index }: { index: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.15"
      style={{ flexShrink: 0 }}
    >
      <circle cx="24" cy="24" r="22" fill="var(--orange, #c1afff)" fillOpacity=".22" stroke="none" />
      {index === 0 ? (
        Array.from({ length: 9 }, (_, i) => (
          <ellipse key={i} cx="24" cy="24" rx="7" ry="19" transform={`rotate(${i * 20} 24 24)`} />
        ))
      ) : index === 1 ? (
        Array.from({ length: 6 }, (_, i) => (
          <rect key={i} x="10" y="10" width="28" height="28" rx="3" transform={`rotate(${i * 15} 24 24)`} />
        ))
      ) : index === 2 ? (
        Array.from({ length: 5 }, (_, i) => (
          <path key={i} d="M6 16 24 7 42 16 24 25Z" transform={`translate(0 ${i * 4})`} />
        ))
      ) : (
        Array.from({ length: 7 }, (_, i) => (
          <path key={i} d="M6 15C18 -3 30 33 42 15" transform={`translate(0 ${i * 3})`} />
        ))
      )}
    </svg>
  );
}
