// One-run local integration test. No real account or external provider.
import { createServer } from 'node:http';
import { createHmac, randomBytes } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { partnerAccess } from '../partner-access.mjs';
import { screening } from '../screening.mjs';

const { chromium } = await import(process.env.DISFAP_PLAYWRIGHT || 'playwright');
const out = resolve('.aws-pilot/access-lab');
await mkdir(out, { recursive: true });
const file = resolve(out, 'pattern.mp4');
const result = spawnSync(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=640x360:rate=25',
    '-t',
    '16',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    file,
  ],
  { stdio: 'inherit' },
);
assert.equal(result.status, 0, 'ffmpeg is required');
const random = () => randomBytes(32).toString('hex');
const password = random(),
  seed = randomBytes(20),
  secret = random();
function otp(step = Math.floor(Date.now() / 30000)) {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', seed).update(bytes).digest();
  return String((digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}
const owner = random(),
  renter = random(),
  db = {},
  save = async () => {};
const player = await screening({ file, db, save });
let broker,
  claimed = false,
  attempts = 0,
  origin;
const style = `
*{box-sizing:border-box}body{margin:0;background:#faf9f3;color:#191a17;font:16px/1.45 system-ui}
header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #dddcd5;padding:18px 6%;font-weight:750}
header b{font-size:23px;letter-spacing:-1px}i{color:#fa5725;font-style:normal}small{font:600 12px monospace;letter-spacing:.08em}
main{width:min(88%,600px);margin:24px auto}h1{font-size:36px;line-height:1.1;letter-spacing:-1.6px;margin:15px 0}
p{color:#52534a}section{border:1.5px solid #191a17;padding:22px;border-radius:18px;background:white;box-shadow:3px 4px #191a17}
input,button{font:inherit;width:100%;padding:12px 18px;border:1px solid;border-radius:10px;margin:5px 0 12px}
button{background:#ff672e;font-weight:650;cursor:pointer}video{display:block;width:100%;border-radius:10px;background:black}
output{display:block;padding:12px 16px;background:#def4d5;border-radius:9px;font-weight:600;margin-top:14px}
output[hidden]{display:none}output.bad{background:#ffe2cd}`;
function page(isOwner) {
  return `<!doctype html><meta charset=utf-8><style>${style}</style><header><b><i>◈</i> DisFAP</b><small>ACCESS LAB / ${isOwner ? 'OWNER' : 'RENTER'}</small></header>
<main><small>LOCAL TEST PROVIDER · ONE SEAT</small>
<h1>${isOwner ? 'Approve a screening' : 'Test screening'}</h1>
<section id="card">${
    isOwner
      ? `<form><label>Owner password<input name="password" type="password" required></label>
<label>Authenticator code<input name="code" required></label><button>Verify &amp; approve</button></form>`
      : `<p>One 12-second viewing pass.</p><button>Start watching</button>`
  }</section>
<output hidden></output></main><script>
const card=document.querySelector('section'),box=document.querySelector('output');
function message(text,error=false){box.hidden=false;box.className=error?'bad':'';box.textContent=text}
const owner=${isOwner};
document.querySelector(owner?'form':'button').addEventListener(owner?'submit':'click',async e=>{
 e.preventDefault();
 const res=await fetch(owner?'/approve':'/start',{method:'POST',body:JSON.stringify(owner?Object.fromEntries(new FormData(e.target)): {})});
 if(!res.ok)return message('Access denied · HTTP '+res.status,true);
 if(owner){
   card.innerHTML='<strong>Local test provider</strong><p>One renter can start a screening within 60 seconds. Only the video is available to the renter.</p>';
   message('Password and one-time code verified · Approved');return;
 }
 const {expiresAt}=await res.json();
 const v=document.createElement('video');v.muted=true;v.autoplay=true;v.playsInline=true;v.controls=true;v.src='/media';card.replaceChildren(v);
 const timer=setInterval(async()=>{
  const left=Math.ceil((expiresAt-Date.now())/1000);
  if(left>0){message('Playing · '+left+' seconds remaining');return}
  clearInterval(timer);v.pause();v.removeAttribute('src');v.load();
  card.innerHTML='<strong>Viewing pass expired</strong><p>The player closed automatically.</p>';
  const check=await fetch('/media',{headers:{Range:'bytes=0-15'},cache:'no-store'});
  message('Same media request after expiry · HTTP '+check.status,true);
 },100);
});
</script>`;
}
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const reply = (code, data = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  try {
    if ('http://' + req.headers.host !== origin) return reply(403);
    const identity = req.headers.cookie;
    const isOwner = identity === 'lab=' + owner,
      isRenter = identity === 'lab=' + renter;
    if (req.url === '/' && (isOwner || isRenter)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(page(isOwner));
    }
    if (req.url === '/media' && req.method === 'GET') {
      if (!isRenter || !db.screening) return reply(403);
      return await player.play({ id: 'viewer' }, db.screening.id, req, res);
    }
    if (req.method !== 'POST' || req.headers.origin !== origin) return reply(403);
    if (req.url === '/approve' && isOwner) {
      if (broker || ++attempts > 4) return reply(409);
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1024) return reply(400);
      }
      const form = JSON.parse(raw);
      if (form.password !== password || form.code !== otp()) return reply(403);
      const offer = {
        id: 'lab',
        category: 'Streaming',
        name: 'Test screening',
        provider: 'Local test provider',
        description: 'Lab fixture',
        launch: 'https://lab.invalid/start',
        minutes: 1,
        secret,
        agreement: {
          reference: 'local-test-only',
          origin: 'https://lab.invalid',
          hourlyRentals: true,
          expiresAt: new Date(Date.now() + 60000).toISOString(),
        },
      };
      broker = partnerAccess({ db, save, config: JSON.stringify([offer]) });
      return reply(200);
    }
    if (req.url === '/start' && isRenter && broker && !claimed) {
      claimed = true;
      const [status, link] = await broker.launch('lab', { id: 'viewer' });
      if (status !== 200) return reply(status);
      const code = new URLSearchParams(new URL(link.url).hash.slice(1)).get('code');
      assert.equal((await broker.redeem('lab', code, 'Bearer invalid'))[0], 401);
      const auth = 'Bearer ' + secret;
      const [result, grant] = await broker.redeem('lab', code, auth);
      if (result !== 200) return reply(result);
      assert.equal((await broker.redeem('lab', code, auth))[0], 403);
      const expiresAt = Math.min(grant.expiresAt, Date.now() + 12000);
      db.screening = { user: 'viewer', id: grant.session, expiresAt };
      return reply(200, { expiresAt });
    }
    reply(403);
  } catch (error) {
    console.error(error.message);
    if (!res.headersSent) reply(500);
    else res.destroy();
  }
});
const browser = await chromium.launch({ channel: 'chrome' });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
origin = 'http://127.0.0.1:' + server.address().port;
const shots = [];
async function view(key) {
  const context = await browser.newContext({ viewport: { width: 740, height: 625 } });
  await context.addCookies([{ name: 'lab', value: key, url: origin, httpOnly: true, sameSite: 'Strict' }]);
  const tab = await context.newPage();
  tab.setDefaultTimeout(18000);
  await tab.goto(origin);
  return tab;
}
async function record(tab, label) {
  const bytes = await tab.screenshot({ type: 'jpeg', quality: 85 });
  shots.push({ label, bytes: bytes.toString('base64'), at: new Date().toISOString() });
  console.log(label);
}
async function check(tab, path = '/media', method = 'GET') {
  return tab.evaluate(
    async ([url, method]) =>
      (await fetch(url, { method, headers: { Range: 'bytes=0-15' }, cache: 'no-store' })).status,
    [path, method],
  );
}
try {
  const a = await view(owner),
    b = await view(renter),
    other = await view(random());
  assert.equal(await check(b, '/start', 'POST'), 403);
  await a.fill('[name=password]', password);
  await a.fill('[name=code]', 'invalid');
  await a.click('button');
  await a.getByText(/Access denied/).waitFor();
  await record(a, '01 · Wrong code rejected');
  await a.fill('[name=code]', otp());
  await a.click('button');
  await a.getByText(/one-time code verified/).waitFor();
  await record(a, '02 · Owner approved');
  await b.click('button');
  await b.waitForFunction(() => document.querySelector('video')?.currentTime > 0.4);
  assert.equal(await check(b), 206);
  assert.equal(await check(other), 403);
  assert.equal(await check(a), 403);
  await record(b, '03 · Video playing in renter browser');
  await b.getByText(/after expiry · HTTP 403/).waitFor();
  assert.equal(await check(b), 403);
  assert.equal(await check(b, '/start', 'POST'), 403);
  await record(b, '04 · Expired pass rejected');
  const html = `<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><title>DisFAP · Access lab results</title>
 <style>${style}main{width:min(92%,1200px)}article{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:20px}figure{margin:0}img{width:100%;border:1px solid #bbb;border-radius:12px;margin-top:10px}</style>
 <main><small>DISFAP / LOCAL EXPERIMENT</small><h1>12 seconds of viewing access</h1>
 <p>Recorded ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST · Automated password and TOTP test. Both factors were generated by the test harness. The provider is a local fixture. No external service was used.</p>
 <output>Passed · video returned HTTP 206 during access and HTTP 403 after expiry.</output>
 <p>Before approval, access was denied. The provider rejected an invalid secret and reuse of its code. A third browser and the owner were also denied the renter’s video.</p>
 <article>${shots.map((s) => `<figure><b>${s.label}</b><br><small>${s.at}</small><img alt="${s.label}" src="data:image/jpeg;base64,${s.bytes}"></figure>`).join('')}</article></main>`;
  await writeFile(resolve(out, 'report.html'), html);
  const report = await browser.newPage({ viewport: { width: 1150, height: 1250 } });
  await report.setContent(html);
  await report.screenshot({ path: resolve(out, 'results.png'), fullPage: true });
  console.log('Passed. Report:', resolve(out, 'report.html'));
} finally {
  await browser.close();
  server.close();
}
