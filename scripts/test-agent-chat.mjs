import assert from 'node:assert/strict';
import { autoChat, chatModels, completeChat, prepareChat, providerFor } from './agent-chat.mjs';
import catalog from './ai-catalog.json' with { type: 'json' };

const hosts = {
  gemini: 'generativelanguage.googleapis.com',
  claude: 'api.anthropic.com',
  grok: 'api.x.ai',
  deepseek: 'api.deepseek.com',
  chatgpt: 'api.openai.com',
};
const image = 'data:image/png;base64,iVBORw==';
const messages = [{ role: 'user', content: 'Describe this' }];
const vision = { messages: [{ ...messages[0], image }] };
const signal = new AbortController().signal;
assert.throws(() => providerFor('sk-milepost-old'));
assert.throws(() => providerFor('sk-test', 'personal'));
assert.equal(providerFor('sk-existing'), 'chatgpt');
assert.throws(() => providerFor('sk-ant-test', 'chatgpt'));
assert.throws(() => providerFor('sk-test', '__proto__'));
for (const [provider, host] of Object.entries(hosts)) {
  const available = await chatModels(provider, 'secret-private', async (url, init) => {
    assert.equal(new URL(url).hostname, host);
    assert.equal(init.redirect, 'error');
    assert(!url.includes('secret-private'));
    if (provider === 'gemini') {
      assert.equal(init.headers['x-goog-api-key'], 'secret-private');
      return Response.json({
        models: [
          { name: 'models/gemini-other', supportedGenerationMethods: ['embedContent'] },
          { name: 'models/' + catalog[provider].model, supportedGenerationMethods: ['generateContent'] },
        ],
      });
    }
    if (provider === 'claude') assert.equal(init.headers['x-api-key'], 'secret-private');
    else assert.equal(init.headers.authorization, 'Bearer secret-private');
    return Response.json({
      data: [{ id: catalog[provider].model }, { id: 'grok-imagine-video' }, { id: 'gpt-4o-audio-preview' }],
    });
  });
  assert.deepEqual(available, [catalog[provider].model]);
  const agent = { provider, model: catalog[provider].model, name: 'Example', description: 'Be brief.' };
  const plan = prepareChat(agent, { messages });
  assert.equal(new URL(plan.url).hostname, host);
  assert.equal(plan.body.model, agent.model);
  assert.equal(plan.body.messages[0].role, 'system');
  assert.deepEqual(
    await completeChat(plan, 'secret', signal, assert.fail, async (url, init) => {
      if (provider === 'gemini') {
        assert.equal(init.headers['x-goog-api-key'], 'secret');
        assert.equal(init.headers.authorization, undefined);
        assert(url.endsWith('/' + agent.model + ':generateContent'));
        const request = JSON.parse(init.body);
        assert.equal(request.contents[0].parts[0].text, messages[0].content);
        assert.equal(request.generationConfig.maxOutputTokens, 1200);
        return Response.json({
          candidates: [{ content: { parts: [{ thought: true, text: 'hidden' }, { text: 'Hello' }] } }],
        });
      }
      assert.equal(init.headers.authorization, 'Bearer secret');
      assert.equal(init.redirect, 'error');
      assert(!init.body.includes('secret'));
      return Response.json({ choices: [{ message: { content: 'Hello' } }], private: 'secret' });
    }),
    { content: 'Hello' },
  );
  assert.throws(() => prepareChat(agent, { messages, mode: 'image' }));
  assert.throws(() =>
    prepareChat(agent, { messages: [{ ...messages[0], image: 'https://remote.example' }] }),
  );
  if (provider === 'deepseek') assert.throws(() => prepareChat(agent, vision));
  else assert.equal(prepareChat(agent, vision).body.messages[1].content[1].image_url.url, image);
  agent.images = true;
  if (!catalog[provider].image) {
    assert.throws(() => prepareChat(agent, { messages, mode: 'image' }));
    continue;
  }
  const gen = prepareChat(agent, { messages, mode: 'image' });
  assert.equal(new URL(gen.url).hostname, host);
  const result = await completeChat(gen, 'secret', signal, assert.fail, async (url, init) => {
    if (provider === 'gemini') {
      assert.equal(init.headers['x-goog-api-key'], 'secret');
      return Response.json({ candidates: [{ content: { parts: [{ inlineData: { data: 'iVBORw==' } }] } }] });
    }
    return Response.json({ data: [{ b64_json: 'iVBORw==' }] });
  });
  assert.equal(result.image, image);
}
const streaming = prepareChat({ provider: 'claude', model: 'example' }, { messages, stream: true });
const deltas = [];
const events = 'data: {"choices":[{"delta":{"content":"Hello"}}],"internal":"secret"}\r\n\r\n';
const response = (end) => async () =>
  new Response(events + end, { headers: { 'content-type': 'text/event-stream' } });
