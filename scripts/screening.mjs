import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

import { screeningOwner } from './screening-owner.mjs';

export const services = ['netflix', 'prime-video'];

// Single-process demonstration for operator-owned MP4 files. No third-party sessions.
export async function screening({ file, remote, ownerDigest, db, save, now = Date.now }) {
  const media = remote || (file && (await stat(file)));
  const owner = media && screeningOwner(db, 'local', ownerDigest, 60);
  const published = () => !owner || owner.published();
  const minutes = () => owner?.minutes() ?? 60;
  const streams = new Set();
  if (!remote && media && (!media.isFile() || !media.size || !file.toLowerCase().endsWith('.mp4'))) {
    throw Error('DISFAP_SCREENING_FILE must be a nonempty MP4 file.');
  }
  const current = () => (media && db.screening?.expiresAt > now() ? db.screening : null);
  function status(user) {
    const seat = current();
    return {
      requested: user?.streamingRequests || [],
      owner: owner?.controls(user) ?? null,
      screening:
        !media || (!published() && (!seat || seat.user !== user?.id))
          ? null
          : {
              minutes: minutes(),
              available: !seat || seat.user === user?.id,
              session: seat && seat.user === user?.id ? { id: seat.id, expiresAt: seat.expiresAt } : null,
            },
    };
  }
  async function manage(user, input) {
    if (!owner) return [404, { error: 'No managed screening configured.' }];
    const failure = owner.update(user, input);
    if (failure) return failure;
    await save();
    return [200, status(user)];
  }
  async function start(user) {
    const seat = current();
    if (!media || (!published() && seat?.user !== user.id))
      return [404, { error: 'No screening configured.' }];
    if (seat && seat.user !== user.id) return [409, { error: 'This screening is in use.' }];
    if (!seat) {
      db.screening = { user: user.id, id: randomUUID(), expiresAt: now() + minutes() * 60000 };
      await save();
    }
    return [200, status(user)];
  }
  async function end(user) {
    if (!current() || current().user !== user.id) return [403, { error: 'No active seat.' }];
    db.screening = null;
    for (const response of streams) response.destroy();
    await save();
    return [200, status(user)];
  }
  async function play(user, id, req, res) {
    const seat = current();
    if (!seat || seat.user !== user.id || seat.id !== id) return res.writeHead(403).end();
    const size = media.size;
    const range = req.headers.range;
    const match = range && /^bytes=(\d*)-(\d*)$/.exec(range);
    const start = match && !match[1] ? Math.max(size - Number(match[2]), 0) : Number(match?.[1] || 0);
    const end = Math.min(size - 1, Number(match?.[2] && match[1] ? match[2] : size - 1));
    if ((range && (!match || range === 'bytes=-')) || start > end)
      return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end();
    const controller = new AbortController();
    streams.add(res);
    const timer = setTimeout(() => res.destroy(), Math.max(0, seat.expiresAt - now()));
    let source;
    res.once('close', () => {
      streams.delete(res);
      clearTimeout(timer);
      controller.abort();
      source?.destroy();
    });
    try {
      source = remote
        ? await remote.open(start, end, controller.signal)
        : createReadStream(file, { start, end });
    } catch {
      if (!res.destroyed) res.writeHead(502).end();
      return;
    }
    if (res.destroyed || current()?.id !== id) {
      source.destroy();
      res.destroy();
      return;
    }
    res.writeHead(range ? 206 : 200, {
      'Content-Type': 'video/mp4',
      'Cache-Control': 'private, no-store',
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
      ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size } : {}),
    });
    source.on('error', () => res.destroy()).pipe(res);
  }
  return { status, manage, start, end, play };
}
