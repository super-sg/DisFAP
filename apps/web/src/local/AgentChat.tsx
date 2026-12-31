import { ProviderLogo } from './ProviderLogo.js';
import { useTheme } from './useTheme.js';
import { useEffect, useRef, useState, memo } from 'react';
import {
  ArrowUp,
  ArrowLeft,
  GitBranch,
  SquarePen,
  PanelLeft,
  Search,
  Sun,
  Moon,
  Globe,
  Film,
  FileText,
  FileSpreadsheet,
  CodeXml,
  Bookmark,
  ChevronDown,
  MessageSquare,
  Trash2,
  Lightbulb,
  ArrowDown,
  FilePlus2,
  Copy,
  Download,
  ImagePlus,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import catalog from '../../../../scripts/ai-catalog.json' with { type: 'json' };
import { request } from './marketplace-api.js';
import { formats, formatFile, type FileFormat } from './chat-files.js';
import { Dictation } from './Dictation.js';
import { Mark } from './Artwork.js';
import ui from './AgentChat.module.css';

export { catalog };

type Agent = {
  textOnly?: boolean;
  id: string;
  name: string;
  provider: keyof typeof catalog;
  endpointHost?: string;
  images: boolean;
  video?: boolean;
  search?: boolean;
  model?: string;
  owner?: string;
  description?: string;
};
type FilePart = { name: string; image?: string; text?: string };
type Output = 'chat' | 'image' | 'video' | 'search' | FileFormat;
type Saved = { id: string; title?: string; agent: string; agentId?: string; created: number };
const labels = {
  chat: 'Chat',
  image: 'Create image',
  video: 'Create video',
  search: 'Search the web',
  md: 'Document',
  csv: 'Table',
  json: 'JSON',
};
function fileFormat(output?: Output): FileFormat | undefined {
  return output === 'md' || output === 'csv' || output === 'json' ? output : undefined;
}
type Message = {
  role: 'user' | 'assistant';
  content: string;
  files?: FilePart[];
  output?: Output;
  video?: string;
  sources?: string[];
};
type Reply = { content: string; image?: string; video?: string; sources?: string[] };

const Markdown = memo(function Markdown({ text }: { text: string }) {
  const html = DOMPurify.sanitize(marked.parse(text, { async: false, breaks: true }), {
    ALLOWED_TAGS: [
      'p',
      'br',
      'pre',
      'code',
      'strong',
      'em',
      'del',
      'ul',
      'ol',
      'li',
      'blockquote',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'a',
    ],
    ALLOWED_ATTR: ['href'],
    ALLOWED_URI_REGEXP: /^https?:\/\//i,
  });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const buttons: HTMLButtonElement[] = [];
    root.current?.querySelectorAll('pre > code').forEach((code) => {
      const button = document.createElement('button');
      buttons.push(button);
      button.type = 'button';
      button.textContent = 'Copy code';
      button.onclick = async () => {
        try {
          await navigator.clipboard.writeText(code.textContent ?? '');
          button.textContent = 'Copied';
        } catch {
          button.textContent = 'Clipboard unavailable';
        }
      };
      code.parentElement?.before(button);
    });
    return () => buttons.forEach((b) => b.remove());
  }, [html]);
  return <div ref={root} className={ui.markdown} dangerouslySetInnerHTML={{ __html: html }} />;
});

async function ask(
  id: string,
  turns: Message[],
  signal: AbortSignal,
  update: (text: string) => void,
  userId?: string,
): Promise<Reply> {
  const output = turns.at(-1)?.output ?? 'chat';
  const format = fileFormat(output);
  const tool = format ? 'chat' : output;
  const context = tool === 'chat' ? turns.slice(-39) : turns.slice(-1);
  let chars = 0,
    bytes = 0;
  const messages = [];
  for (const { role, content, files = [] } of context.reverse()) {
    let text = content;
    const images: string[] = [];
    if (role === 'user')
      for (const file of files) {
        if (file.text) text += '\n\nAttached file ' + file.name + '\n' + file.text;
        if (file.image) images.push(file.image);
      }
    if (!messages.length && format) text += '\n\n' + formats[format].instruction;
    chars += text.length;
    bytes += images.reduce((sum, url) => sum + url.length, 0);
    if (chars > 440000 || bytes > 20972500 || text.length > 420000) {
      if (!messages.length) throw Error('Reduce the total size of your attachments.');
      break;
    }
    messages.unshift({ role, content: text, ...(images.length && { images }) });
  }
  if (messages[0]?.role === 'assistant') messages.shift();
  const response = await fetch('/api/local/listings/' + id + '/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(userId && { 'x-disfap-account': userId }) },
    signal,
    body: JSON.stringify({ messages, mode: tool, stream: tool === 'chat' }),
  });
  if (!response.ok) throw Error((await response.json()).error || 'Request failed.');
  if (!response.headers.get('content-type')?.includes('ndjson')) return response.json();
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '',
    content = '';
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) throw Error('The connection ended early. Try again.');
    const lines = (pending + chunk.value).split('\n');
    pending = lines.pop()!;
    for (const line of lines) {
      const event = JSON.parse(line);
      if (event.error) throw Error(event.error);
      if (event.done) return event.video ? event : { content };
      content += event.text;
      update(content);
    }
  }
}

