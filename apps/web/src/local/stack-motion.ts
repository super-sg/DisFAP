export function phase(value: number, start: number, end: number) {
  const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

export function breakaway(progress: number, index: number) {
  const delay = .045 * Math.floor(index / 4);
  return phase(progress, .14 + delay, .69 + delay);
}

export function unpack(progress: number, index: number, portrait: boolean, count = 5) {
  const delay = index * .026;
  const release = phase(progress, .24 + delay, .84 + delay);
  if (count === 2) {
    const side = index === 0 ? -1 : 1;
    return { release, x: portrait ? 0 : side * 1.08, y: portrait ? -side : 0 };
  }
  if (count === 3) {
    return { release, x: index === 0 ? 0 : index === 1 ? -1 : 1, y: index === 0 ? 1.2 : -.6 };
  }
  return {
    release,
    x: index === 0 ? 0 : (index % 2 ? -1 : 1) * (portrait ? 1.05 : 1.88),
    y: index === 0 ? 0 : (index <= 2 ? 1 : -1) * (portrait ? 1.6 : 1.04),
  };
}
