import { execFileSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { PrismaClient } from '@prisma/client';
import { desktopApps } from '../../services/api/dist/cloud/desktop-apps.js';
import { brokerAllowed } from './pilot-network.mjs';
import { resolve } from 'node:path';
import { statSync } from 'node:fs';
const env = process.env;
const screen = process.argv.indexOf('--screen');
if (screen !== -1) {
  const file = process.argv[screen + 1];
  if (!file || !file.toLowerCase().endsWith('.mp4') || !statSync(file).isFile()) {
    throw Error('Pass a local MP4 after --screen.');
  }
  env.DISFAP_SCREENING_FILE = resolve(file);
}
const run = (cmd, args) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const docker = (...args) => run('docker', args);
const aws = (...args) => JSON.parse(run('aws', ['ec2', ...args, '--output', 'json', '--no-cli-pager']));
if (
  env.AWS_REGION !== 'ap-south-1' ||
  env.CLOUD_PROVIDER !== 'aws' ||
  env.AWS_SESSION_INSTANCE_TYPE !== 't4g.small'
)
  throw Error('Expected Mumbai AWS demo configuration');
if (env.DFAP_ENV !== 'development') throw Error('Development only');
const fleet = aws(
  'describe-instances',
  '--filters',
  'Name=tag:dfap:session_id,Values=writer-*',
  'Name=instance-state-name,Values=pending,running,stopping,stopped',
).Reservations.flatMap((x) => x.Instances);
if (fleet.length)
  throw Error(
    'Review existing managed instances before starting the local reaper: ' +
      fleet.map((x) => x.InstanceId).join(', '),
  );
const group = aws('describe-security-groups', '--group-ids', env.AWS_SESSION_SECURITY_GROUP_ID)
  .SecurityGroups[0];
const ip = (await (await fetch('https://checkip.amazonaws.com')).text()).trim();
const allowed = brokerAllowed(group, ip);
if (process.argv.includes('--check')) {
  console.log(allowed ? 'Pilot network ready' : 'Preview only. Broker IP not approved.');
  process.exit(0);
}
if (!allowed && process.argv.includes('--allow-my-ip')) {
  aws(
    'authorize-security-group-ingress',
    '--group-id',
    group.GroupId,
    '--protocol',
    'tcp',
    '--port',
    '3389',
    '--cidr',
    ip + '/32',
  );
} else if (!allowed) {
  console.warn('Preview only. The broker needs TCP 3389 from the current public IPv4 /32.');
  env.DFAP_WRITER_PREVIEW = 'true';
  env.VITE_WRITER_PREVIEW = 'true';
}
for (const [name, port] of [
  ['disfap-postgres', '5432'],
  ['disfap-guacd', '4822'],
]) {
  const bindings = JSON.parse(docker('inspect', '--format', '{{json .HostConfig.PortBindings}}', name));
  const list = bindings[port + '/tcp'];
  if (list?.length !== 1 || list[0].HostIp !== '127.0.0.1' || list[0].HostPort !== port)
    throw Error('Expected loopback-only ' + name);
  docker('start', name);
}
const pg = (...args) => docker('exec', 'disfap-postgres', ...args);
for (let i = 0; i < 20; i++) {
  if (pg('sh', '-c', 'pg_isready -U disfap -d disfap || true').includes('accepting connections')) break;
  await wait(500);
}
const db = 'disfap_aws_pilot';
if (
  !pg(
    'psql',
    '-U',
    'disfap',
    '-d',
    'disfap',
    '-Atc',
    "SELECT 1 FROM pg_database WHERE datname='disfap_aws_pilot'",
  )
)
  pg('createdb', '-U', 'disfap', db);
const password = pg('printenv', 'POSTGRES_PASSWORD');
env.DATABASE_URL =
  'postgresql://disfap:' + encodeURIComponent(password) + '@127.0.0.1:5432/' + db + '?schema=public';
env.DFAP_DEV_FALLBACK = 'false';
env.DFAP_EVAL_SSH_PUBKEY = '';
env.DFAP_WRITER_PILOT = 'true';
env.VITE_DESKTOP_PILOT = 'true';
const execute = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit' });
execute(
  'node_modules/prisma/build/index.js',
  'migrate',
  'deploy',
  '--schema',
  'services/api/prisma/schema.prisma',
);
execute('scripts/demo/seed.mjs');
const prisma = new PrismaClient();
try {
  await prisma.workspaceTemplate.update({where:{id:'tmpl_linux_dev'},data:{maxSessionS:3600}});
  console.log('Pilot users:', await prisma.user.count());
} finally {
  await prisma.$disconnect();
}
{
  await import('../start-all.mjs');
  const endpoint = 'http://127.0.0.1:' + env.API_PORT + '/api/marketplace/licenses';
  const headers = { 'x-dfap-user': 'usr_owner', 'x-dfap-org': 'org_dev', 'content-type': 'application/json' };
  let response;
  for (let i = 0; i < 30; i++) {
    await wait(500);
    response = await fetch(endpoint + '/mine', { headers }).catch(() => null);
    if (response) break;
  }
  if (!response?.ok) throw Error('Desktop catalog unavailable: ' + response?.status);
  const existing = await response.json();
  for (const [applicationProfile, { name: softwareName, description }] of Object.entries(desktopApps)) {
    if (existing.some((x) => x.softwareName === softwareName)) continue;
    const result = await fetch(endpoint, {
      headers,
      method: 'POST',
      body: JSON.stringify({
        softwareName,
        version: 'Ubuntu',
        os: 'linux',
        category: ['krita', 'gimp', 'libreoffice-draw'].includes(applicationProfile) ? 'design' : 'productivity',
        description: description + ' Files disappear when the session ends.',
        maxDurationHours: 1,
        hourlyRateUsd: 0.05,
        applicationProfile,
      }),
    });
    if (!result.ok) throw Error(softwareName + ' listing failed: ' + result.status);
  }
  console.log('Desktop catalog ready on http://localhost:5173');
}