assert.deepEqual(
  await completeChat(streaming, 'secret', signal, (text) => deltas.push(text), response('data: [DONE]\n')),
  { done: true },
);
assert.deepEqual(deltas, ['Hello']);
await assert.rejects(completeChat(streaming, 'secret', signal, () => {}, response('')));

const grok = { provider: 'grok', model: 'grok-4.3', name: 'Creator', description: 'Be brief.' };
const batch = { messages: [{ role: 'user', content: 'a'.repeat(405000), images: Array(20).fill(image) }] };
assert.equal(prepareChat(grok, batch).body.messages[1].content.length, 21);
assert.throws(() => prepareChat(grok, { messages: [{ ...messages[0], images: Array(21).fill(image) }] }));
assert.throws(() => prepareChat(grok, { messages, mode: 'video' }));
assert.throws(() => prepareChat(grok, { messages, mode: 'search' }));
assert.throws(() => prepareChat({ ...grok, provider: 'gemini', video: true }, { messages, mode: 'video' }));
const creator = { ...grok, images: true, video: true, search: true };
const edit = prepareChat(creator, { ...vision, mode: 'image' });
assert.equal(edit.url, 'https://api.x.ai/v1/images/edits');
assert.equal(edit.body.image.url, image);
const clip = prepareChat(creator, { ...vision, mode: 'video' });
assert.equal(clip.body.image.url, image);
assert.equal(clip.body.duration, 5);
assert.equal(clip.url, 'https://api.x.ai/v1/videos/generations');
let polls = 0;
const videoResponse = await completeChat(
  clip,
  'private',
  signal,
  () => {},
  async (url, init) => {
    assert.equal(init.headers.authorization, 'Bearer private');
    if (init.method === 'POST') return Response.json({ request_id: 'job-1' });
    assert.equal(url, 'https://api.x.ai/v1/videos/job-1');
    return Response.json(
      ++polls === 1
        ? { status: 'pending' }
        : { status: 'done', video: { url: 'https://vidgen.x.ai/test/video.mp4' } },
    );
  },
  async () => {},
);
assert.equal(polls, 2);
assert.equal(videoResponse.video, 'https://vidgen.x.ai/test/video.mp4');
await assert.rejects(
  completeChat(
    clip,
    'private',
    signal,
    () => {},
    async (_url, init) =>
      Response.json(
        init.method === 'POST'
          ? { request_id: 'job-2' }
          : { status: 'done', video: { url: 'https://other.example/video.mp4' } },
      ),
    async () => {},
  ),
);
const lookup = prepareChat(creator, { messages, mode: 'search' });
assert.equal(lookup.body.tools[0].type, 'web_search');
assert.equal(lookup.body.store, false);
assert.deepEqual(
  await completeChat(lookup, 'private', signal, assert.fail, async () =>
    Response.json({
      output: [
        {
          type: 'message',
          content: [
            {
              type: 'output_text',
              text: 'Example',
              annotations: [
                { type: 'url_citation', url: 'https://example.org/page' },
                { type: 'url_citation', url: 'javascript:alert(1)' },
              ],
            },
          ],
        },
      ],
      citations: ['https://example.org/page'],
    }),
  ),
  { content: 'Example', sources: ['https://example.org/page'] },
);

