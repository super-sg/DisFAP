import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LocalApp } from '../src/local/LocalApp.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('separates provider inventory from AI and prompts for sign-in before launch', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path === '/api/partners')
        return Response.json({
          offers: [
            {
              id: 'compute',
              name: 'Test workstation',
              provider: 'Test provider',
              available: true,
              category: 'Compute',
              description: 'Workstation',
              minutes: 30,
            },
          ],
        });
      if (path.endsWith('/me')) return Response.json({}, { status: 401 });
      return Response.json({ listings: [] });
    }),
  );
  render(<LocalApp />);
  fireEvent.click(screen.getByRole('button', { name: 'Marketplace' }));
  fireEvent.click(screen.getByRole('button', { name: 'Streaming' }));
  expect(await screen.findByText(/No streaming sessions/)).toBeTruthy();
  expect(screen.queryByText('Test workstation')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Compute' }));
  expect(await screen.findByText('Test workstation')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Sign in to start' }));
  expect(screen.getByRole('heading', { name: 'Welcome back' })).toBeTruthy();
});

it('searches real agent descriptions and clears an empty result', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      if (path.endsWith('/me')) return Response.json({}, { status: 401 });
      if (path === '/api/partners') return Response.json({ offers: [] });
      return Response.json({
        listings: [
          {
            id: 'one',
            name: 'Outline',
            description: 'Writing assistant',
            owner: 'Sam',
            price: 0,
            model: 'writer',
          },
        ],
      });
    }),
  );
  render(<LocalApp />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'WRITING' } });
  fireEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(await screen.findByText('Outline')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'List view' }));
  expect(localStorage.getItem('sdbx-layout')).toBe('list');
  expect(screen.getByRole('button', { name: 'List view' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('Outline')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Grid view' }));
  localStorage.removeItem('sdbx-layout');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'missing' } });
  expect(screen.queryByText('Outline')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(await screen.findByText('Outline')).toBeTruthy();
});

it('carries the selected draft through sign up without publishing it', async () => {
  const publish = vi.fn();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, options: RequestInit) => {
      if (path.endsWith('/me')) return Response.json({}, { status: 401 });
      if (path.endsWith('/signup'))
        return Response.json({ user: { id: '1', name: 'Sam', email: 'sam@example.org' } });
      if (options.method === 'POST') publish(path);
      return Response.json({ listings: [] });
    }),
  );
  render(<LocalApp />);
  fireEvent.click(screen.getByRole('button', { name: 'Code reviewer' }));
  fireEvent.change(screen.getByLabelText('Public instructions'), {
    target: { value: 'Explain each bug in plain language.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Study partner' }));
  fireEvent.click(screen.getByRole('button', { name: 'Code reviewer' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue to owner studio' }));
  fireEvent.submit(screen.getByLabelText('Email').closest('form')!);
  expect(await screen.findByDisplayValue('Code reviewer')).toBeTruthy();
  expect(screen.getByDisplayValue('Explain each bug in plain language.')).toBeTruthy();
  const preview = screen.getByLabelText('Agent preview');
  expect(preview.textContent).toContain('Code reviewer');
  fireEvent.change(screen.getByLabelText('Agent name'), { target: { value: 'Review desk' } });
  expect(preview.textContent).toContain('Review desk');
  expect(publish).not.toHaveBeenCalled();
});

it('focuses search with slash without stealing keystrokes from the draft editor', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ listings: [] })),
  );
  await act(async () => {
    render(<LocalApp />);
  });
  fireEvent.keyDown(document.body, { key: '/' });
  expect(document.activeElement).toBe(screen.getByRole('searchbox'));
  const editor = screen.getByLabelText('Public instructions');
  editor.focus();
  fireEvent.keyDown(editor, { key: '/' });
  expect(document.activeElement).toBe(editor);
});

