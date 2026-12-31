import {
  S3Client,
  CreateBucketCommand,
  PutObjectCommand,
  DeleteObjectCommand,
  DeleteBucketCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { randomUUID, createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const region = 'ap-south-1';
const Key = 'pilot.mp4';
export async function stage(client, bytes, Bucket = 'disfap-pilot-' + randomUUID()) {
  if (!bytes.length || bytes.length > 32 * 1024 ** 2 || bytes.toString('ascii', 4, 8) !== 'ftyp')
    throw Error('Use a standard MP4 up to 32 MiB.');
  await client.send(
    new CreateBucketCommand({ Bucket, CreateBucketConfiguration: { LocationConstraint: region } }),
  );
  console.log('Private pilot bucket in Mumbai:', Bucket);
  async function cleanup() {
    await client.send(new DeleteObjectCommand({ Bucket, Key }));
    await client.send(new DeleteBucketCommand({ Bucket }));
    console.log('Pilot bucket removed.');
  }
  try {
    const { ETag } = await client.send(
      new PutObjectCommand({
        Bucket,
        Key,
        Body: bytes,
        ContentType: 'video/mp4',
        ServerSideEncryption: 'AES256',
      }),
    );
    return {
      size: bytes.length,
      cleanup,
      async open(start, end, abortSignal) {
        const { Body } = await client.send(
          new GetObjectCommand({ Bucket, Key, IfMatch: ETag, Range: 'bytes=' + start + '-' + end }),
          { abortSignal },
        );
        return Body;
      },
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export let pilotMedia;
async function main() {
  process.env.AWS_PROFILE ||= 'disfap';
  const file = process.argv[2];
  if (!file || !(await stat(file)).isFile() || (await stat(file)).size > 32 * 1024 ** 2)
    throw Error('Run npm run aws:screen -- path/to/your.mp4 (32 MiB maximum)');
  const bytes = await readFile(file);
  if (spawnSync(process.execPath, ['scripts/package-marketplace.mjs'], { stdio: 'inherit' }).status !== 0)
    throw Error('Marketplace build failed');
  const client = new S3Client({ region });
  let closing = false;
  async function stop(code) {
    if (closing) return;
    closing = true;
    try {
      await pilotMedia?.cleanup();
    } catch (e) {
      console.error('Check the printed S3 bucket for manual cleanup.', e.message);
      code = 1;
    }
    process.exit(code);
  }
  const absolute = resolve(file);
  try {
    pilotMedia = await stage(client, bytes);
  } catch (error) {
    if (error.name !== 'AccessDenied' || !error.message.includes('s3:CreateBucket')) throw error;
    console.warn('S3 bucket creation denied. Playing the file locally without AWS charges.');
    process.env.DISFAP_SCREENING_FILE = absolute;
  }
  process.once('SIGINT', () => stop(0));
  process.once('SIGTERM', () => stop(0));
  setTimeout(() => stop(0), 65 * 60000);
  try {
    process.chdir('.marketplace-build');
    process.env.DISFAP_HOSTED = 'false';
    process.env.DISFAP_PREBUILT = 'true';
    process.env.DISFAP_LOCAL_DATA_DIR = resolve(
      '../.aws-pilot',
      createHash('sha256').update(bytes).digest('hex'),
    );
    const { server } = await import('./local-app.mjs');
    server.once('error', (e) => {
      console.error(e.message);
      void stop(1);
    });
  } catch (e) {
    console.error(e.message);
    await stop(1);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
