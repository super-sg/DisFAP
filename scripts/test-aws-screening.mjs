import { createServer } from 'node:http';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { S3Client } from '@aws-sdk/client-s3';
import { stage } from './aws-screening.mjs';
import { screening } from './screening.mjs';

const calls = [];
const bytes = Buffer.from('0000ftypisom1234');
const s3 = createServer(async (req, res) => {
  calls.push(req.method);
  const data = [];
  for await (const chunk of req) data.push(chunk);
  if (req.method === 'PUT' && req.url.includes('pilot.mp4')) {
    assert.deepEqual(Buffer.concat(data), bytes);
    res.setHeader('etag', '"pilot"');
  }
  if (req.method === 'GET') {
    assert.equal(req.headers.range, 'bytes=4-7');
    assert.equal(req.headers['if-match'], '"pilot"');
    res.writeHead(206);
    return res.end('ftyp');
  }
  res.end();
});
s3.listen(0, '127.0.0.1');
await once(s3, 'listening');
const client = new S3Client({
  region: 'ap-south-1',
  forcePathStyle: true,
  endpoint: 'http://127.0.0.1:' + s3.address().port,
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
});
let app;
try {
  await assert.rejects(stage(client, Buffer.from('bad')));
  const remote = await stage(client, bytes);
  const cinema = await screening({ remote, db: {}, save: async () => {} });
  const user = { id: 'one' },
    other = { id: 'two' };
  const [, state] = await cinema.start(user);
  assert.equal((await cinema.start(other))[0], 409);
  assert.equal((await cinema.end(other))[0], 403);
  app = createServer((req, res) => cinema.play(user, state.screening.session.id, req, res));
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  const read = () => fetch('http://127.0.0.1:' + app.address().port, { headers: { Range: 'bytes=4-7' } });
  const result = await read();
  assert.equal(result.status, 206);
  assert.equal(await result.text(), 'ftyp');
  await cinema.end(user);
  assert.equal((await read()).status, 403);
  assert.equal((await cinema.start(other))[0], 200);
  await remote.cleanup();
  assert.deepEqual(calls, ['PUT', 'PUT', 'GET', 'DELETE', 'DELETE']);
  console.log('AWS screening test passed (local S3 stand-in)');
} finally {
  client.destroy();
  app?.close();
  s3.close();
}