it('saves and removes an interest request without launching a provider', async () => {
  const writes: string[] = [];
  let requested: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, options: RequestInit) => {
      if (path.endsWith('/me')) return Response.json({ user: { id: 'sam', name: 'Sam' } });
      if (path === '/api/partners') return Response.json({ offers: [] });
      if (options.method === 'POST') {
        writes.push(path);
        const input = JSON.parse(String(options.body));
        requested = input.requested ? [input.service] : [];
      }
      return Response.json({ requested, screening: null, listings: [] });
    }),
  );
  render(<LocalApp />);
  await screen.findByText('Sam');
  fireEvent.click(screen.getByRole('button', { name: 'Streaming' }));
  const buttons = await screen.findAllByRole('button', { name: 'Request access' });
  fireEvent.click(buttons[0]!);
  fireEvent.click(await screen.findByRole('button', { name: 'Remove request' }));
  await screen.findAllByRole('button', { name: 'Request access' });
  expect(writes).toEqual(['/api/streaming/request', '/api/streaming/request']);
});

it('clears the model and the old secret when selecting a provider', async () => {
  vi.stubGlobal('fetch', async (path: string) =>
    Response.json(
      path.endsWith('/me') ? { user: { id: '1', name: 'Sam', email: 'sam@example.org' } } : { listings: [] },
    ),
  );
  render(<LocalApp />);
  fireEvent.click(await screen.findByRole('button', { name: 'My agents' }));
  const provider = await screen.findByLabelText('AI provider');
  fireEvent.change(provider, { target: { value: 'chatgpt' } });
  for (const id of ['gemini', 'grok', 'claude', 'deepseek', 'chatgpt']) {
    fireEvent.change(screen.getByLabelText(/API key$/), { target: { value: 'private-value' } });
    fireEvent.change(provider, { target: { value: id } });
    const picker = provider.closest('label')!;
    expect(picker.querySelector('img')?.alt).toBe((provider as HTMLSelectElement).selectedOptions[0]?.text);
    expect((screen.getByLabelText(/API key$/) as HTMLInputElement).value).toBe('');
    expect(screen.queryByLabelText('Model')).toBeNull();
  }
});

it('opens private account settings and lets members revoke another session', async () => {
  const user = { id: 'member', name: 'Alex', email: 'alex@example.org' };
  const current = { id: 'here', current: true, device: 'Chrome', expires: Date.now() + 86400000 };
  const other = { ...current, id: 'other', current: false, device: 'Firefox' };
  const revoke = vi.fn();
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ user });
    if (path.endsWith('/listings')) return Response.json({ listings: [] });
    if (path.endsWith('/revoke')) revoke(JSON.parse(String(options.body)));
    return Response.json({
      user,
      agents: 1,
      replies: 2,
      hasRecovery: false,
      chats: [],
      sessions: revoke.mock.calls.length ? [current] : [current, other],
    });
  });
  render(<LocalApp />);
  fireEvent.click(await screen.findByRole('button', { name: 'My account' }));
  expect(await screen.findByText('Marketplace activity')).toBeTruthy();
  expect(screen.queryByLabelText('Daily chat usage')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Sessions' }));
  expect(screen.getByText('Firefox')).toBeTruthy();
  await act(async () => {
    fireEvent.click(screen.getByText('Sign out'));
  });
  expect(revoke).toHaveBeenCalledWith({ id: 'other', userId: user.id });
  expect(screen.queryByText('Firefox')).toBeNull();
  expect(screen.getByText('This device')).toBeTruthy();
});

