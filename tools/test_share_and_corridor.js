'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const share = require('../api/share');
const corridor = require('../api/corridor');
const U = require('../lib/page-utils');

function mockRes() {
  const r = { code: 200, headers: {}, body: '' };
  r.setHeader = (k, v) => { r.headers[k] = v; return r; };
  r.status = c => { r.code = c; return r; };
  r.send = b => { r.body = b; return r; };
  r.end = b => { r.body = b || ''; return r; };
  return r;
}
const ROW = { id: '11111111-1111-4111-8111-111111111111', external_id: 'abc-123', title: 'Choque <script>alert(1)</script> en la 57', road: '57D', kilometer: 20, state: 'Estado de México', municipality: 'Tepotzotlán', location_precision: 'exact', source_name: 'SSC "CDMX"', event_at: new Date().toISOString() };
const okFetch = rows => async () => ({ ok: true, json: async () => rows });

test('share: bots reciben HTML con Open Graph escapado y caché', async () => {
  for (const ua of ['meta-externalagent/1.1', 'SkypeUriPreview', 'Pinterest/0.2', 'bingbot/2.0', 'Embedly', 'Iframely', 'WhatsApp/2.23', 'facebookexternalhit/1.1', 'Twitterbot/1.0', 'TelegramBot', 'Discordbot/2.0', 'Slackbot-LinkExpanding', 'LinkedInBot/1.0', 'Googlebot/2.1', 'Applebot/1.0', 'Facebot']) assert.ok(share.isBot(ua), ua);
  const res = mockRes();
  await share.handler({ method: 'GET', query: { id: 'abc-123' }, headers: { 'user-agent': 'WhatsApp/2.23' } }, res, { fetch: okFetch([ROW]) });
  assert.equal(res.code, 200);
  assert.match(res.headers['Cache-Control'], /s-maxage=120, stale-while-revalidate=300/);
  assert.ok(!res.body.includes('<script>alert(1)'), 'sin XSS en el título');
  assert.match(res.body, /&lt;script&gt;/);
  assert.match(res.body, /property="og:image" content="https:\/\/www\.zero-vial\.com\.mx\/og-zero-vial\.png"/);
  assert.match(res.body, /og:url" content="https:\/\/www\.zero-vial\.com\.mx\/a\/abc-123"/);
  assert.match(res.body, /Fuente: SSC &quot;CDMX&quot;/);
});
test('share: alerta inexistente o error de red usa etiquetas por defecto', async () => {
  for (const f of [okFetch([]), async () => { throw new Error('down'); }]) {
    const res = mockRes();
    await share.handler({ method: 'GET', query: { id: 'nope' }, headers: { 'user-agent': 'Twitterbot' } }, res, { fetch: f });
    assert.equal(res.code, 200);
    assert.match(res.body, /Zero Vial — Alertas viales/);
  }
});
test('share: personas reciben 302 a /?alert= sin caché; id inválido no llega a Supabase', async () => {
  const res = mockRes();
  await share.handler({ method: 'GET', query: { id: 'abc 1' }, headers: { 'user-agent': 'Mozilla/5.0 Chrome' } }, res);
  assert.equal(res.code, 302);
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(res.headers.Location, '/');
  const r2 = mockRes();
  await share.handler({ method: 'GET', query: { id: 'abc-123' }, headers: { 'user-agent': 'Mozilla/5.0' } }, r2);
  assert.equal(r2.headers.Location, '/?alert=abc-123');
  let called = false;
  const r3 = mockRes();
  await share.handler({ method: 'GET', query: { id: 'x)&select=*' }, headers: { 'user-agent': 'Googlebot' } }, r3, { fetch: async () => { called = true; return { ok: true, json: async () => [] }; } });
  assert.equal(called, false);
});

test('hoy-no-circula usa la fecha de America/Mexico_City', () => {
  // 2026-11-30 03:00 UTC sigue siendo domingo 29 en CDMX (UTC-6).
  assert.equal(corridor.hoyNoCircula(new Date('2026-11-30T03:00:00Z')).name, 'domingo');
  const lun = corridor.hoyNoCircula(new Date('2026-11-30T15:00:00Z'));
  assert.equal(lun.name, 'lunes'); assert.equal(lun.color, 'Amarillo'); assert.equal(lun.placas, '5 y 6');
  assert.equal(corridor.hoyNoCircula(new Date('2026-12-02T15:00:00Z')).color, 'Rojo');
  assert.equal(corridor.hoyNoCircula(new Date('2026-11-28T18:00:00Z')).state, 'digito');
  assert.equal(corridor.hoyNoCircula(new Date('2026-11-29T18:00:00Z')).state, 'free');
});
test('corredor: filtra por carretera+estado, ventana de 72 h y escapa XSS', () => {
  const now = Date.now();
  const mk = (o) => ({ ...ROW, ...o });
  const rows = [
    mk({ id: 'a1', external_id: 'a1' }),
    mk({ id: 'a2', external_id: 'a2', road: '57D', state: 'Sonora', title: 'Otro 57' }),
    mk({ id: 'a3', external_id: 'a3', event_at: new Date(now - 80 * 3600e3).toISOString() }),
    mk({ id: 'a4', external_id: 'a4', road: null, location_label: 'Autopista Puebla-Orizaba km 164', state: 'Puebla', title: 'Cierre' })
  ];
  const pick = corridor.selectAlerts('mexico-queretaro', rows, now).map(a => a.id);
  assert.deepEqual(pick, ['a1']);
  assert.deepEqual(corridor.selectAlerts('puebla-orizaba', rows, now).map(a => a.id), ['a4']);
  const html = corridor.renderCorridor('mexico-queretaro', rows, { now });
  assert.ok(!html.includes('<script>alert(1)'));
  assert.match(html, /&lt;script&gt;alert\(1\)/);
  assert.match(html, /<link rel="canonical" href="https:\/\/www\.zero-vial\.com\.mx\/carretera\/mexico-queretaro">/);
  assert.match(html, /application\/ld\+json/);
  const ld = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1];
  assert.ok(!ld.includes('<')); JSON.parse(ld);
});
test('corredor: slug desconocido responde 404 y los válidos 200 con caché', async () => {
  const bad = mockRes();
  await corridor.handler({ method: 'GET', query: { slug: '__proto__' }, headers: {} }, bad, { fetch: okFetch([]) });
  assert.equal(bad.code, 404);
  const ok = mockRes();
  await corridor.handler({ method: 'GET', query: { slug: 'marchas-cdmx' }, headers: {} }, ok, { fetch: okFetch([{ ...ROW, state: 'Ciudad de México', event_type: 'scheduled_mobilization', title: 'Marcha en Reforma' }]) });
  assert.equal(ok.code, 200);
  assert.match(ok.headers['Cache-Control'], /s-maxage=120, stale-while-revalidate=300/);
  assert.match(ok.body, /Marcha en Reforma/);
  const hnc = mockRes();
  await corridor.handler({ method: 'GET', query: { slug: 'hoy-no-circula' }, headers: {} }, hnc, { fetch: async () => { throw new Error('no debe consultar'); } });
  assert.equal(hnc.code, 200);
});
test('sitemap y vercel.json incluyen las rutas nuevas', () => {
  const fs = require('fs'), path = require('path');
  const root = path.join(__dirname, '..');
  const sm = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  for (const slug of Object.keys(corridor.CORRIDORS)) assert.ok(sm.includes('/carretera/' + slug + '<'), slug);
  for (const u of ['/cdmx/marchas-hoy', '/hoy-no-circula', '/ayuda.html']) assert.ok(sm.includes(u + '<'), u);
  const v = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const rw = v.rewrites.map(r => r.source);
  for (const s of ['/a/:id', '/carretera/:slug', '/cdmx/marchas-hoy', '/hoy-no-circula']) assert.ok(rw.includes(s), s);
  assert.ok(rw.indexOf('/a/:id') < rw.indexOf('/api/(.*)'));
});
test('esc/safeId/jsonLd', () => {
  assert.equal(U.esc('<a href="x">&\''), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;');
  assert.equal(U.safeId('a/b'), ''); assert.equal(U.safeId('ok_1.2-3:x'), 'ok_1.2-3:x');
  assert.ok(!U.jsonLd({ a: '</script>' }).includes('<'));
});

test('og-zero-vial.png: PNG 1200x630 de menos de 200 KB', () => {
  const fs = require('fs'), path = require('path');
  const buf = fs.readFileSync(path.join(__dirname, '..', 'og-zero-vial.png'));
  assert.equal(buf.subarray(1, 4).toString(), 'PNG');
  assert.equal(buf.readUInt32BE(16), 1200); assert.equal(buf.readUInt32BE(20), 630);
  assert.ok(buf.length < 200 * 1024, 'pesa ' + buf.length);
});
test('Open Graph completo en index, páginas estáticas, share y corredor', async () => {
  const fs = require('fs'), path = require('path');
  const need = ['og:image:secure_url', 'og:image:type', 'og:image:width', 'og:image:height', 'og:image:alt', 'og:image"'];
  const check = (html, name) => { for (const k of need) assert.ok(html.includes('property="' + (k.endsWith('"') ? k : k + '"')), name + ' sin ' + k); assert.match(html, /og-zero-vial\.png/); };
  const root = path.join(__dirname, '..');
  for (const f of ['index', 'acerca', 'servicios', 'ayuda']) {
    const html = fs.readFileSync(path.join(root, f + '.html'), 'utf8');
    check(html, f);
    for (const k of ['og:site_name', 'og:title', 'og:description', 'og:url', 'og:type']) assert.ok(html.includes('property="' + k + '"'), f + ' sin ' + k);
    assert.match(html, /name="twitter:card" content="summary_large_image"/); assert.match(html, /rel="canonical"/); assert.match(html, /name="description"/);
  }
  assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /og:locale" content="es_MX"/);
  check(share.renderShareHtml('abc', null), 'share');
  check(corridor.renderCorridor('arco-norte', []), 'corredor');
});
test('config: mosaicos configurables solo con plantillas https válidas', () => {
  const cfg = require('../api/config');
  const keep = { ...process.env };
  try {
    delete process.env.TILES_LIGHT_URL; assert.equal(cfg.tilesConfig(), null);
    process.env.TILES_LIGHT_URL = 'http://x.test/{z}/{x}/{y}.png'; assert.equal(cfg.tilesConfig(), null);
    process.env.TILES_LIGHT_URL = 'https://t.test/{z}/{x}/{y}.png'; process.env.TILES_ATTRIBUTION = 'Prov <b>';
    const t = cfg.tilesConfig();
    assert.equal(t.light, t.dark); assert.equal(t.attribution, 'Prov <b>');
    process.env.TILES_DARK_URL = 'https://d.test/{z}/{x}/{y}.png'; assert.equal(cfg.tilesConfig().dark, 'https://d.test/{z}/{x}/{y}.png');
  } finally { for (const k of ['TILES_LIGHT_URL', 'TILES_DARK_URL', 'TILES_ATTRIBUTION']) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; } }
});
