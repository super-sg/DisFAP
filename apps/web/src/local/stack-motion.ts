export function phase(value: number, start: number, end: number) {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

export function breakaway(progress: number, index: number) {
  const delay = .045 * Math.floor(index / 4);
  return phase(progress, .14 + delay, .69 + delay);
}

export function unpack(progress: number, index: number, portrait: boolean) {
  const delay = index * .026;
  return {
    release: phase(progress, .24 + delay, .84 + delay),
    x: index === 0 ? 0 : (index % 2 ? -1 : 1) * (portrait ? 1.05 : 1.88),
    y: index === 0 ? 0 : (index <= 2 ? 1 : -1) * (portrait ? 1.6 : 1.04),
  };
}