assert.deepEqual(
  await chatModels('chatgpt', 'sk-test-key', async () =>
    Response.json({
      data: [
        'gpt-4.1',
        'gpt-4.1-mini',
        'gpt-4.1-mini',
        'gpt-5-pro',
        'text-embedding-3-small',
        'gpt-image-1',
      ].map((id) => ({ id })),
    }),
  ),
  ['gpt-4.1-mini', 'gpt-4.1'],
);
await assert.rejects(
  chatModels('chatgpt', 'sk-test-key', async () => new Response('sk-test-key', { status: 401 })),
  (error) => error.status === 400 && !error.message.includes('sk-test-key'),
);
await assert.rejects(
  chatModels('deepseek', 'sk-test-key', async () => Response.json({ data: [] })),
  /No compatible/,
);
await assert.rejects(chatModels('personal', 'sk-test-key', assert.fail));

// Token reservations cover all viewers and survive an interrupted request.
const { reserve, summary, limits, exhausted } = await import('./token-budget.mjs');
const budgetAgent = {
  provider: 'chatgpt',
  name: 'Brief',
  description: 'Be concise',
  model: 'test',
  limits: limits({ dailyTokens: 600, userTokens: 400 }),
};
const makePlan = () => prepareChat(budgetAgent, { messages, stream: true });
const streamPlan = makePlan();
const charge = reserve(budgetAgent, 'alice', streamPlan);
assert(streamPlan.body.max_completion_tokens > 0 && streamPlan.body.max_completion_tokens < 400);
assert.equal(streamPlan.body.stream_options.include_usage, true);
assert.equal(exhausted(JSON.parse(JSON.stringify(budgetAgent)), 'alice'), true);
assert.throws(() => reserve(budgetAgent, 'alice', makePlan()), /limit reached/);
const secondPlan = makePlan();
const secondCharge = reserve(budgetAgent, 'bob', secondPlan);
assert.equal(exhausted(budgetAgent, 'carol'), true);
secondPlan.rejected = true;
secondCharge.settle();
assert.equal(exhausted(budgetAgent, 'carol'), false);
const usageEvent =
  'data: {"choices":[],"usage":{"prompt_tokens":30,"completion_tokens":4,"total_tokens":34}}\n\n';
const done = await completeChat(
  streamPlan,
  'secret',
  signal,
  charge.chunk,
  response(usageEvent + 'data: [DONE]\n'),
);
charge.settle(done);
assert.deepEqual(summary(budgetAgent).lifetime, { input: 30, output: 4, estimated: 0 });
assert(!('users' in summary(budgetAgent).daily));
assert.throws(() => reserve(budgetAgent, 'alice', { generate: true, body: {} }), /text only/);
assert.throws(
  () => reserve(budgetAgent, 'alice', { body: { messages: [{ content: 'x'.repeat(500) }] } }),
  /Too few/,
);
budgetAgent.tokens.today.day = '2000-01-01';
assert.equal(summary(budgetAgent).daily.input, 0);
assert.equal(summary(budgetAgent).lifetime.input, 30);
const fallback = reserve(budgetAgent, 'alice', makePlan());
fallback.chunk('Yes');
fallback.settle({ done: true });
assert(summary(budgetAgent).daily.estimated > 0);
assert.equal(summary(budgetAgent).daily.output, 3);

// A retry after an ambiguous failure could duplicate the charge.
for (const status of [401, 429, 500]) {
  const plan = makePlan();
  let attempts = 0;
  await assert.rejects(
    autoChat(
      plan,
      'secret',
      signal,
      assert.fail,
      (...args) =>
        completeChat(...args, async () => {
          attempts++;
          return Response.json({ error: { code: 'model_not_found' } }, { status });
        }),
      assert.fail,
    ),
  );
  assert.equal(attempts, 1);
}