it('links an invited screening and replaces the Netflix interest card with timed access', async () => {
  const code = 'a'.repeat(64);
  const manage = vi.fn();
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ user: { id: 'sam', name: 'Sam' } });
    if (path.startsWith('/api/partners')) {
      if (path.endsWith('/manage')) manage(JSON.parse(String(options.body)));
      const linked = manage.mock.calls.length > 0;
      const entry = {
        id: 'screen',
        name: 'Netflix screening',
        minutes: 15,
        limit: 60,
        linked,
        published: linked,
      };
      return Response.json({
        management: [entry],
        offers: linked ? [{ ...entry, category: 'Streaming', provider: 'Netflix', available: true }] : [],
      });
    }
    return Response.json({ requested: [], screening: null, listings: [] });
  });
  render(<LocalApp />);
  await screen.findByText('Sam');
  fireEvent.click(screen.getByRole('button', { name: 'Streaming' }));
  fireEvent.click(await screen.findByText('Link Netflix screening'));
  fireEvent.change(screen.getByLabelText(/Owner invitation code/), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Publish screening' }));
  expect(await screen.findByText('Screening published.')).toBeTruthy();
  expect(manage).toHaveBeenCalledWith({ code, minutes: 15, published: true });
  expect(screen.queryByLabelText(/Owner invitation code/)).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Netflix' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Start session' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Pause rentals' }));
  await screen.findByText('New rentals paused.');
  expect(manage).toHaveBeenLastCalledWith({ minutes: 15, published: false });
});

it('keeps retired agent records accessible to the owner after a catalog change', async () => {
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.endsWith('/me')) return Response.json({ user: { id: '1', name: 'Sam' } });
    if (path.endsWith('/mine'))
      return Response.json({
        listings: [{ id: 'old', provider: 'bettergpt', name: 'Previous agent', price: 0, replies: 1 }],
      });
    return Response.json({ listings: [] });
  });
  render(<LocalApp />);
  fireEvent.click(await screen.findByRole('button', { name: 'My agents' }));
  expect(await screen.findByText('Previous agent')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
});

it('keeps ChatGPT private and enables saving only after explicit token creation', async () => {
  const user = { id: '1', name: 'Sam', email: 'sam@example.org' };
  const commands: string[] = [];
  let status = 'approved';
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ user });
    if (path.endsWith('/chatgpt')) {
      if (options.body) {
        const { command } = JSON.parse(String(options.body));
        commands.push(command);
        status = command === 'create' ? 'ready' : 'disconnected';
      }
      return Response.json({ status, email: user.email, models: ['model-test'], until: Date.now() + 60000 });
    }
    return Response.json({ listings: [] });
  });
  render(<LocalApp />);
  fireEvent.click(await screen.findByRole('button', { name: 'My agents' }));
  const create = await screen.findByRole('button', { name: 'Create token' });
  const save = screen.getByRole('button', { name: /Save private agent/ }) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  expect(screen.queryByLabelText(/API key$/)).toBeNull();
  expect(screen.queryByLabelText(/Price per hour/)).toBeNull();
  fireEvent.click(create);
  expect(screen.queryByLabelText('Model')).toBeNull();
  await waitFor(() => expect(save.disabled).toBe(false));
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
  expect(await screen.findByRole('button', { name: /Continue with ChatGPT/ })).toBeTruthy();
  expect(commands).toEqual(['create', 'disconnect']);
  await waitFor(() => expect(save.disabled).toBe(true));
});

it('uses the API key without asking for a model and clears access on key changes', async () => {
  const user = { id: 'member', name: 'Alex', email: 'alex@example.org' };
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ user });
    if (path.endsWith('/models')) {
      const { apiKey, provider } = JSON.parse(String(options.body));
      expect(provider).toBe('chatgpt');
      if (apiKey === 'sk-invalid') return Response.json({ error: 'Invalid API key' }, { status: 400 });
      return Response.json({ models: ['gpt-4.1-mini', 'gpt-4.1'] });
    }
    return Response.json({ listings: [] });
  });
  render(<LocalApp />);
  fireEvent.click(await screen.findByRole('button', { name: 'My agents' }));
  fireEvent.change(await screen.findByLabelText('AI provider'), { target: { value: 'chatgpt' } });
  const field = screen.getByLabelText('OpenAI API key');
  expect(screen.queryByLabelText('Model')).toBeNull();
  const publish = screen.getByRole('button', { name: /Save key & publish/ }) as HTMLButtonElement;
  fireEvent.change(field, { target: { value: 'sk-test-key' } });
  await screen.findByText(/Key accepted/, {}, { timeout: 2000 });
  expect(publish.disabled).toBe(false);
  expect(new FormData(field.closest('form')!).has('model')).toBe(false);
  fireEvent.change(field, { target: { value: 'sk-invalid' } });
  expect(screen.queryByText(/Key accepted/)).toBeNull();
  expect(publish.disabled).toBe(true);
  expect(await screen.findByText('Invalid API key', {}, { timeout: 2000 })).toBeTruthy();
  expect(publish.disabled).toBe(true);
});

