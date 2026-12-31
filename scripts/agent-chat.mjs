import { customBase, customRequest } from './custom-api.mjs';
import { setTimeout as wait } from 'node:timers/promises';
import catalog from './ai-catalog.json' with { type: 'json' };

function reject(message) {
  throw Object.assign(Error(message), { status: 400 });
}

export function providerFor(key, requested) {
  if (requested === 'custom') {
    if (!/^sk-milepost-[a-zA-Z0-9_-]+$/.test(key)) reject('Use a key issued by the configured gateway.');
    return 'custom';
  }
  if (key.startsWith('sk-milepost-')) reject('Choose Custom API key for this key.');
  const id = requested === undefined ? 'chatgpt' : requested;
  if (typeof id !== 'string' || !Object.hasOwn(catalog, id)) reject('Select a supported provider.');
  const prefix = ['sk-ant-', 'xai-', 'AIza', 'sk-proj-'].find((p) => key.startsWith(p));
  const known = {
    'sk-ant-': 'claude',
    'xai-': 'grok',
    AIza: 'gemini',
    'sk-proj-': 'chatgpt',
  };
  if (id === 'personal' || (prefix && known[prefix] !== id))
    reject('The API key does not match the selected provider.');
  return id;
}

// List models without a paid generation. Keep each key on the selected provider's origin.
const families = {
  chatgpt: /^(?:gpt-(?:[4-9]|\d{2})|o[134](?:-|$)|chatgpt-4o)/i,
  claude: /^claude-/i,
  deepseek: /^deepseek-/i,
  gemini: /^(?:gemini|gemma)-/i,
  grok: /^grok-/i,
};
const specialized =
  /(?:^|[-.])(?:embed(?:ding)?|audio|tts|image|imagine|video|vision-preview|realtime|transcribe|live|robotics|computer-use|codex|search|deep-research|moderation|instruct|pro-only|customtools|native-audio|translation|batch|music|diarize)(?:[-.]|$)/i;

