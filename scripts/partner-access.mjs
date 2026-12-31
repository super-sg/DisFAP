import { screeningOwner } from './screening-owner.mjs';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const categories = ['Compute', 'Software', 'Streaming'];

// Only operators with a provider agreement can configure inventory.
// A short-lived code becomes a timed seat only when redeemed by the provider.
export function partnerAccess({ db, save, now = Date.now, config = process.env.DISFAP_PARTNERS || '[]' }) {
  const offers = new Map();
  for (const offer of JSON.parse(config)) {
    const url = new URL(offer.launch);
    if (
      !categories.includes(offer.category) ||
      !/^[a-z0-9-]{1,64}$/.test(offer.id) ||
      offers.has(offer.id) ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.hash ||
      !Number.isInteger(offer.minutes) ||
      offer.minutes < 1 ||
      offer.minutes > 1440 ||
      ![offer.id, offer.name, offer.provider, offer.description, offer.secret].every(
        (x) => typeof x === 'string' && x.trim(),
      ) ||
      offer.secret.length < 32
    )
      throw Error('Invalid partner configuration');
    const owner =
      offer.category === 'Streaming'
        ? screeningOwner(db, 'partner:' + offer.id, offer.ownerDigest, offer.minutes)
        : null;
    offers.set(offer.id, { ...offer, owner });
  }
  // The operator records the grant after verifying the signed agreement offline.
  function enabled(offer) {
    if (offer.category !== 'Streaming') return true;
    const grant = offer.agreement;
    return (
      typeof grant?.reference === 'string' &&
      !!grant.reference.trim() &&
      grant.hourlyRentals === true &&
      grant.origin === new URL(offer.launch).origin &&
      Date.parse(grant.expiresAt) > now()
    );
  }
  db.seats ??= {};
  function visible(offer, user) {
    if (!enabled(offer)) return false;
    const seat = db.seats[offer.id];
    return !offer.owner || offer.owner.published() || (seat?.until > now() && seat.user === user?.id);
  }
  function management(user) {
    return [...offers.values()].filter(enabled).flatMap(({ id, name, owner }) => {
      const controls = owner?.controls(user);
      return controls ? [{ id, name, ...controls }] : [];
    });
  }
  async function manage(id, user, input) {
    const offer = offers.get(id);
    if (!offer?.owner || !enabled(offer)) return [404, { error: 'Unknown screening.' }];
    const failure = offer.owner.update(user, input);
    if (failure) return failure;
    await save();
    return [200, { offers: catalog(user), management: management(user) }];
  }
  function catalog(user) {
    return Array.from(
      [...offers.values()].filter((offer) => visible(offer, user)),
      ({ id, name, category, provider, description, minutes, owner }) => {
        const seat = db.seats[id];
        const taken = seat?.until > now();
        const mine = taken && seat.user === user?.id;
        return {
          id,
          name,
          category,
          provider,
          description,
          minutes: owner?.minutes() ?? minutes,
          available: !taken || mine,
          expiresAt: mine && seat.active ? seat.until : null,
        };
      },
    );
  }
  async function launch(id, user) {
    const offer = offers.get(id);
    if (!offer || !visible(offer, user)) return [404, { error: 'Unknown offer.' }];
    const current = db.seats[id];
    const taken = current?.until > now();
    if (taken && current.user !== user.id) return [409, { error: 'This seat is in use. Please try later.' }];
    const seat = taken
      ? current
      : {
          user: user.id,
          session: randomUUID(),
          until: now() + 60000,
          active: false,
          minutes: offer.owner?.minutes() ?? offer.minutes,
        };
    const code = randomBytes(32).toString('base64url');
    seat.code = hash(code);
    seat.deadline = Math.min(seat.until, now() + 60000);
    db.seats[id] = seat;
    await save();
    const url = new URL(offer.launch);
    url.hash = new URLSearchParams({ offer: id, code }).toString();
    return [200, { url: url.href }];
  }
  async function redeem(id, code, authorization) {
    const offer = offers.get(id);
    if (
      !offer ||
      !enabled(offer) ||
      !timingSafeEqual(Buffer.from(hash(authorization || '')), Buffer.from(hash('Bearer ' + offer.secret)))
    )
      return [401, { error: 'Provider authentication required.' }];
    const seat = db.seats[id];
    if (!seat?.code || typeof code !== 'string' || seat.deadline <= now() || seat.code !== hash(code))
      return [403, { error: 'Invalid or expired code.' }];
    delete seat.code;
    delete seat.deadline;
    if (!seat.active) {
      seat.active = true;
      seat.until = now() + Math.min(seat.minutes ?? offer.minutes, offer.minutes) * 60000;
    }
    if (offer.category === 'Streaming')
      seat.until = Math.min(seat.until, Date.parse(offer.agreement.expiresAt));
    await save();
    return [200, { session: seat.session, expiresAt: seat.until }];
  }
  return { catalog, launch, redeem, management, manage };
}
