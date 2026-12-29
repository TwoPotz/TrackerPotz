// Riot Client simulado: node fake-riot-client.mjs <carpeta> <key.pem> <cert.pem> [región]
// Escribe el lockfile en <carpeta> (úsala como LOCALAPPDATA) y anota cada consulta en hits.log.
// Sin región responde como si Valorant estuviera cerrado, así la app no llama a Riot.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { join } from 'node:path';

const [dir, key, cert, region] = process.argv.slice(2);
const auth = `Basic ${Buffer.from('riot:prueba').toString('base64')}`;
const replies = {
  '/product-session/v1/external-sessions': region
    ? { a: { productId: 'valorant', launchConfiguration: { arguments: [`-ares-deployment=${region}`] } } } : {},
  '/entitlements/v1/token': { accessToken: 'falso', token: 'falso', subject: 'yo' },
};
createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const ok = req.headers.authorization === auth && req.url in replies;
  appendFileSync(join(dir, 'hits.log'), `${ok ? 200 : 403} ${req.url}\n`);
  res.writeHead(ok ? 200 : 403, { 'content-type': 'application/json' }).end(JSON.stringify(ok ? replies[req.url] : {}));
}).listen(0, '127.0.0.1', function () {
  const config = join(dir, 'Riot Games', 'Riot Client', 'Config');
  mkdirSync(config, { recursive: true });
  writeFileSync(join(dir, 'hits.log'), '');
  writeFileSync(join(config, 'lockfile'), `Riot Client:1:${this.address().port}:prueba:https`);
});
