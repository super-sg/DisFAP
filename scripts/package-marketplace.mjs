import { build } from 'vite';
import { mkdir, copyFile, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const out = resolve('.marketplace-build');
await mkdir(out, { recursive: true });
await build({
  root: resolve('apps/web'),
  configFile: false,
  publicDir: false,
  esbuild: { jsx: 'automatic' },
  define: { 'import.meta.env.VITE_MARKETPLACE_HOSTED': JSON.stringify('true') },
  plugins: [
    {
      name: 'marketplace-only',
      enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/src/main.tsx'))
          return code.replace(
            "import { App } from './App.js'",
            "import { LocalApp as App } from './local/LocalApp.js'",
          );
      },
      transformIndexHtml(html) {
        return html
          .replace(
            '<html lang="en">',
            '<html lang="en" data-type="software" data-radius="soft" data-buttons="tonal" data-ground="sage" data-motion="">',
          )
          .replace(
            '<head>',
            `<head>
    <meta name="page-type" content="software"><meta name="site-kind" content="software">
    <meta property="og:title" content="SDBX Digital Marketplace">
    <meta property="og:type" content="website">
    <meta property="og:description" content="Find a community AI agent or build your own with an editable template.">
    <meta property="og:url" content="https://marketplace-production-016ad8f1.up.railway.app/">
    <meta property="og:image" content="https://marketplace-production-016ad8f1.up.railway.app/share.jpg">
    <meta name="twitter:card" content="summary_large_image">`,
          )
          .replace(
            '<body>',
            '<body><!-- software / collage / sage / SDBX cream and orange / Funnel / nav-centre / dark-band / marquee-row -->',
          )
          .replace(/<link[^>]+fonts\.(?:googleapis|gstatic)\.com[^>]*>/g, '')
          .replace(
            /<meta name="theme-color"[^>]*>/,
            '<meta name="theme-color" content="#faf9f3"><link rel="icon" href="/mark.svg" />',
          )
          .replace(/<title>.*?<\/title>/, '<title>SDBX — Digital Marketplace</title>')
          .replace(
            /<meta name="description".*?>/,
            '<meta name="description" content="Explore AI agents and timed access from authorized providers." />',
          );
      },
    },
  ],
  build: { outDir: resolve(out, 'apps/web/dist'), emptyOutDir: true, target: 'es2023' },
});
await writeFile(
  resolve(out, 'apps/web/dist/mark.svg'),
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" stroke="#191a17" stroke-width="2.3" stroke-linejoin="round"><path fill="#191a17" d="M2 26 20 16 38 26 20 36Z"/><path fill="white" d="M2 20 20 10 38 20 20 30Z"/><path fill="#ad9cf5" d="M2 14 20 4 38 14 20 24Z"/></svg>',
);
const licenses = [
  'apps/web/src/local/taste',
  'apps/web/credits/lobe-icons',
  'node_modules/three',
  'node_modules/@fontsource-variable/source-serif-4',
  'node_modules/react',
  'node_modules/marked',
  'node_modules/pdfjs-dist',
  'node_modules/dompurify',
  'node_modules/react-dom',
  'node_modules/lucide-react',
  'node_modules/@fontsource-variable/funnel-display',
  'node_modules/@fontsource-variable/funnel-sans',
  'node_modules/@fontsource/dm-mono',
];
const notices = await Promise.all(
  licenses.map(async (dir) => {
    const content = await readFile(resolve(dir, dir.endsWith('/marked') ? 'LICENSE.md' : 'LICENSE'), 'utf8');
    return dir.split('/').at(-1) + '\n' + content;
  }),
);
await writeFile(resolve(out, 'apps/web/dist/notices.txt'), notices.join('\n\n'));
await copyFile('apps/web/src/local/share.jpg', resolve(out, 'apps/web/dist/share.jpg'));
for (const name of [
  'custom-api.mjs',
  'token-budget.mjs',
  'ai-catalog.json',
  'agent-chat.mjs',
  'accounts.mjs',
  'screening-owner.mjs',
]) {
  await copyFile(resolve('scripts', name), resolve(out, name));
}
await copyFile('scripts/local-app.mjs', resolve(out, 'server.mjs'));
await copyFile('scripts/screening.mjs', resolve(out, 'screening.mjs'));
await copyFile('scripts/partner-access.mjs', resolve(out, 'partner-access.mjs'));
await writeFile(
  resolve(out, 'Dockerfile'),
  `FROM node:24-alpine
WORKDIR /app
COPY server.mjs custom-api.mjs token-budget.mjs accounts.mjs agent-chat.mjs ai-catalog.json partner-access.mjs screening.mjs screening-owner.mjs ./
COPY apps/web/dist ./apps/web/dist
ENV DISFAP_HOSTED=true
CMD ["node", "server.mjs"]
`,
);