const quotaPlan = makePlan();
await assert.rejects(
  completeChat(quotaPlan, 'secret', signal, assert.fail, async () =>
    Response.json({ error: { code: 'insufficient_quota', message: 'sensitive' } }, { status: 429 }),
  ),
);
assert.equal(quotaPlan.failure, 'quota');
assert.equal(quotaPlan.providerStatus, 429);
assert(!JSON.stringify(quotaPlan).includes('sensitive'));
for (const [code, category] of [
  ['credit_balance_exhausted', 'quota'],
  ['rate_limit_exceeded', 'rate_limit'],
  ['unknown', 'provider_limit'],
]) {
  const plan = makePlan();
  await assert.rejects(
    completeChat(plan, 'secret', signal, assert.fail, async () =>
      Response.json({ error: { code } }, { status: 429 }),
    ),
  );
  assert.equal(plan.failure, category);
}

const googlePlan = prepareChat(
  { provider: 'gemini', model: 'gemini-3.6-flash' },
  { ...vision, stream: true },
);
await assert.rejects(
  completeChat(googlePlan, 'secret', signal, assert.fail, async (url, init) => {
    const body = JSON.parse(init.body);
    assert.equal(body.contents[0].parts[1].inlineData.mimeType, 'image/png');
    return Response.json({
      candidates: [{ finishReason: 'MAX_TOKENS' }],
      usageMetadata: { totalTokenCount: 42 },
    });
  }),
);
assert.equal(googlePlan.failure, 'output_limit');
assert.equal(googlePlan.usage.totalTokenCount, 42);

const busyGemini = prepareChat({ provider: 'gemini', model: 'gemini-3.6-flash' }, { messages, stream: true });
const tries = [];
const answer = await autoChat(
  busyGemini,
  'secret',
  signal,
  assert.fail,
  (...args) =>
    completeChat(...args, async (url) => {
      tries.push(url);
      if (tries.length === 1) return Response.json({ error: { status: 'UNAVAILABLE' } }, { status: 503 });
      return Response.json({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] });
    }),
  async () => ['gemini-3.6-flash', 'gemini-3-pro', 'gemini-3.5-flash-lite'],
);
assert.equal(answer.content, 'OK');
assert.equal(tries.length, 2);
assert(tries[1].endsWith('/gemini-3.5-flash-lite:streamGenerateContent?alt=sse'));

const streamedGoogle = prepareChat(
  { provider: 'gemini', model: 'gemini-3.6-flash' },
  { messages, stream: true },
);
let wire;
const chunks = new ReadableStream({
  start(controller) {
    wire = controller;
  },
});
const encode = (text) => wire.enqueue(new TextEncoder().encode(text));
const googleDeltas = [];
let first;
const early = new Promise((resolve) => {
  first = resolve;
});
const streamResult = completeChat(
  streamedGoogle,
  'secret',
  signal,
  (text) => {
    googleDeltas.push(text);
    first(text);
  },
  async (url) => {
    assert(url.endsWith(':streamGenerateContent?alt=sse'));
    return new Response(chunks, { headers: { 'content-type': 'text/event-stream' } });
  },
);
encode('data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"hidden"}]}}]}\n\n');
encode('data: {"candidates":[{"content":{"parts":[{"text":"Hel');
encode('lo"}]}}],"usageMetadata":{"totalTokenCount":12}}\r\n\r\n');
assert.equal(await early, 'Hello');
encode(
  'data: {"candidates":[{"content":{"parts":[{"text":"!"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":10,"candidatesTokenCount":2,"thoughtsTokenCount":4,"totalTokenCount":16}}',
);
wire.close();
assert.deepEqual(await streamResult, { done: true });
assert.deepEqual(googleDeltas, ['Hello', '!']);
assert.equal(streamedGoogle.usage.totalTokenCount, 16);
const failedBudget = {};
const failedPlan = prepareChat({ provider: 'gemini', model: 'gemini-3.6-flash' }, { messages, stream: true });
const failedCharge = reserve(failedBudget, 'user', failedPlan);
await assert.rejects(
  completeChat(failedPlan, 'secret', signal, assert.fail, async () => Response.json({}, { status: 503 })),
);
failedCharge.settle();
assert.equal(summary(failedBudget).lifetime.estimated, 0);