export async function chatModels(provider, key, send = provider === 'custom' ? customRequest : fetch) {
  providerFor(key, provider);
  if (!/^[\x21-\x7e]{8,4096}$/.test(key)) reject('Enter a valid provider API key.');
  const google = provider === 'gemini';
  const claude = provider === 'claude';
  const config = catalog[provider];
  const endpoint = google
    ? 'https://generativelanguage.googleapis.com/v1beta/models'
    : config.base + '/models';
  const headers = google
    ? { 'x-goog-api-key': key }
    : claude
      ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
      : { authorization: 'Bearer ' + key };
  const signal = AbortSignal.timeout(10000);
  const ids = new Set();
  let cursor;
  for (let page = 0; page < 6; page++) {
    const url = new URL(endpoint);
    if (google) url.searchParams.set('pageSize', '1000');
    if (claude) url.searchParams.set('limit', '100');
    if (cursor) url.searchParams.set(google ? 'pageToken' : 'after_id', cursor);
    let response, body;
    try {
      response = await send(url.href, { headers, redirect: 'error', signal });
      if (response.ok) body = await response.json();
      else await response.body?.cancel();
    } catch {
      reject('Could not reach ' + config.name + ' to check models. Try again.');
    }
    if ([400, 401].includes(response.status))
      reject(config.name + ' rejected this key. Check the key and provider.');
    if (response.status === 403)
      reject('This key cannot list models. Check its permissions at ' + config.name + '.');
    if (response.status === 429)
      reject(config.name + ' is rate limiting model checks. Wait a minute and retry.');
    const rows = google ? body?.models : body?.data;
    if (!Array.isArray(rows)) reject('Could not load models from ' + config.name + '. Try again.');
    for (const row of rows) {
      if (google && !row?.supportedGenerationMethods?.includes('generateContent')) continue;
      const id = google ? row?.name?.replace(/^models\//, '') : row?.id;
      if (provider === 'custom') {
        if (
          typeof id === 'string' &&
          /^[a-zA-Z0-9_./:@+-]{1,200}$/.test(id) &&
          !id.includes(key) &&
          (id === 'codex-auto-review' || !specialized.test(id))
        )
          ids.add(id);
        continue;
      }
      if (typeof id !== 'string' || !/^[\w.:-]{1,100}$/.test(id) || id.includes(key)) continue;
      if (!families[provider].test(id) || specialized.test(id)) continue;
      if (provider === 'chatgpt' && /-pro(?:-|$)/.test(id)) continue;
      ids.add(id);
    }
    cursor = google ? body.nextPageToken : claude && body.has_more ? body.last_id : null;
    if (!cursor) break;
  }
  if (!ids.size) reject('No compatible chat models found. Check model access at ' + config.name + '.');
  function rank(id) {
    if (id === config.model) return -1;
    const unstable = /preview|experimental|exp-|beta|\d{4}-\d{2}-\d{2}|\d{8}/.test(id);
    return (unstable ? 2 : 0) + (/mini|flash|haiku|fast|lite|small/.test(id) ? 0 : 1);
  }
  return [...ids].sort((a, b) => rank(a) - rank(b) || b.localeCompare(a, 'en', { numeric: true }));
}

export function prepareChat(listing, input) {
  const provider = catalog[listing.provider];
  const generate = input?.mode === 'image';
  const video = input?.mode === 'video';
  const search = input?.mode === 'search';
  if (input?.mode !== undefined && !['chat', 'image', 'video', 'search'].includes(input.mode))
    reject('Unknown tool.');
  if (video && !(listing.video && provider.video)) reject('Video creation is disabled for this agent.');
  if (search && !(listing.search && provider.search)) reject('Web search is disabled for this agent.');
  if (generate && !(listing.images && provider.image)) reject('Image creation is disabled for this agent.');
  if (!Array.isArray(input?.messages) || !input.messages.length || input.messages.length > 40)
    reject('Send between 1 and 40 messages.');
  let chars = 0,
    bytes = 0;
  let reference;
  const messages = input.messages.map((m) => {
    if (
      !['user', 'assistant'].includes(m?.role) ||
      typeof m.content !== 'string' ||
      !m.content.trim() ||
      m.content.length > 420000 ||
      (chars += m.content.length) > 440000
    )
      reject('Shorten your message or start a new chat.');
    const images = m.images ?? (m.image ? [m.image] : []);
    if (!Array.isArray(images) || images.length > 20) reject('Attach up to 20 images.');
    if (!images.length) return { role: m.role, content: m.content };
    if (search || !provider.vision || m.role !== 'user') reject('Images require a vision chat.');
    const parts = images.map((url) => {
      if (
        typeof url !== 'string' ||
        url.length > 4194330 ||
        (bytes += url.length) > 20972500 ||
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(url)
      )
        reject('Use PNG, JPEG or WebP images up to 3 MiB each and 15 MiB total.');
      return { type: 'image_url', image_url: { url } };
    });
    if (generate || video) {
      if (listing.provider !== 'grok' || images.length !== 1 || m !== input.messages.at(-1))
        reject('Attach one reference image to a Grok media prompt.');
      reference = images[0];
      return { role: m.role, content: m.content };
    }
    return { role: m.role, content: [{ type: 'text', text: m.content }, ...parts] };
  });
  if (messages.at(-1).role !== 'user') reject('The last message must be yours.');
  const instructions = 'You are ' + listing.name + '. Owner instructions: ' + listing.description;
  const custom = listing.provider === 'custom';
  const base = custom ? customBase(listing.baseUrl) : provider.base.replace(/\/+$/, '');
  if (video) {
    return {
      video,
      url: base + '/videos/generations',
      statusURL: base + '/videos/',
      body: {
        model: provider.video,
        prompt: instructions + '\n\n' + messages.at(-1).content,
        duration: 5,
        ...(reference ? { image: { url: reference } } : { aspect_ratio: '16:9' }),
        resolution: '720p',
      },
    };
  }
  if (search) {
    return {
      search,
      url: base + '/responses',
      body: {
        model: listing.model,
        input: [{ role: 'system', content: instructions }, ...messages],
        tools: [{ type: 'web_search' }],
        tool_choice: 'required',
        store: false,
        max_output_tokens: 2000,
      },
    };
  }
  if (generate) {
    const prompt = instructions + '\n\n' + messages.at(-1).content;
    if (listing.provider === 'gemini')
      return {
        url: 'https://generativelanguage.googleapis.com/v1beta/models/' + provider.image + ':generateContent',
        body: {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
        },
        google: true,
        generate,
      };
    return {
      url: base + (reference ? '/images/edits' : '/images/generations'),
      generate,
      body: {
        model: provider.image,
        prompt,
        n: 1,
        ...(reference && { image: { type: 'image_url', url: reference } }),
        ...(listing.provider === 'grok'
          ? { response_format: 'b64_json' }
          : { quality: 'low', size: '1024x1024' }),
      },
    };
  }
  // This gateway accepts user-led chat history and returns a complete JSON message.
  // Leave existing third-party listings bound to their original destination.
  if (custom && base === provider.base) {
    const first = messages.find((message) => message.role === 'user');
    if (typeof first.content === 'string') first.content = instructions + '\n\n' + first.content;
    else first.content[0].text = instructions + '\n\n' + first.content[0].text;
    return {
      custom,
      url: base + '/chat/completions',
      stream: false,
      body: { model: listing.model, messages },
    };
  }
  messages.unshift({ role: 'system', content: instructions });
  const model = listing.model;
  const stream = input.stream === true;
  return {
    custom,
    geminiChat: listing.provider === 'gemini',
    url: base + '/chat/completions',
    stream,
    body: {
      model,
      messages,
      ...(stream && { stream }),
      ...(stream &&
        ['chatgpt', 'deepseek', 'grok'].includes(listing.provider) && {
          stream_options: { include_usage: true },
        }),
      ...(listing.provider === 'chatgpt' ? { max_completion_tokens: 1200 } : { max_tokens: 1200 }),
    },
  };
}

// Only forward text deltas. Provider metadata and error bodies stay on the server.
async function streamText(response, emit, plan) {
  let pending = '',
    received = false;
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const value = line.slice(5).trim();
      if (value === '[DONE]' && received) return;
      const event = JSON.parse(value);
      if (event.usage) plan.usage = event.usage;
      if (event.error) throw Error();
      const text = event.choices?.[0]?.delta?.content;
      if (typeof text === 'string' && text) {
        received = true;
        emit(text);
      }
    }
  }
  throw Error('Incomplete reply');
}

