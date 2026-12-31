import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AgentChat } from '../src/local/AgentChat.js';

afterEach(() => vi.unstubAllGlobals());

const agent = { id: 'abc', name: 'Helper', provider: 'gemini' as const, images: true };
function send(value: string) {
  fireEvent.change(screen.getByLabelText('Message'), { target: { value } });
  fireEvent.click(screen.getByLabelText('Send message'));
}

it('streams sanitized Markdown and uses the edited prompt to replace later replies', async () => {
  const fetch = vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(
        JSON.stringify({ text: '**Hello** <img src="https://tracker.example" onerror="alert(1)">' }) +
          '\n{"done":true}\n',
        { headers: { 'content-type': 'application/x-ndjson' } },
      ),
  );
  vi.stubGlobal('fetch', fetch);
  const { container } = render(<AgentChat agent={agent} />);
  send('Hi');
  expect((await screen.findByText('Hello')).tagName).toBe('STRONG');
  expect(screen.getByRole('log').querySelector('img')).toBeNull();
  expect(container.querySelector('img[src*="tracker.example"]')).toBeNull();
  fireEvent.click(screen.getByLabelText('Edit message'));
  send('Updated');
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(fetch.mock.calls[1]![1].body)).messages).toEqual([
    { role: 'user', content: 'Updated' },
  ]);
  expect(await screen.findByText('Hello')).toBeTruthy();
  fireEvent.click(screen.getByText('New chat'));
  expect(screen.queryByText('Hello')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Updated' }));
  expect(screen.getByText('Hello')).toBeTruthy();
});

it('requests a downloadable image only when image mode is selected', async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ content: 'Generated image', image: 'data:image/png;base64,iVBORw==' }),
  );
  vi.stubGlobal('fetch', fetch);
  render(<AgentChat agent={agent} />);
  fireEvent.click(screen.getByText('Create image'));
  send('A painting');
  expect((await screen.findByText('Download image')).getAttribute('download')).toBe('generated.png');
  expect(JSON.parse(String(fetch.mock.calls[0]![1].body)).mode).toBe('image');
});

it('restores the draft on interruption and hides unavailable image tools', async () => {
  vi.stubGlobal(
    'fetch',
    async () => new Response('{"text":"Partial"}\n', { headers: { 'content-type': 'application/x-ndjson' } }),
  );
  render(<AgentChat agent={{ ...agent, provider: 'deepseek', images: false }} />);
  expect(screen.queryByText('Create image')).toBeNull();
  send('Retry me');
  expect(await screen.findByText(/connection ended/)).toBeTruthy();
  expect(screen.getByDisplayValue('Retry me')).toBeTruthy();
});

it('drafts an illustration from a reply and waits for confirmation', async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ content: 'A snowy village' }),
  );
  vi.stubGlobal('fetch', fetch);
  render(<AgentChat agent={agent} />);
  send('Give me a scene');
  fireEvent.click(await screen.findByText('Illustrate'));
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.getByDisplayValue(/Illustrate this idea/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Send message'));
  const body = JSON.parse(String(fetch.mock.calls[1]![1].body));
  expect(body.mode).toBe('image');
  expect(body.messages).toEqual([{ role: 'user', content: 'Illustrate this idea:\nA snowy village' }]);
  await screen.findAllByText('Illustrate');
});

it('creates CSV through ordinary chat and preserves the file mode when editing', async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ content: '[["City","Count"],["Mumbai",3]]' }),
  );
  vi.stubGlobal('fetch', fetch);
  render(<AgentChat agent={{ ...agent, images: false }} />);
  fireEvent.click(screen.getByLabelText('Add files and tools'));
  fireEvent.click(screen.getByText('Create a table'));
  send('City totals');
  expect(await screen.findByText('Download CSV')).toBeTruthy();
  const body = JSON.parse(String(fetch.mock.calls[0]![1].body));
  expect(body.mode).toBe('chat');
  expect(body.messages[0].content).toContain('equal-length arrays');
  expect(screen.getByText(/"Mumbai","3"/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Edit message'));
  expect(screen.getByLabelText('Back to chat').textContent).toBe('Table');
  expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('City totals');
});

it('keeps the draft when a generated file is invalid', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ content: '{"unfinished":' }));
  render(<AgentChat agent={agent} />);
  fireEvent.click(screen.getByLabelText('Add files and tools'));
  fireEvent.click(screen.getByText('Generate JSON'));
  send('A catalog');
  expect(await screen.findByText(/wrong format/)).toBeTruthy();
  expect(screen.getByDisplayValue('A catalog')).toBeTruthy();
  expect(screen.queryByText('Download JSON')).toBeNull();
});

vi.mock('../src/local/pdf-text.js', () => ({ extractPdf: async (file: File) => 'Read ' + file.name }));

