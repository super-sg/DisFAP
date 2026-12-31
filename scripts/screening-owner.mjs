import { createHash, timingSafeEqual } from 'node:crypto';

// Each invitation binds one operator-configured source to one marketplace account.
export function screeningOwner(db, key, digest, limit) {
  if (digest === undefined) {
    if (!db.screeningOwners?.[key]) return null;
    // A missing setting must never republish an owner-managed source.
    return {
      controls: () => null,
      published: () => false,
      minutes: () => limit,
      update: () => [403, { error: 'Owner invitations are disabled.' }],
    };
  }
  if (typeof digest !== 'string' || !/^[a-f0-9]{64}$/.test(digest))
    throw Error('Expected a SHA-256 screening invitation digest.');
  db.screeningOwners ??= {};
  const record = () => {
    const entry = db.screeningOwners[key];
    return entry?.digest === digest ? entry : null;
  };
  function controls(user) {
    if (!user) return null;
    const entry = record();
    if (entry && entry.owner !== user.id) return null;
    return {
      linked: !!entry,
      published: entry?.published ?? false,
      minutes: Math.min(entry?.minutes ?? limit, limit),
      limit,
    };
  }
  function update(user, input) {
    const state = controls(user);
    if (!state) return [403, { error: 'Only the linked owner can manage this screening.' }];
    const { minutes, published, code } = input ?? {};
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > limit || typeof published !== 'boolean')
      return [400, { error: 'Choose a valid screening duration.' }];
    if (!state.linked) {
      if (
        typeof code !== 'string' ||
        !/^[a-f0-9]{64}$/.test(code) ||
        !timingSafeEqual(createHash('sha256').update(code).digest(), Buffer.from(digest, 'hex'))
      )
        return [403, { error: 'Invalid owner invitation.' }];
    }
    db.screeningOwners[key] = { owner: user.id, digest, minutes, published };
    return null;
  }
  return {
    controls,
    update,
    published: () => record()?.published === true,
    minutes: () => Math.min(record()?.minutes ?? limit, limit),
  };
}