// Retry only a model-specific rejection before any generation. A timeout,
// rate limit, authentication error or broken stream must not replay the prompt.
export async function providerRejection(response, plan) {
  plan.rejected = response.status >= 400 && response.status < 500;
  plan.providerStatus = response.status;
  const body = await response.json().catch(() => null);
  const code = body?.error?.code ?? body?.error?.type;
  plan.failure = [
    'credit_balance_exhausted',
    'insufficient_quota',
    'billing_hard_limit_reached',
    'billing_not_active',
  ].includes(code)
    ? 'quota'
    : {
        400: 'invalid_request',
        401: 'authentication',
        402: 'quota',
        403: 'permission',
        404: 'not_found',
        429: ['rate_limit_exceeded', 'rate_limit_error', 'rate_limit_reached'].includes(code)
          ? 'rate_limit'
          : 'provider_limit',
      }[response.status] || 'provider';
  if (response.status === 429 && plan.google && plan.generate) {
    // Only keep a category and a validated delay. Google error bodies can include project details.
    const details = Array.isArray(body?.error?.details) ? body.error.details : [];
    const violations = details.flatMap((d) => (Array.isArray(d?.violations) ? d.violations : []));
    const metrics = violations.map((v) => String(v?.quotaId) + ' ' + String(v?.quotaMetric)).join(' ');
    const retry = details.find((d) => d?.retryDelay)?.retryDelay;
    const seconds = /^\d+(?:\.\d+)?s$/.test(retry) ? Math.ceil(parseFloat(retry)) : 0;
    plan.failure = /free[_ -]?tier/i.test(metrics)
      ? 'image_free'
      : /limit:\s*0\b/i.test(body?.error?.message) || violations.some((v) => String(v?.quotaValue) === '0')
        ? 'image_zero'
        : /per[_ -]?day/i.test(metrics)
          ? 'image_daily'
          : /per[_ -]?minute/i.test(metrics) || seconds
            ? 'image_rate'
            : 'image_limit';
    if (seconds > 0 && seconds <= 86400) plan.retrySeconds = seconds;
  }
  if ([400, 403, 404].includes(response.status)) {
    const error = body?.error;
    const message = String(error?.message || '');
    plan.unavailable =
      ['model_not_found', 'model_not_available', 'unsupported_model', 'model_access_denied'].includes(
        error?.code,
      ) ||
      (/\bmodels?\b/i.test(message) &&
        /not found|not available|unavailable|no access|not have access|does not exist|not supported|not allowed|decommissioned|deprecated|not authorized/i.test(
          message,
        ));
  }
  if (plan.unavailable) plan.failure = 'model';
  if (response.status === 413) plan.failure = 'payload_size';
  if (
    plan.custom && plan.failure !== 'quota' && [400, 403, 415, 422].includes(response.status) &&
    plan.body.messages.some((message) => Array.isArray(message.content))
  ) {
    // Never expose gateway error text or silently retry without the uploaded images.
    const detail = [code, body?.error?.message, body?.error, body?.detail].join(' ').replaceAll('_', ' ');
    if (
      /only string message content|content must be a string|expected (?:a )?string/i.test(detail) ||
      (/image|vision|multimodal|text.only/i.test(detail) &&
        /unsupported|not (?:supported|enabled|allowed|available)|(?:does not|cannot|can't|doesn't) (?:accept|support|process|read)|text.only|requires? (?:a )?vision/i.test(detail))
    ) {
      plan.failure = 'vision_unsupported';
    } else if (response.status !== 403 && !plan.unavailable) {
      plan.failure = 'vision_rejected';
    }
  }
  if (response.status === 503) {
    plan.failure = 'capacity';
    if (plan.geminiChat) plan.rejected = true;
  }
  throw Error('Provider rejected the request');
}