for (const [quotaId, category] of [
  ['GenerateRequestsPerMinutePerProjectPerModel-FreeTier', 'image_free'],
  ['GenerateRequestsPerDayPerProject', 'image_daily'],
  ['GenerateRequestsPerMinutePerProject', 'image_rate'],
]) {
  const plan = prepareChat({ provider: 'gemini', images: true }, { messages, mode: 'image' });
  await assert.rejects(
    completeChat(plan, 'secret', signal, assert.fail, async () =>
      Response.json(
        { error: { code: 429, details: [{ violations: [{ quotaId }] }, { retryDelay: '12.2s' }] } },
        { status: 429 },
      ),
    ),
  );
  assert.equal(plan.failure, category);
  assert.equal(plan.retrySeconds, 13);
}

const { customBase, publicAddress } = await import('./custom-api.mjs');
const baseUrl = 'https://gateway.example/api/v1';
assert.equal(customBase(baseUrl + '/chat/completions/'), baseUrl);
for (const bad of [
  'http://gateway.example',
  'https://127.0.0.1',
  'https://[::1]',
  'https://test.internal',
  'https://secret@gateway.example',
  'https://gateway.example/v1?key=hidden',
  'https://gateway.example:8000',
]) {
  assert.throws(() => customBase(bad));
}
for (const address of [
  '10.1.2.3',
  '169.254.169.254',
  '127.0.0.1',
  '172.31.2.3',
  '192.168.1.1',
  '100.64.0.1',
  '::1',
]) {
  await assert.rejects(publicAddress('gateway.example', async () => [{ address: '8.8.8.8' }, { address }]));
}
assert.throws(() => providerFor('sk-ant-anything', 'custom'));
const customModels = await chatModels('custom', 'sk-milepost-test', async (url, init) => {
  assert.equal(url, 'https://bettergpt-keys.vercel.app/v1/models');
  assert.equal(init.headers.authorization, 'Bearer sk-milepost-test');
  return Response.json({ data: [{ id: 'codex-auto-review' }, { id: 'gpt-image-1' }] });
});
assert.deepEqual(customModels, ['codex-auto-review']);
const gatewayPlan = prepareChat(
  {
    provider: 'custom',
    baseUrl: catalog.custom.base,
    model: customModels[0],
    name: 'Writer',
    description: 'Concise',
  },
  { messages, stream: true },
);
assert.equal(gatewayPlan.url, 'https://bettergpt-keys.vercel.app/v1/chat/completions');
assert.deepEqual(gatewayPlan.body, {
  model: 'codex-auto-review',
  messages: [{ role: 'user', content: 'You are Writer. Owner instructions: Concise\n\nDescribe this' }],
});
const customPlan = prepareChat(
  { provider: 'custom', baseUrl, model: 'vendor/model:free', name: 'Writer', description: 'Concise' },
  { messages, stream: true },
);
assert.equal(customPlan.url, baseUrl + '/chat/completions');
assert.equal(customPlan.body.model, 'vendor/model:free');
assert.equal(customPlan.body.messages[0].role, 'system');
const customChunks = [];
await completeChat(
  customPlan,
  'example-test-key',
  signal,
  (t) => customChunks.push(t),
  async (url, init) => {
    assert.equal(init.headers.authorization, 'Bearer example-test-key');
    assert.equal(JSON.parse(init.body).messages.at(-1).content, messages[0].content);
    return new Response('data: {"choices":[{"delta":{"content":"Hi"}}]}\n\ndata: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
  },
);
assert.deepEqual(customChunks, ['Hi']);