it('batches twenty documents and images, rejects overflow and lets the user remove one file', async () => {
  const fetch = vi.fn(async (_path: string, _init: RequestInit) => Response.json({ content: 'Complete' }));
  vi.stubGlobal('fetch', fetch);
  render(<AgentChat agent={agent} />);
  const input = screen.getByLabelText('Choose attachment');
  const pdfs = Array.from(
    { length: 20 },
    (_, i) => new File(['text'], i + '.pdf', { type: 'application/pdf' }),
  );
  const images = Array.from({ length: 20 }, (_, i) => new File(['x'], i + '.png', { type: 'image/png' }));
  fireEvent.change(input, { target: { files: [...pdfs, ...images] } });
  await screen.findByText('20 documents · 20 images');
  fireEvent.change(input, { target: { files: [pdfs[0]] } });
  expect(await screen.findByText(/Attach up to 20/)).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Remove 1.png'));
  send('Compare');
  await screen.findByText('Complete');
  const turn = JSON.parse(String(fetch.mock.calls[0]![1].body)).messages[0];
  expect(turn.images).toHaveLength(19);
  for (const pdf of pdfs) expect(turn.content).toContain('Read ' + pdf.name);
});

it('shows a playable video after a progress event and exposes web citations', async () => {
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const { mode } = JSON.parse(String(init.body));
    if (mode === 'video')
      return new Response(
        '{"text":""}\n{"done":true,"content":"Generated video","video":"https://vidgen.x.ai/a.mp4"}\n',
        { headers: { 'content-type': 'application/x-ndjson' } },
      );
    return Response.json({ content: 'Result', sources: ['https://example.org/page'] });
  });
  vi.stubGlobal('fetch', fetch);
  const { container } = render(
    <AgentChat agent={{ ...agent, provider: 'grok', search: true, video: true }} />,
  );
  fireEvent.click(screen.getByText('Create video'));
  send('A beach');
  await screen.findByText('Generated video');
  expect(container.querySelector('video')?.src).toBe('https://vidgen.x.ai/a.mp4');
  fireEvent.click(screen.getByLabelText('Add files and tools'));
  fireEvent.click(screen.getByText('Search the web'));
  send('News');
  expect((await screen.findByText(/example.org/)).getAttribute('href')).toBe('https://example.org/page');
  expect(JSON.parse(String(fetch.mock.calls[1]![1].body)).messages).toEqual([
    { role: 'user', content: 'News' },
  ]);
});

it('retains drafts across conversations and branches from a specific answer', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ content: 'Answer' }));
  render(<AgentChat agent={agent} />);
  send('First question');
  await screen.findByText('Answer');
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Draft follow-up' } });
  fireEvent.click(screen.getByText('New chat'));
  fireEvent.click(screen.getByRole('button', { name: 'First question' }));
  expect((screen.getByLabelText('Message') as HTMLTextAreaElement).value).toBe('Draft follow-up');
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: '' } });
  fireEvent.click(screen.getByLabelText('Branch into new chat'));
  expect(screen.getAllByRole('button', { name: 'First question' })).toHaveLength(2);
});

it('routes a direct image request to the image model and lets the user opt out', async () => {
  const fetch = vi.fn(async (_path: string, options: RequestInit) => {
    const request = JSON.parse(String(options.body || '{}'));
    return Response.json(request.mode === 'image'
      ? { content: 'Generated image', image: 'data:image/png;base64,iVBORw==' }
      : { content: 'Text only' });
  });
  vi.stubGlobal('fetch', fetch);
  render(<AgentChat agent={agent} />);
  send('generate an image of zero two');
  expect(await screen.findByText('Download image')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Message'), {target: {value:'Create a picture of a cat'}});
  fireEvent.click(screen.getByLabelText('Back to chat'));
  fireEvent.click(screen.getByLabelText('Send message'));
  expect(await screen.findByText('Text only')).toBeTruthy();
});

it('sends a custom image without a typed prompt and preserves it on rejection', async () => {
  const fetch = vi.fn(async (_path: string, _init: RequestInit) =>
    Response.json({ error: 'This model cannot read images.' }, { status: 502 }),
  );
  vi.stubGlobal('fetch', fetch);
  render(<AgentChat agent={{ ...agent, provider: 'custom', images: false }} />);
  const file = new File(['x'], 'photo.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Choose attachment'), { target: { files: [file] } });
  await screen.findByLabelText('Remove photo.png');
  fireEvent.click(screen.getByLabelText('Send message'));
  await screen.findByText('This model cannot read images.');
  expect(fetch).toHaveBeenCalledTimes(1);
  const turn = JSON.parse(String(fetch.mock.calls[0]![1].body)).messages[0];
  expect(turn.images).toEqual(['data:image/png;base64,eA==']);
  expect(turn.content).toContain('transcribe');
  fireEvent.click(screen.getByLabelText('Remove photo.png'));
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Create a video' } });
  expect(screen.getByText(/Image and video generation are unavailable/)).toBeTruthy();
});
