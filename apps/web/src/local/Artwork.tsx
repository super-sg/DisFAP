const ink = '#191a17',
  paper = '#fffdf5',
  orange = '#ff632c';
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
function Spark({ x, y, size = 1, color = ink }: { x: number; y: number; size?: number; color?: string }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${size})`}
      fill={color}
      d="M0 -23Q2 -3 18 0Q2 3 0 23Q-2 3 -18 0Q-2 -3 0 -23Z"
    />
  );
}
export function Computer() {
  return (
    <svg viewBox="0 0 580 452" aria-hidden="true" {...line}>
      <defs>
        <pattern id="dots" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(30)">
          <circle cx="2" cy="2" r="1" stroke="none" fill={ink} />
        </pattern>
        <pattern id="lined" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(42)">
          <path strokeWidth="1" d="M1 0V4" />
        </pattern>
      </defs>
      <path
        d="M91 379C38 339 99 300 208 297S505 298 522 346 420 419 294 423 139 410 91 379Z"
        fill="url(#dots)"
        stroke="none"
      />
      <path
        d="M217 335C92 337 127 302 84 308S57 351 117 355M405 278C552 273 556 343 483 343S419 324 405 374"
        fill="none"
        strokeWidth="5"
      />
      <g transform="translate(132 68) rotate(-5 142 145)">
        <path d="M30 233V285Q30 293 39 294L258 299 316 275V236Z" fill={ink} />
        <path d="M13 216V271Q13 281 23 281L253 287 328 261 326 212Z" fill="#dfdacc" />
        <path d="M254 285V226L326 210V259Z" fill="url(#lined)" strokeWidth="2" />
        <path
          d="M0 21Q0 4 19 4H227Q250 4 262 10L332 41Q346 48 346 65V222Q346 241 329 246L256 266 12 259Z"
          fill="#e1ded3"
        />
        <path d="M260 13 334 44Q343 50 343 65V221Q343 237 330 242L256 264Z" stroke="none" fill="url(#dots)" />
        <path d="M279 28Q289 33 289 50V231Q289 252 276 259" fill="none" strokeWidth="2" />
        <rect y="4" width="271" height="263" rx="20" fill="#f6f1e4" />
        <rect x="15" y="19" width="240" height="189" rx="21" fill="#dfdace" strokeWidth="2.4" />
        <path d="M22 198 38 181M20 25 42 47M249 26 229 46M248 201 230 183" strokeWidth="2" />
        <path
          d="M47 36Q133 29 222 36Q235 38 237 52Q244 114 237 174Q235 189 219 191Q137 197 49 191Q32 190 30 173Q24 109 30 52Q31 38 47 36Z"
          fill={ink}
        />
        <path d="M42 93 44 59Q45 49 54 49L89 47" stroke="#53524a" strokeWidth="4" fill="none" />
        <g fill={orange} stroke="none">
          <path d="M94 74H112V114H94ZM157 74H175V114H157Z" />
          <path d="M78 127H92V139H105V147H163V139H176V127H190V143H179V154H165V161H103V154H89V143H78Z" />
        </g>
        <circle cx="34" cy="237" r="9" fill={orange} />
        <path strokeWidth="2.3" d="M54 232H86M54 238H79M54 244H83" />
        <rect x="133" y="228" width="116" height="9" rx="3" fill={ink} />
        <path d="M226 247H242" strokeWidth="4" />
        {range(9).map((i) => (
          <path key={i} d={`M${297 + i * 5} ${144 - i}v51`} strokeWidth="2.7" />
        ))}
      </g>
      <g transform="translate(104 359) rotate(-5)" strokeWidth="2.5">
        <path d="M0 35 35 1H239L275 39V54Q275 59 268 59H6Q0 59 0 52Z" fill="#ded9cb" />
        <path d="M0 39 34 0H240L275 39 273 46H2Z" />
        {range(3).map((r) => (
          <g key={r} transform={`translate(${34 - r * 7} ${5 + 11 * r})`}>
            {range(13).map((i) =>
              r === 2 && i > 2 && i < 9 ? null : (
                <rect
                  key={i}
                  x={i * (16 + r)}
                  width={r === 2 && i === 2 ? 122 : 13 + r}
                  height="8"
                  rx="1.4"
                  strokeWidth="1.7"
                  fill={i === 12 && r === 1 ? orange : '#ede9de'}
                />
              ),
            )}
          </g>
        ))}
      </g>
      <g transform="translate(389 363) rotate(-12)">
        <path d="M0 25C0-4 36-12 49 6L71 31Q77 44 55 50Q27 57 16 47Z" fill="#e3ded1" />
        <path d="M1 25C-3 1 30-10 45 4L68 27C72 43 32 51 19 42Z" />
        <path d="M5 14 20 30Q18 37 24 44M20 30Q27 17 54 15" fill="none" strokeWidth="2" />
      </g>
      <g transform="translate(41 98) rotate(-12)">
        <rect x="4" y="5" width="120" height="91" rx="9" fill={ink} />
        <rect width="120" height="91" rx="9" fill="#99cef9" />
        <path d="M0 22H120" strokeWidth="2.5" />
        {[12, 22, 32].map((x) => (
          <circle key={x} cx={x} cy="11" r="2.7" fill={ink} stroke="none" />
        ))}
        <path d="M43 43 27 56 43 68M77 43 93 56 77 68M67 37 53 75" strokeWidth="5" fill="none" />
      </g>
      <g transform="translate(455 37) rotate(14)" strokeWidth="3">
        <path d="M2 3H67L84 19V84H2Z" fill={ink} />
        <path d="M0 0H64L80 16V80H0Z" fill="#ffd261" />
        <path d="M15 0H61V28H15Z" />
        <path d="M43 3H54V22H43Z" fill={ink} />
        <path d="M13 80V43H66V80Z" />
        <path d="M20 53H58M20 62H52" strokeWidth="2" />
      </g>
      <g transform="translate(441 211) rotate(-11)">
        <path d="M4 6 72 62 43 62 54 92 35 100 24 69 4 88Z" fill={ink} />
        <path d="M0 0 68 56 39 56 50 86 31 94 20 63 0 82Z" fill="#a9e6b2" />
      </g>
      <Spark x={105} y={240} size={1.05} color="#ffce52" />
      <Spark x={64} y={262} size={0.45} />
      <Spark x={182} y={39} size={0.65} />
      <Spark x={534} y={175} size={0.85} />
      <Spark x={505} y={196} size={0.35} />
      <path d="M354 43 361 19M371 49 389 30M382 61 406 53" strokeWidth="4" fill="none" />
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
