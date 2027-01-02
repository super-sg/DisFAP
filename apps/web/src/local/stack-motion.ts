export function phase(value: number, start: number, end: number) {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

export function unpack(progress: number, index: number, portrait: boolean) {
  const columns = portrait ? 3 : 4;
  const row = Math.floor(index / columns);
  const column = index % columns;
  const delay = .045 * Math.floor(index / 4);
  return {
    lift: phase(progress, 0, .36),
    split: phase(progress, .18, .62),
    breakaway: phase(progress, .14 + delay, .69 + delay),
    release: phase(progress, .24 + .026 * row, .84 + .04 * row),
    x: (column - (columns - 1) / 2) * 1.94 + (row % 2 ? .16 : -.16),
    y: ((12 / columns - 1) / 2 - row) * 1.68 + .09 * Math.sin(index * 4),
  };
}