async function readAttachment(file: File, vision: boolean): Promise<FilePart> {
  if (vision && /^image\/(jpeg|webp|png)$/.test(file.type)) {
    if (file.size > 3 * 1024 * 1024) throw Error('Choose an image under 3 MB.');
    const image = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(Error('Could not read this image.'));
      reader.readAsDataURL(file);
    });
    return { image, name: file.name };
  }
  if (/\.pdf$/i.test(file.name)) {
    const { extractPdf } = await import('./pdf-text.js');
    return { name: file.name, text: await extractPdf(file) };
  }
  if (!/\.(txt|md|csv|json|ts|tsx|js|py|html|css|log|xml|yaml|yml)$/i.test(file.name) || file.size > 100000)
    throw Error(
      'Choose a PDF, text, code, JSON or CSV file' + (vision ? ' or a PNG, JPEG or WebP image.' : '.'),
    );
  const text = await file.text();
  if (!text.trim() || text.length > 20000) throw Error('Choose a file with 1 to 20,000 characters.');
  return { name: file.name, text };
}

export function AgentChat({
  agent,
  userId,
  userName,
  leave,
}: {
  agent: Agent;
  userId?: string;
  userName?: string;
  leave?: () => void;
}) {
  const [sidebar, showSide] = useState(() => window.innerWidth > 780);
  const { dark, switchTheme } = useTheme();
  const [query, search] = useState('');
  const [menu, tools] = useState(false);
  const [details, info] = useState(false);
  const [saved, snapshots] = useState<Saved[]>([]);
  const [scrollButton, showScroll] = useState(false);
  const follow = useRef(true);
  const menuBox = useRef<HTMLDivElement>(null);
  const detailBox = useRef<HTMLDivElement>(null);
  const [progress, report] = useState('');
  const [files, attach] = useState<FilePart[]>([]);
  const hasFiles = files.length > 0;
  const [drag, dragging] = useState(false);
  const drafts = useRef(new WeakMap<Message[], { text: string; files: FilePart[]; output: Output }>());
  function loadSaved() {
    if (!userId) return;
    void request<{ chats: Saved[] }>('/api/local/account/history')
      .then((data) => snapshots((data.chats || []).filter((c) => c.agentId === agent.id)))
      .catch(() => notify('Could not load saved chats.'));
  }
  useEffect(loadSaved, [userId, agent.id]);
  useEffect(() => {
    function close(e: PointerEvent) {
      if (!menuBox.current?.contains(e.target as Node)) tools(false);
      if (!detailBox.current?.contains(e.target as Node)) info(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        tools(false);
        info(false);
        if (window.innerWidth <= 780) showSide(false);
      }
    }
    const media = window.matchMedia?.('(max-width: 780px)');
    const resize = () => showSide(!media.matches);
    media?.addEventListener('change', resize);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', escape);
    return () => {
      media?.removeEventListener('change', resize);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', escape);
    };
  }, []);
  const vision = !agent.textOnly && catalog[agent.provider]?.vision;
  const [threads, setThreads] = useState<Message[][]>([[]]);
  const [index, select] = useState(0);
  const messages = threads[index]!;
  const [draft, write] = useState('');

  const [output, mode] = useState<Output>('chat');
  const exclusive = ['video', 'image', 'search'].includes(output);
  const referenceMode = agent.provider === 'grok' && (output === 'image' || output === 'video');
  const format = fileFormat(output);
  const canGenerate = !agent.textOnly && agent.images && !!catalog[agent.provider]?.image;
  const [textOnlyDraft, preferText] = useState(false);
  const imageIntent =
    /^(?:please\s+)?(?:(?:can|could|would) you\s+)?(?:please\s+)?(?:generate|create|make|draw|render|paint)\s+(?:me\s+)?(?:(?:a|an|the)\s+)?(?:image|picture|photo|illustration|drawing|painting|portrait|poster|logo|sketch)(?:\s+(?:of|for|showing|depicting|with|featuring)\b|\s*[:.!?]|$)/i.test(
      draft.trim(),
    );
  const autoImage = canGenerate && !hasFiles && output === 'chat' && !textOnlyDraft && imageIntent;
  const sendMode = autoImage ? 'image' : output;
  const prompt = draft.trim() || (output === 'chat' && files.some((file) => file.image)
    ? 'Describe the attached images and transcribe any visible text.'
    : '');
  const mediaHint = output === 'chat' && agent.provider === 'custom' &&
    (imageIntent || /^(?:please )?(?:generate|create|make|render) (?:a )?video\b/i.test(draft.trim()))
    ? 'This subscription can write a prompt or script. Image and video generation are unavailable in this chat.'
    : '';
  const [pending, setPending] = useState<Message[]>();
  const [partial, update] = useState('');
  const [notice, notify] = useState('');
  const [reading, setReading] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const busy = !!pending;
  const [saving, setSaving] = useState(false);
  const locked = busy || reading || saving;
  async function saveText() {
    setSaving(true);
    try {
      await request('/api/local/account/save', {
        userId,
        agent: agent.id,
        messages: messages.map(({ role, content }) => ({ role, content })),
      });
      loadSaved();
      notify('Saved a text copy. Files and media stay in this tab.');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Could not save chat.');
    } finally {
      setSaving(false);
    }
  }
  const [edit, setEdit] = useState<number>();
  const [speaking, speak] = useState<number>();
  useEffect(
    () => () => {
      controller.current?.abort();
      window.speechSynthesis?.cancel();
    },
    [],
  );
  useEffect(() => {
    if (log.current && follow.current) log.current.scrollTop = log.current.scrollHeight;
  }, [partial, pending, messages]);

  function reset() {
    preferText(false);
    write('');
    attach([]);
    tools(false);
    mode('chat');
    setEdit(undefined);
    notify('');
  }
  function switchChat(next: number, target = threads[next], keep = true) {
    if (next === index && target === messages && keep) {
      if (window.innerWidth <= 780) showSide(false);
      return;
    }
    if (keep && edit === undefined && (draft || files.length || output !== 'chat')) {
      drafts.current.set(messages, { text: draft, files, output });
    }
    reset();
    if (target) {
      const cached = drafts.current.get(target);
      drafts.current.delete(target);
      if (cached) {
        write(cached.text);
        attach(cached.files);
        mode(cached.output);
      }
    }
    window.speechSynthesis?.cancel();
    speak(undefined);
    select(next);
    follow.current = true;
    showScroll(false);
    search('');
    if (window.innerWidth <= 780) showSide(false);
  }
  async function send(next: Message[]) {
    if (controller.current || reading) return;
    const request = new AbortController();
    controller.current = request;
    follow.current = true;
    setPending(next);
    update('');
    notify('');
    try {
      const result = await ask(agent.id, next, request.signal, update, userId);
      if (request.signal.aborted) return;
      const answer: Message = {
        role: 'assistant',
        content: result.content,
        ...(result.video && { video: result.video }),
        ...(result.sources && { sources: result.sources }),
      };
      const target = fileFormat(next.at(-1)?.output);
      if (target) {
        try {
          answer.content = formatFile(target, result.content);
          answer.output = target;
        } catch {
          throw Error('The reply was incomplete or in the wrong format. Try a smaller file or regenerate.');
        }
      }
      if (result.image)
        answer.files = [
          { name: 'generated.' + result.image.split(';')[0]!.split('/')[1], image: result.image },
        ];
      setThreads((all) => all.map((t, i) => (i === index ? [...next, answer] : t)));
      reset();
    } catch (error) {
      notify(request.signal.aborted ? 'Stopped.' : error instanceof Error ? error.message : 'Try again.');
    } finally {
      controller.current = null;
      setPending(undefined);
      update('');
      requestAnimationFrame(() => input.current?.focus());
    }
  }
  function removeAttachment(index?: number) {
    attach(index === undefined ? [] : files.filter((_, i) => index !== i));
    notify('');
  }
  async function add(items: FileList | null) {
    if (!items?.length || locked) return;
    if (referenceMode && (hasFiles || items.length !== 1 || !items[0]?.type.startsWith('image/'))) {
      notify('Use one PNG, JPEG or WebP as a starting image.');
      return;
    }
    if (exclusive && !referenceMode) {
      notify('Switch back to chat before attaching files.');
      return;
    }
    const batch = Array.from(items);
    const imgs = batch.filter((f) => f.type.startsWith('image/'));
    if (!vision && imgs.length === batch.length) {
      notify('This agent accepts text and documents with selectable text. Switch agents to analyze images.');
      return;
    }
    if (
      imgs.length + files.filter((f) => f.image).length > 20 ||
      batch.length - imgs.length + files.filter((f) => !f.image).length > 20
    ) {
      notify('Attach up to 20 documents and 20 images per message.');
      return;
    }
    if (
      imgs.reduce((sum, f) => sum + f.size, 0) +
        files.reduce(
          (sum, f) => sum + (f.image ? Math.floor((f.image.length - f.image.indexOf(',') - 1) * 0.75) : 0),
          0,
        ) >
      15 * 1024 * 1024
    ) {
      notify('Choose images totaling up to 15 MiB.');
      return;
    }
    setReading(true);
    notify('');
    const added: FilePart[] = [];
    const errors: string[] = [];
    for (const item of batch) {
      report('Reading ' + (added.length + errors.length + 1) + ' of ' + batch.length);
      try {
        added.push(await readAttachment(item, vision));
      } catch (e) {
        errors.push(item.name + ' — ' + (e instanceof Error ? e.message : 'Could not read file.'));
      }
    }
    attach([...files, ...added]);
    if (errors.length)
      notify(errors[0] + (errors.length > 1 ? ' (' + errors.length + ' files skipped)' : ''));
    setReading(false);
    report('');
  }
  function choose(value: Output) {
    tools(false);
    notify('');
    mode(value);
    input.current?.focus();
  }
  function newChat(history: Message[] = []) {
    if (locked) return;
    if (!messages.length && !draft && !files.length) {
      setThreads(threads.map((t, i) => (i === index ? history : t)));
      switchChat(index, history, false);
    } else {
      setThreads([...threads, history]);
      switchChat(threads.length);
    }
    search('');
    input.current?.focus();
  }
  async function reopen(id: string) {
    setSaving(true);
    try {
      const result = await request<{ messages: Message[] }>('/api/local/account/chat/' + id);
      newChat(result.messages);
    } catch {
      notify('Could not open this saved chat.');
    } finally {
      setSaving(false);
    }
  }
  function download(text: string, name: string, mime: string) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: mime + ';charset=utf-8' }));
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  function exportChat() {
    const text = messages
      .map(
        (m) =>
          '## ' +
          (m.role === 'user' ? 'You' : agent.name) +
          '\n\n' +
          m.content +
          (m.files || []).map((f) => '\n\n[' + f.name + ']').join(''),
      )
      .join('\n\n');
    download(text, 'conversation.md', 'text/markdown');
  }
  const empty = !messages.length && !busy;
  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase());
  const selected = pending?.at(-1)?.output;
  const actions = [
    ...(canGenerate ? [{ value: 'image' as const, Icon: ImagePlus }] : []),
    ...(!agent.textOnly && agent.video ? [{ value: 'video' as const, Icon: Film }] : []),
    ...(!agent.textOnly && agent.search ? [{ value: 'search' as const, Icon: Globe }] : []),
  ];
  const shortcuts = actions.map(({ value, Icon }) => (
    <button type="button" key={value} disabled={locked || hasFiles} onClick={() => choose(value)}>
      <Icon size={17} />
      {labels[value]}
    </button>
  ));
  function bottom() {
    follow.current = true;
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
    showScroll(false);
  }
  const placeholder = generatePlaceholder();
  const count = files.filter((f) => f.image).length;
  const fileSummary = [
    files.length > count && files.length - count + ' document' + (files.length - count === 1 ? '' : 's'),
    count > 0 && count + ' image' + (count === 1 ? '' : 's'),
  ]
    .filter(Boolean)
    .join(' · ');
  function generatePlaceholder() {
    if (format) return formats[format].placeholder;
    if (output === 'image') return hasFiles ? 'Describe how to edit this image…' : 'Describe an image…';
    if (output === 'video') return 'Describe a five-second video…';
    if (output === 'search') return 'What should I look up?';
    return hasFiles ? 'Ask about your files…' : 'Ask anything';
  }
  return (
    <main id="main" className={ui.shell} data-dark={dark} aria-label={'Chat with ' + agent.name}>
      {sidebar && (
        <>
          <button className={ui.scrim} aria-label="Close sidebar" onClick={() => showSide(false)} />
          <aside className={ui.sidebar}>
            <div className={ui.brand}>
              <Mark />
              SDBX
              <button aria-label="Collapse sidebar" onClick={() => showSide(false)}>
                <PanelLeft size={19} />
              </button>
            </div>
            <button onClick={() => newChat()} disabled={locked}>
              <SquarePen size={18} />
              New chat
            </button>
            <label className={ui.lookup}>
              <Search size={18} />
              <input
                placeholder="Search chats"
                aria-label="Search chats"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {leave && (
              <button onClick={leave}>
                <ArrowLeft size={18} />
                Marketplace
              </button>
            )}
            <div className={ui.recent}>
              <h2>Chats in this tab</h2>
              {threads
                .map((t, i) => ({ t, i }))
                .reverse()
                .filter(({ t }) => !query || t.some((m) => matches(m.content)))
                .map(({ t, i }) => (
                  <div key={i} className={ui.row} data-current={i === index}>
                    <button disabled={locked} onClick={() => switchChat(i)}>
                      <MessageSquare size={15} />
                      <span>{t[0]?.content || drafts.current.get(t)?.text || 'New conversation'}</span>
                    </button>
                    {!!t.length && (
                      <button
                        aria-label="Remove from this tab"
                        disabled={locked}
                        onClick={() => {
                          if (!confirm('Remove this conversation from this tab? Saved copies will remain.'))
                            return;
                          const rest = threads.filter((_, j) => j !== i);
                          setThreads(rest.length ? rest : [[]]);
                          drafts.current.delete(t);
                          const next = Math.max(0, index - 1);
                          if (i === index) switchChat(next, rest[next] ?? [], false);
                          else if (i < index) select(index - 1);
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                ))}
              {!!saved.length && <h2>Saved chats</h2>}
              {saved
                .filter((c) => matches((c.title || '') + ' ' + new Date(c.created).toLocaleString()))
                .map((c) => (
                  <button key={c.id} disabled={locked} onClick={() => void reopen(c.id)}>
                    <Bookmark size={15} />
                    <span title={new Date(c.created).toLocaleString()}>
                      {c.title || new Date(c.created).toLocaleString()}
                    </span>
                  </button>
                ))}
            </div>
            <div className={ui.profile}>
              <b>{(userName || agent.name).slice(0, 1).toUpperCase()}</b>
              <span>{userName || agent.name}</span>
              <button
                aria-label={dark ? 'Light mode' : 'Dark mode'}
                onClick={switchTheme}
              >
                {dark ? <Sun size={18} /> : <Moon size={18} />}
              </button>
            </div>
          </aside>
        </>
      )}
      <section
        className={ui.workspace}
        onDragOver={(e) => {
          e.preventDefault();
          dragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) dragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          dragging(false);
          void add(e.dataTransfer.files);
        }}
      >
        {drag && <div className={ui.drop}>Drop files to attach</div>}
        <header className={ui.bar}>
          {!sidebar && (
            <>
              <button aria-label="Open sidebar" onClick={() => showSide(true)}>
                <PanelLeft size={19} />
              </button>
              <button title="New chat" aria-label="New chat" onClick={() => newChat()} disabled={locked}>
                <SquarePen size={18} />
              </button>
            </>
          )}
          <div ref={detailBox} className={ui.detail}>
            <button aria-expanded={details} onClick={() => info(!details)}>
              <span className={ui.providerIcon} aria-hidden="true"><ProviderLogo provider={agent.provider} /></span>
              <strong>{agent.name}</strong>
              <ChevronDown size={16} />
            </button>
            {details && (
              <div className={ui.pop}>
                <strong>{catalog[agent.provider].name}</strong>
                <span>{agent.endpointHost ? agent.model : 'Automatic model selection'}</span>
                {agent.owner && <span>By {agent.owner}</span>}
                <p>{agent.description}</p>
                <span>
                  {agent.endpointHost === 'bettergpt-keys.vercel.app'
                    ? 'Text and documents with selectable text. This connection currently accepts text only.'
                    : vision ? 'Documents and images' : 'Documents only'}
                  {actions.map((a) => ' · ' + labels[a.value])}
                </span>
                {leave && (
                  <button onClick={leave}>
                    <ArrowLeft size={16} />
                    Switch agent
                  </button>
                )}
              </div>
            )}
          </div>

          {userId && (
            <button
              aria-label="Save chat"
              title="Save a text copy"
              onClick={() => void saveText()}
              disabled={locked || !messages.length}
            >
              <Bookmark size={17} />
              <span>Save</span>
            </button>
          )}
          <button
            aria-label="Export conversation"
            title="Export Markdown"
            onClick={exportChat}
            disabled={!messages.length}
          >
            <Download size={18} />
          </button>
        </header>
        <div className={empty ? ui.start : ui.live}>
          {empty && <h1>What’s on your mind?</h1>}
          <div
            ref={log}
            className={ui.log}
            role="log"
            aria-label="Conversation"
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 70;
              showScroll(!follow.current);
            }}
          >
            <div className={ui.turns}>
              {(pending || messages).map((m, i) => {
                const mine = m.role === 'user';
                const generated = fileFormat(m.output);
                return (
                  <div key={i} className={mine ? ui.mine : ui.answer}>
                    {mine && m.files?.length ? (
                      <details className={ui.bundle} open={m.files.length <= 3}>
                        <summary>
                          {m.files.length} attachment{m.files.length === 1 ? '' : 's'}
                        </summary>
                        <div>
                          {m.files.map((f, j) =>
                            f.image ? (
                              <a key={j} href={f.image} download={f.name} title={f.name}>
                                <img src={f.image} alt={f.name} />
                              </a>
                            ) : (
                              <span className={ui.doc} key={j}>
                                <FileText size={16} />
                                {f.name}
                              </span>
                            ),
                          )}
                        </div>
                      </details>
                    ) : null}
                    {!mine &&
                      m.files?.map(
                        (f, j) =>
                          f.image && (
                            <a key={j} href={f.image} download={f.name}>
                              <img
                                className={ui.photo}
                                src={f.image}
                                alt={f.name}
                                onLoad={() => {
                                  if (follow.current && log.current)
                                    log.current.scrollTop = log.current.scrollHeight;
                                }}
                              />
                              Download image
                            </a>
                          ),
                      )}
                    {m.video && (
                      <>
                        <video controls playsInline src={m.video} />
                        <a href={m.video} target="_blank" rel="noopener noreferrer">
                          Open video to save a copy
                        </a>
                      </>
                    )}
                    {generated && (
                      <button
                        className={ui.download}
                        onClick={() => download(m.content, 'generated.' + generated, formats[generated].mime)}
                      >
                        <Download size={16} /> Download {generated.toUpperCase()}
                      </button>
                    )}
                    {mine ? (
                      <p>{m.content}</p>
                    ) : generated && generated !== 'md' ? (
                      <pre className={ui.preview}>{m.content}</pre>
                    ) : (
                      <Markdown text={m.content} />
                    )}
                    {m.sources?.length ? (
                      <div className={ui.sources}>
                        {m.sources.map((url, j) => (
                          <a key={url} href={url} target="_blank" rel="noopener noreferrer">
                            {j + 1}. {new URL(url).hostname}
                          </a>
                        ))}
                      </div>
                    ) : null}
                    <div className={ui.actions}>
                      <button
                        aria-label="Copy message"
                        title="Copy"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(m.content);
                            notify('Copied.');
                          } catch {
                            notify('Clipboard access unavailable.');
                          }
                        }}
                      >
                        <Copy size={15} />
                      </button>
                      {mine ? (
                        <button
                          aria-label="Edit message"
                          disabled={locked}
                          onClick={() => {
                            setEdit(i);
                            write(m.content);
                            attach(m.files ?? []);
                            mode(m.output ?? 'chat');
                            input.current?.focus();
                          }}
                        >
                          <Pencil size={15} />
                        </button>
                      ) : (
                        <>
                          <button
                            aria-label="Branch into new chat"
                            title="Branch into new chat"
                            disabled={locked || hasFiles || !!draft}
                            onClick={() => newChat(messages.slice(0, i + 1))}
                          >
                            <GitBranch size={15} />
                          </button>
                          {i === messages.length - 1 && (
                            <button
                              aria-label="Regenerate reply"
                              title="Regenerate"
                              disabled={locked || !!draft || hasFiles}
                              onClick={() => void send(messages.slice(0, i))}
                            >
                              <RotateCcw size={15} />
                            </button>
                          )}
                          {agent.provider === 'grok' &&
                            m.files?.[0]?.image &&
                            m.files[0].image.length <= 4194330 &&
                            actions
                              .filter((a) => a.value !== 'search')
                              .map(({ value, Icon }) => (
                                <button
                                  key={value}
                                  disabled={locked || hasFiles || !!draft || edit !== undefined}
                                  onClick={() => {
                                    attach(m.files!);
                                    choose(value);
                                  }}
                                >
                                  <Icon size={15} />
                                  {value === 'image' ? 'Edit image' : 'Animate'}
                                </button>
                              ))}
                          {canGenerate && !m.files && !m.video && (
                            <button
                              disabled={locked || !!draft || hasFiles || edit !== undefined}
                              title="Draft an image prompt from this reply"
                              onClick={() => {
                                mode('image');
                                write(('Illustrate this idea:\n' + m.content).slice(0, 10000));
                                input.current?.focus();
                              }}
                            >
                              <ImagePlus size={15} /> Illustrate
                            </button>
                          )}
                          {window.speechSynthesis && !m.files && !m.video && (
                            <button
                              aria-label={speaking === i ? 'Stop reading' : 'Read aloud'}
                              onClick={() => {
                                speechSynthesis.cancel();
                                if (speaking === i) {
                                  speak(undefined);
                                  return;
                                }
                                const speech = new SpeechSynthesisUtterance(m.content);
                                speech.onend = speech.onerror = () => speak(undefined);
                                speak(i);
                                speechSynthesis.speak(speech);
                              }}
                            >
                              {speaking === i ? <Square size={15} /> : <Volume2 size={15} />}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
              {busy && (
                <div className={ui.partial}>
                  {partial ||
                    (selected === 'image'
                      ? 'Creating image…'
                      : selected === 'video'
                        ? 'Generating video… This can take several minutes.'
                        : selected === 'search'
                          ? 'Searching the web…'
                          : 'Thinking…')}
                </div>
              )}
            </div>
          </div>
          <div className={ui.dock}>
            {scrollButton && !empty && (
              <button className={ui.jump} aria-label="Scroll to latest" onClick={bottom}>
                <ArrowDown size={18} />
              </button>
            )}
            {mediaHint && !notice && !progress && !busy && (
              <div className={ui.notice} role="status">{mediaHint}</div>
            )}
            {(notice || progress) && (
              <div className={ui.notice} role="status">
                {progress || notice}
                {!progress && (
                  <button aria-label="Dismiss" onClick={() => notify('')}>
                    <X size={14} />
                  </button>
                )}
              </div>
            )}
            <form
              className={ui.box}
              onSubmit={(e) => {
                e.preventDefault();
                if (locked || !prompt) return;
                void send([
                  ...messages.slice(0, edit ?? messages.length),
                  { role: 'user', content: prompt, output: sendMode, ...(hasFiles && { files }) },
                ]);
              }}
            >
              {edit !== undefined && (
                <button type="button" disabled={locked} onClick={reset}>
                  Editing replaces later replies · Cancel
                </button>
              )}
              {hasFiles && (
                <>
                  <div className={ui.count}>
                    {fileSummary}
                    <button disabled={locked} type="button" onClick={() => removeAttachment()}>
                      Clear all
                    </button>
                  </div>
                  <div className={ui.files}>
                    {files.map((f, i) => (
                      <div key={i}>
                        {f.image ? <img src={f.image} alt="" /> : <FileText size={20} />}
                        <span title={f.name}>{f.name}</span>
                        <button
                          type="button"
                          disabled={locked}
                          aria-label={'Remove ' + f.name}
                          onClick={() => removeAttachment(i)}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
              <textarea
                ref={input}
                aria-label="Message"
                disabled={busy}
                rows={1}
                value={busy ? '' : draft}
                maxLength={10000}
                placeholder={placeholder}
                onChange={(e) => {
                  write(e.target.value);
                  if (!e.target.value.trim()) preferText(false);
                }}
                onPaste={(e) => {
                  if (e.clipboardData.files?.length) {
                    e.preventDefault();
                    void add(e.clipboardData.files);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
              <div className={ui.tools}>
                <input
                  hidden
                  type="file"
                  multiple
                  ref={upload}
                  aria-label="Choose attachment"
                  accept={
                    referenceMode
                      ? 'image/jpeg,image/png,image/webp'
                      : '.pdf,.txt,.md,.csv,.json,.js,.ts,.tsx,.py,.html,.css,.log,.xml,.yaml,.yml' +
                        (vision ? ',image/jpeg,image/png,image/webp' : '')
                  }
                  onChange={(e) => {
                    void add(e.target.files);
                    e.target.value = '';
                  }}
                />
                <div ref={menuBox} className={ui.toolMenu}>
                  <button
                    type="button"
                    aria-label="Add files and tools"
                    title="Add files and tools"
                    aria-expanded={menu}
                    disabled={locked}
                    onClick={() => tools(!menu)}
                  >
                    <Plus size={22} />
                  </button>
                  {menu && (
                    <div className={ui.pop}>
                      <button
                        type="button"
                        onClick={() => {
                          if (!referenceMode) choose('chat');
                          else tools(false);
                          upload.current?.click();
                        }}
                      >
                        <Paperclip size={17} />
                        Attach files
                      </button>
                      {referenceMode ? (
                        <small>One starting image up to 3 MiB</small>
                      ) : (
                        <small>
                          {agent.endpointHost === 'bettergpt-keys.vercel.app' &&
                            'This connection currently accepts text only. Paste the text from images or switch agents. '}
                          Up to 20 documents{vision && agent.endpointHost !== 'bettergpt-keys.vercel.app' ? ' + 20 images (15 MiB total for images)' : ''}. Text
                          PDFs up to 5 MB and 50 pages and 20,000 characters each.
                        </small>
                      )}
                      {shortcuts}
                      <button type="button" onClick={() => choose('md')}>
                        <FileText size={17} />
                        Write a document
                      </button>
                      <button type="button" onClick={() => choose('csv')}>
                        <FileSpreadsheet size={17} />
                        Create a table
                      </button>
                      <button type="button" onClick={() => choose('json')}>
                        <CodeXml size={17} />
                        Generate JSON
                      </button>
                    </div>
                  )}
                </div>
                {(!exclusive || referenceMode) && (
                  <button
                    type="button"
                    title="Attach files"
                    aria-label="Attach files"
                    disabled={locked}
                    onClick={() => upload.current?.click()}
                  >
                    <Paperclip size={18} />
                  </button>
                )}
                {sendMode !== 'chat' && (
                  <button
                    className={ui.chip}
                    type="button"
                    aria-label="Back to chat"
                    disabled={locked}
                    onClick={() => {
                      preferText(true);
                      choose('chat');
                    }}
                  >
                    {labels[sendMode]}
                    <X size={14} />
                  </button>
                )}

                <div className={ui.spacer} />
                <Dictation
                  key={index}
                  disabled={locked}
                  notify={notify}
                  append={(text) => write((old) => (old + ' ' + text).trim().slice(0, 10000))}
                />
                {busy ? (
                  <button
                    key="stop"
                    type="button"
                    aria-label="Stop generating"
                    className={ui.send}
                    onClick={() => controller.current?.abort()}
                  >
                    <Square size={15} fill="currentColor" />
                  </button>
                ) : (
                  <button
                    key="send"
                    type="submit"
                    aria-label="Send message"
                    disabled={locked || !prompt}
                    className={ui.send}
                  >
                    <ArrowUp size={21} />
                  </button>
                )}
              </div>
            </form>
            {empty && output === 'chat' && !draft && !hasFiles && (
              <div className={ui.quick} data-menu={menu}>
                {shortcuts}
                <button
                  disabled={locked}
                  onClick={() => {
                    write('Summarize the attached documents and highlight key findings.');
                    upload.current?.click();
                  }}
                >
                  <FileText size={17} />
                  Summarize PDFs
                </button>
                {actions.length < 3 && (
                  <button disabled={locked} onClick={() => choose('md')}>
                    <FilePlus2 size={17} />
                    Write a document
                  </button>
                )}
                {!actions.length && (
                  <button
                    disabled={locked}
                    onClick={() => {
                      write('Brainstorm ideas for ');
                      input.current?.focus();
                    }}
                  >
                    <Lightbulb size={17} />
                    Brainstorm
                  </button>
                )}
              </div>
            )}
            {autoImage && (
              <p className={ui.hint}>
                {agent.provider === 'gemini'
                  ? 'Gemini images require a paid Google API project.'
                  : 'Image generation uses the owner’s API credits.'}{' '}
                Remove “Create image” to send as text.
              </p>
            )}
            {exclusive && (
              <p className={ui.hint}>
                {output === 'video'
                  ? '5 seconds · 720p · Temporary link. Stopping may still incur charges.'
                  : output === 'search'
                    ? 'Only this question goes to web search.'
                    : output === 'image' && agent.provider === 'gemini'
                      ? 'Gemini images require a paid Google API project. Text chat has separate limits.'
                      : referenceMode
                        ? 'Optionally attach one starting image. Only this turn and the agent instructions are sent.'
                        : 'Only this prompt and the agent instructions go to the image model.'}
              </p>
            )}
          </div>
        </div>
        <footer>
          Sent to {agent.endpointHost || catalog[agent.provider].name}. Save a text copy before leaving.
          Verify important information.
        </footer>
      </section>
    </main>
  );
}