export async function autoChat(plan, key, signal, emit, run, discover) {
  let alternatives;
  let started = false;
  const forward = (text) => {
    started = true;
    emit(text);
  };
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    plan.rejected = false;
    plan.unavailable = false;
    plan.failure = undefined;
    plan.providerStatus = undefined;
    try {
      return await run(plan, key, signal, forward);
    } catch (error) {
      const capacity = plan.geminiChat && plan.failure === 'capacity';
      if (
        plan.custom ||
        (!plan.unavailable && !capacity) ||
        started ||
        plan.generate ||
        plan.video ||
        attempt >= (plan.geminiChat ? 1 : 2) ||
        signal.aborted
      )
        throw error;
      alternatives ??= (await discover()).filter((id) => id !== plan.body.model);
      if (capacity) {
        const family = plan.body.model.split('-flash')[0];
        alternatives = alternatives.filter(
          (id) => /^gemini-[0-9.]+-flash(-lite)?$/.test(id) && !id.startsWith(family + '-flash-'),
        );
        alternatives.sort((a, b) => Number(b.endsWith('-lite')) - Number(a.endsWith('-lite')));
      }
      const next = alternatives.shift();
      if (!next) throw error;
      plan.body.model = next;
    }
  }
}

function geminiRequest({ model, messages, max_tokens }) {
  const [system, ...history] = messages;
  const contents = history.map(({ role, content }) => ({
    role: role === 'assistant' ? 'model' : 'user',
    parts:
      typeof content === 'string'
        ? [{ text: content }]
        : content.map((part) => {
            if (part.type === 'text') return { text: part.text };
            const [prefix, data] = part.image_url.url.split(',');
            return { inlineData: { mimeType: prefix.slice(5, -7), data } };
          }),
  }));
  return {
    systemInstruction: { parts: [{ text: system.content }] },
    contents,
    generationConfig: {
      maxOutputTokens: max_tokens,
      ...(/^gemini-3(?:\.\d+)?-flash/.test(model) && { thinkingConfig: { thinkingLevel: 'minimal' } }),
    },
  };
}

function visibleText(candidate) {
  return (
    candidate?.content?.parts
      ?.filter((part) => !part.thought && typeof part.text === 'string')
      .map((part) => part.text)
      .join('') || ''
  );
}

// Native Gemini SSE ends with finishReason, not an OpenAI [DONE] sentinel.
// Usage is cumulative. Keep the final counts instead of summing each chunk.
async function streamGemini(response, emit, plan) {
  let pending = '',
    received = false,
    finished = false;
  function consume(event) {
    const payload = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5))
      .join('\n')
      .trim();
    if (!payload || payload === '[DONE]') return;
    const data = JSON.parse(payload);
    if (data.error) throw Error('Gemini stream failed');
    const candidate = data.candidates?.[0];
    if (data.usageMetadata) plan.usage = data.usageMetadata;
    if (
      data.promptFeedback?.blockReason ||
      (candidate?.finishReason &&
        !['STOP', 'MAX_TOKENS', 'FINISH_REASON_UNSPECIFIED'].includes(candidate.finishReason))
    ) {
      plan.failure = 'blocked';
      throw Error('Gemini stopped generation');
    }
    const text = visibleText(candidate);
    if (text) {
      if (text.trim()) received = true;
      emit(text);
    }
    if (['STOP', 'MAX_TOKENS'].includes(candidate?.finishReason)) {
      if (!received) geminiReply(plan, data);
      finished = true;
    }
  }
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const events = (pending + chunk).split(/\r?\n\r?\n/);
    pending = events.pop();
    for (const event of events) consume(event);
  }
  if (pending.trim()) consume(pending);
  if (!finished || !received) throw Error('Incomplete Gemini reply');
}

