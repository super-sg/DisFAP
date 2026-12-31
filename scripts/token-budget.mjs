function fail(status, message) {
  throw Object.assign(Error(message), { status });
}

function limit(value) {
  if (value == null || value === '') return null;
  if (
    !['string', 'number'].includes(typeof value) ||
    !/^\d{1,10}$/.test(String(value)) ||
    Number(value) > 1000000000
  )
    fail(400, 'Use whole token limits from 0 to 1,000,000,000 or leave blank.');
  return Number(value);
}

export function limits(input) {
  return { daily: limit(input.dailyTokens), perUser: limit(input.userTokens) };
}

export function limited(listing) {
  return listing.limits?.daily != null || listing.limits?.perUser != null;
}

const date = () => new Date().toISOString().slice(0, 10);
const empty = () => ({ input: 0, output: 0, estimated: 0 });
const total = (counts) => counts.input + counts.output;
function ledger(listing) {
  const usage = (listing.tokens ??= { lifetime: empty() });
  const day = date();
  if (usage.today?.day !== day) usage.today = { day, ...empty(), users: {} };
  return usage;
}

export function summary(listing) {
  const { today, lifetime } = ledger(listing);
  const { users, ...daily } = today;
  return { daily, lifetime, limits: listing.limits || limits({}) };
}

function available(listing, user) {
  const { today } = ledger(listing);
  const { daily, perUser } = listing.limits || {};
  return Math.min(
    daily == null ? Infinity : daily - total(today),
    perUser == null ? Infinity : perUser - (today.users[user] || 0),
  );
}

export function exhausted(listing, user) {
  return limited(listing) && available(listing, user) <= 0;
}

function reported(raw) {
  if (!raw) return;
  const input = raw.prompt_tokens ?? raw.input_tokens ?? raw.promptTokenCount;
  const output = raw.completion_tokens ?? raw.output_tokens ?? raw.candidatesTokenCount;
  const sum = raw.total_tokens ?? raw.totalTokenCount;
  const valid = (n) => Number.isSafeInteger(n) && n >= 0;
  if (valid(input) && (valid(output) || valid(sum))) {
    const generated = Math.max(output ?? 0, valid(sum) ? sum - input : 0);
    if (valid(generated) && input + generated > 0) return { input, output: generated, estimated: 0 };
  }
  if (valid(sum) && sum > 0) return { input: sum, output: 0, estimated: sum };
}

// A single writer debits both counters synchronously before the first await.
// A restart during inference leaves the provisional charge marked as estimated.
export function reserve(listing, user, plan) {
  const remaining = available(listing, user);
  if (remaining <= 0) fail(429, 'Daily token limit reached. Try again after midnight UTC.');
  const { today, lifetime } = ledger(listing);
  const messages = plan.body.messages || plan.body.input;
  const media = plan.generate || plan.video;
  const rich = media || plan.search || messages.some((m) => typeof m.content !== 'string');
  if (limited(listing) && rich) fail(403, 'This agent accepts text only while a token limit is active.');
  // Reserve a conservative byte count for text, including system instructions
  // and history. Never count base64 attachment bytes as text.
  const input = media
    ? Buffer.byteLength(plan.body.prompt || plan.body.contents?.[0]?.parts[0]?.text || '')
    : messages.reduce(
        (sum, m) =>
          sum + 12 + Buffer.byteLength(typeof m.content === 'string' ? m.content : m.content[0].text),
        16,
      );
  const output = Math.min(media ? 0 : plan.search ? 2000 : 1200, remaining - input);
  if (output <= 0 && !media)
    fail(
      429,
      'Too few tokens remain for this message and reply. Shorten the chat or try after midnight UTC.',
    );
  if (!rich && limited(listing)) {
    const field = 'max_completion_tokens' in plan.body ? 'max_completion_tokens' : 'max_tokens';
    plan.body[field] = output;
    plan.outputLimit = output;
  }

  function adjust(counts, sign) {
    for (const bucket of [today, lifetime]) {
      for (const name of ['input', 'output', 'estimated']) bucket[name] += counts[name] * sign;
    }
    today.users[user] = (today.users[user] || 0) + sign * total(counts);
  }
  const held = { input, output, estimated: input + output };
  adjust(held, 1);
  let bytes = 0;
  return {
    chunk(text) {
      bytes += Buffer.byteLength(text);
    },
    settle(result) {
      let counts = reported(plan.usage);
      if (!counts) {
        if (plan.rejected) counts = empty();
        else if (!result)
          return; // Interrupted requests may have consumed the full allowance.
        else {
          const generated = media ? 0 : Math.min(output, bytes || Buffer.byteLength(result.content || ''));
          counts = { input, output: generated, estimated: input + generated };
        }
      }
      adjust(held, -1);
      adjust(counts, 1);
    },
  };
}
