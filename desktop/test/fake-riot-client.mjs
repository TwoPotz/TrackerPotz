// Simulated Riot Client: node fake-riot-client.mjs <folder> <key.pem> <cert.pem> [region]
// Writes the lockfile in <folder> (use it as LOCALAPPDATA) and records each request in hits.log.
// With no region it answers as if Valorant were closed, so the app never calls Riot.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';

const [dir, key, cert, region] = process.argv.slice(2);
const auth = `Basic ${Buffer.from('riot:test').toString('base64')}`;
const replies = {
  '/product-session/v1/external-sessions': region
    ? { a: { productId: 'valorant', launchConfiguration: { arguments: [`-ares-deployment=${region}`] } } } : {},
  '/entitlements/v1/token': { accessToken: 'fake', token: 'fake', subject: 'me' },
};
createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const ok = req.headers.authorization === auth && req.url in replies;
  appendFileSync(join(dir, 'hits.log'), `${ok ? 200 : 403} ${req.url}\n`);
  res.writeHead(ok ? 200 : 403, { 'content-type': 'application/json' }).end(JSON.stringify(ok ? replies[req.url] : {}));
}).listen(0, '127.0.0.1', function () {
  const config = join(dir, 'Riot Games', 'Riot Client', 'Config');
  mkdirSync(config, { recursive: true });
  writeFileSync(join(dir, 'hits.log'), '');
  writeFileSync(join(config, 'lockfile'), `Riot Client:1:${this.address().port}:test:https`);
});