it('shows usage only to the owner and saves token limits including a zero pause', async () => {
  const user = { id: 'member', name: 'Alex', email: 'alex@example.org' };
  const update = vi.fn();
  const counts = { input: 80, output: 20, estimated: 0 };
  const usage = { daily: counts, lifetime: counts, limits: { daily: 1000, perUser: 200 } };
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ user });
    if (path.endsWith('/mine'))
      return Response.json({
        listings: [{ id: 'agent', name: 'Budget agent', provider: 'chatgpt', price: 0, replies: 1, usage }],
      });
    if (path.endsWith('/token-limits')) {
      const payload = JSON.parse(String(options.body));
      update(payload);
      usage.limits.daily = Number(payload.dailyTokens);
      return Response.json({});
    }
    return Response.json({ listings: [] });
  });
  render(<LocalApp />);
  fireEvent.click(await screen.findByRole('button', { name: 'My agents' }));
  expect(await screen.findByText('100 / 1,000 tokens today')).toBeTruthy();
  expect(screen.getByText(/900 remaining/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Edit limits' }));
  fireEvent.change(screen.getByLabelText('Shared across all users'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save limits' }));
  expect(await screen.findByText(/Access paused/)).toBeTruthy();
  expect(update).toHaveBeenCalledWith({ userId: 'member', id: 'agent', dailyTokens: '0', userTokens: '200' });
});

it('uses only the custom key to discover a supported gateway model', async () => {
  const lookup = vi.fn();
  vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
    if (path.endsWith('/me')) return Response.json({ user: { id: '1', name: 'Sam' } });
    if (path.endsWith('/models')) {
      lookup(JSON.parse(String(options.body)));
      return Response.json({ models: ['codex-auto-review'] });
    }
    return Response.json({ listings: [] });
  });
  render(<LocalApp />);
  fireEvent.click(await screen.findByRole('button', { name: 'My agents' }));
  fireEvent.change(await screen.findByLabelText('AI provider'), { target: { value: 'custom' } });
  expect(screen.queryByLabelText('API base URL')).toBeNull();
  expect(screen.queryByLabelText('Model ID')).toBeNull();
  const field = screen.getByLabelText('Custom API key') as HTMLInputElement;
  const publish = screen.getByRole('button', { name: /Save key & publish/ }) as HTMLButtonElement;
  fireEvent.change(field, { target: { value: 'sk-milepost-test-only' } });
  expect(publish.disabled).toBe(true);
  await screen.findByText(/Selected model.*codex-auto-review/, {}, { timeout: 2000 });
  expect(lookup).toHaveBeenCalledWith({ provider: 'custom', apiKey: 'sk-milepost-test-only' });
  expect(publish.disabled).toBe(false);
  const data = new FormData(field.closest('form')!);
  expect(data.has('baseUrl')).toBe(false);
  expect(data.has('model')).toBe(false);
  fireEvent.change(field, { target: { value: '' } });
  expect(publish.disabled).toBe(true);
});

it('persists the marketplace theme and cycles through the category tour', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ listings: [], offers: [] })));
  localStorage.setItem('disfap-chat-theme', 'light');
  try {
    const view = render(<LocalApp />);
    fireEvent.click(screen.getByRole('button', { name: 'Dark mode' }));
    expect(localStorage.getItem('disfap-chat-theme')).toBe('dark');
    view.unmount();
    render(<LocalApp />);
    expect(screen.getByRole('button', { name: 'Light mode' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Previous category' }));
    expect(await screen.findByRole('heading', { name: 'Streaming' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next category' }));
    expect(screen.getByRole('heading', { name: 'AI agents' })).toBeTruthy();
  } finally {
    localStorage.removeItem('disfap-chat-theme');
  }
});