function geminiReply(plan, data) {
  const candidate = data.candidates?.[0];
  const content = visibleText(candidate);
  if (content?.trim()) return { content };
  plan.failure =
    data.promptFeedback?.blockReason ||
    ['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'RECITATION'].includes(candidate?.finishReason)
      ? 'blocked'
      : candidate?.finishReason === 'MAX_TOKENS'
        ? 'output_limit'
        : 'empty';
  throw Error('No visible Gemini text');
}

export async function completeChat(
  plan,
  key,
  signal,
  emit,
  send = plan.custom ? customRequest : fetch,
  pause = wait,
) {
  const timeout = AbortSignal.any([
    signal,
    AbortSignal.timeout(plan.video ? 600000 : plan.generate ? 150000 : 120000),
  ]);
  // Keep the normalized plan until after token reservation and model failover.
  const url = plan.geminiChat
    ? 'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(plan.body.model) +
      (plan.stream ? ':streamGenerateContent?alt=sse' : ':generateContent')
    : plan.url;
  const response = await send(url, {
    method: 'POST',
    redirect: 'error',
    headers: {
      'content-type': 'application/json',
      ...(plan.google || plan.geminiChat ? { 'x-goog-api-key': key } : { authorization: 'Bearer ' + key }),
    },
    body: JSON.stringify(plan.geminiChat ? geminiRequest(plan.body) : plan.body),
    signal: timeout,
  });
  plan.providerStatus = response.status;
  if (!response.ok) return providerRejection(response, plan);
  if (plan.stream && response.headers.get('content-type')?.includes('text/event-stream')) {
    if (plan.geminiChat) await streamGemini(response, emit, plan);
    else await streamText(response, emit, plan);
    return { done: true };
  }
  const data = await response.json();
  plan.usage = data.usage || data.usageMetadata;
  if (plan.geminiChat) return geminiReply(plan, data);
  if (plan.video) {
    if (typeof data.request_id !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(data.request_id)) throw Error();
    for (;;) {
      emit('');
      await pause(5000, undefined, { signal: timeout });
      const poll = await send(plan.statusURL + data.request_id, {
        headers: { authorization: 'Bearer ' + key },
        redirect: 'error',
        signal: timeout,
      });
      if (!poll.ok) throw Error();
      const job = await poll.json();
      if (job.usage) plan.usage = job.usage;
      if (job.status === 'pending' || job.status === 'processing') continue;
      if (job.status !== 'done' || job.video?.respect_moderation === false) throw Error();
      const url = new URL(job.video.url);
      if (url.origin !== 'https://vidgen.x.ai' || url.username || url.password) throw Error();
      return { done: true, content: 'Generated video', video: url.href };
    }
  }
  if (plan.search) {
    const parts = data.output
      ?.filter((o) => o.type === 'message')
      .flatMap((o) => o.content)
      .filter((p) => p.type === 'output_text');
    const content = parts?.map((p) => p.text).join('\n');
    if (!content?.trim()) throw Error();
    const links = parts
      .flatMap((p) => p.annotations || [])
      .filter((a) => a.type === 'url_citation')
      .map((a) => a.url);
    const sources = [...new Set([...links, ...(Array.isArray(data.citations) ? data.citations : [])])]
      .filter((url) => typeof url === 'string' && /^https:\/\/[^\s]+$/i.test(url) && URL.canParse(url))
      .slice(0, 20);
    return { content, sources };
  }
  if (plan.generate) {
    const inline = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
    if (plan.google && !inline?.data) {
      plan.failure =
        data.promptFeedback?.blockReason || /SAFETY|PROHIBITED/.test(data.candidates?.[0]?.finishReason)
          ? 'blocked'
          : 'no_image';
      throw Error('No generated image');
    }
    const image = plan.google ? inline?.data : data.data?.[0]?.b64_json;
    if (typeof image !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) throw Error();
    const mime = image.startsWith('/9j/') ? 'jpeg' : image.startsWith('UklG') ? 'webp' : 'png';
    return { content: 'Generated image', image: 'data:image/' + mime + ';base64,' + image };
  }
  const content = data.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw Error();
  return { content };
}
