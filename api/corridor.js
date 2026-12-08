// Vercel: /carretera/:slug, /cdmx/marchas-hoy y /hoy-no-circula -> /api/corridor?slug=...
// Páginas HTML rápidas (SEO) con las alertas recientes del corredor o tema.
const U = require('../lib/page-utils');

// roads: coincidencias numéricas (solo contra el campo "road" y dentro de states); names: texto normalizado (road + lugar + título).
const CORRIDORS = {
  'mexico-queretaro': { title: 'México–Querétaro (57D)', h1: 'Autopista México–Querétaro (57D)', roads: ['57', '57d'], names: ['mexico-queretaro', 'mexico queretaro', 'queretaro-mexico'], states: ['mexico','ciudad de mexico','hidalgo','queretaro'], places: 'Tepotzotlán, Huehuetoca, San Juan del Río y Querétaro' },
  'mexico-puebla': { title: 'México–Puebla (150D)', h1: 'Autopista México–Puebla (150D)', roads: ['150', '150d'], names: ['mexico-puebla', 'mexico puebla', 'puebla-mexico'], states: ['mexico','ciudad de mexico','puebla'], places: 'Chalco, San Martín Texmelucan y Puebla' },
  'puebla-orizaba': { title: 'Puebla–Orizaba (150D)', h1: 'Autopista Puebla–Orizaba (150D)', roads: ['150', '150d'], names: ['puebla-orizaba', 'puebla orizaba', 'orizaba-puebla', 'cumbres de maltrata', 'acatzingo'], states: ['puebla','veracruz'], places: 'Amozoc, Acatzingo, Cumbres de Maltrata y Orizaba' },
  'cuernavaca-acapulco': { title: 'Cuernavaca–Acapulco (95D)', h1: 'Autopista del Sol: Cuernavaca–Acapulco (95D)', roads: ['95', '95d'], names: ['cuernavaca-acapulco', 'cuernavaca acapulco', 'autopista del sol', 'acapulco-cuernavaca'], states: ['ciudad de mexico','morelos','guerrero'], places: 'Cuernavaca, Iguala, Chilpancingo y Acapulco' },
  'arco-norte': { title: 'Arco Norte (M40D)', h1: 'Arco Norte (M40D)', roads: ['40d', 'm40d'], names: ['arco norte'], states: ['mexico','hidalgo','tlaxcala','puebla'], places: 'Atlacomulco, Tula, Tlaxcala y Puebla' },
  'guadalajara-colima': { title: 'Guadalajara–Colima (54D)', h1: 'Autopista Guadalajara–Colima (54D)', roads: ['54', '54d'], names: ['guadalajara-colima', 'guadalajara colima', 'colima-guadalajara'], states: ['jalisco','colima'], places: 'Guadalajara, Ciudad Guzmán y Colima' },
  'monterrey-nuevo-laredo': { title: 'Monterrey–Nuevo Laredo (85D)', h1: 'Autopista Monterrey–Nuevo Laredo (85D)', roads: ['85', '85d'], names: ['monterrey-nuevo laredo', 'monterrey nuevo laredo', 'nuevo laredo-monterrey'], states: ['nuevo leon','tamaulipas'], places: 'Monterrey, Sabinas Hidalgo y Nuevo Laredo' },
  'toluca-mexico': { title: 'Toluca–México (15D)', h1: 'Autopista México–Toluca (15D)', roads: ['15', '15d'], names: ['mexico-toluca', 'toluca-mexico', 'mexico toluca', 'toluca mexico'], states: ['mexico','ciudad de mexico'], places: 'Lerma, Santa Fe y Toluca' },
  'saltillo-monterrey': { title: 'Saltillo–Monterrey (40D)', h1: 'Autopista Saltillo–Monterrey (40D)', roads: ['40', '40d'], names: ['saltillo-monterrey', 'saltillo monterrey', 'monterrey-saltillo'], states: ['coahuila','nuevo leon'], places: 'Saltillo, Santa Catarina y Monterrey' }
};
const TOPICS = {
  'marchas-cdmx': { title: 'Marchas y bloqueos en CDMX hoy', h1: 'Marchas y movilizaciones en CDMX', topic: true },
  'hoy-no-circula': { title: 'Hoy No Circula de hoy en CDMX y Edomex', h1: 'Hoy No Circula', topic: true }
};

const HNC_WEEK = [
  { dia: 'Lunes', color: 'Amarillo', placas: '5 y 6' },
  { dia: 'Martes', color: 'Rosa', placas: '7 y 8' },
  { dia: 'Miércoles', color: 'Rojo', placas: '3 y 4' },
  { dia: 'Jueves', color: 'Verde', placas: '1 y 2' },
  { dia: 'Viernes', color: 'Azul', placas: '9 y 0' }
];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

// Día de la semana y fecha en zona America/Mexico_City (independiente de la zona del servidor).
function mxDay(date) {
  const d = date || new Date();
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const get = t => (p.find(x => x.type === t) || {}).value;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { weekday: wd, name: DIAS[wd], iso: `${get('year')}-${get('month')}-${get('day')}` };
}
function hoyNoCircula(date) {
  const d = mxDay(date);
  if (d.weekday >= 1 && d.weekday <= 5) return { ...d, state: 'restricted', ...HNC_WEEK[d.weekday - 1], text: `Hoy ${d.name} no circulan los vehículos con engomado ${HNC_WEEK[d.weekday - 1].color.toLowerCase()}, terminación de placas ${HNC_WEEK[d.weekday - 1].placas} y hologramas 1 y 2.` };
  if (d.weekday === 6) return { ...d, state: 'digito', text: 'Sábado: la restricción por holograma 1 y 2 depende del dígito de tu placa y del tipo de holograma. Verifica tu caso en la verificación vehicular.' };
  return { ...d, state: 'free', text: 'Domingo: sin restricción del Hoy No Circula.' };
}

function matchesCorridor(c, a) {
  const road = U.norm(a.road);
  const hay = U.norm([a.road, a.location_label, a.title].filter(Boolean).join(' '));
  // Un número de carretera (15, 40, 57...) existe en muchos estados: solo cuenta dentro de los estados del corredor.
  const st = U.norm(a.state);
  const inStates = !st || c.states.some(x => st.includes(x));
  if (inStates && c.roads.some(r => new RegExp('(^|[^a-z0-9])' + r + '([^a-z0-9]|$)').test(road))) return true;
  return c.names.some(n => hay.includes(n));
}
function matchesMarchas(a) {
  const st = U.norm(a.state);
  const cdmx = st.includes('ciudad de mexico') || st === 'cdmx';
  const mob = a.event_type === 'scheduled_mobilization' || a.event_type === 'protest';
  return (a.event_type === 'scheduled_mobilization' && (cdmx || st.includes('mexico'))) || (cdmx && mob) || (cdmx && /marcha|manifestaci|bloqueo|movilizaci/.test(U.norm(a.title)));
}

function selectAlerts(slug, rows, now) {
  const since = (now || Date.now()) - 72 * 3600 * 1000;
  const list = (rows || []).filter(a => {
    const t = Date.parse(a.event_at || a.created_at || '');
    return isFinite(t) && t >= since;
  });
  const pick = CORRIDORS[slug] ? list.filter(a => matchesCorridor(CORRIDORS[slug], a)) : slug === 'marchas-cdmx' ? list.filter(matchesMarchas) : [];
  return pick.sort((a, b) => Date.parse(b.event_at || b.created_at) - Date.parse(a.event_at || a.created_at)).slice(0, 30);
}

function alertItem(a, now) {
  const prec = U.precisionLabel(a.location_precision);
  const ref = a.external_id || a.id;
  const restored = a.traffic_status === 'restored' || a.traffic_status === 'flowing';
  return `<li class="al"><a href="/a/${encodeURIComponent(ref)}"><b>${U.esc(a.title)}</b></a>${restored ? ' <span class="ok">Circulación restablecida</span>' : ''}
<div class="meta">${U.esc(U.placeOf(a))}${prec ? ' · ' + U.esc(prec) : ''}</div>
<div class="meta">${U.esc(U.relTime(a.event_at || a.created_at, now))}${a.source_name ? ' · Fuente: ' + U.esc(a.source_name) : ''}</div></li>`;
}

const CSS = `:root{--bg:#f6f7f9;--fg:#111827;--mut:#5b6472;--card:#fff;--line:#e3e7ee;--acc:#FFB000}
@media(prefers-color-scheme:dark){:root{--bg:#0b0f14;--fg:#eef2f7;--mut:#9aa7b6;--card:#121923;--line:#223042}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
.wrap{max-width:820px;margin:0 auto;padding:0 16px}header{background:#0b0f14;color:#fff}header .wrap{display:flex;align-items:center;justify-content:space-between;height:56px}
header a{color:#fff;text-decoration:none;font-weight:800;letter-spacing:.05em}header a span{color:#FFD400}
h1{font-size:26px;line-height:1.2;margin:26px 0 6px}p.lead{color:var(--mut);margin:0 0 18px}
.cta{display:inline-block;background:var(--acc);color:#111;font-weight:800;padding:11px 18px;border-radius:10px;text-decoration:none;margin:4px 8px 4px 0}.cta.sec{background:transparent;border:1px solid var(--line);color:var(--fg)}
ul.als{list-style:none;padding:0;margin:18px 0}li.al{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-bottom:10px}
li.al a{color:var(--fg)}.meta{color:var(--mut);font-size:13px}.ok{font-size:12px;color:#15803d;font-weight:700}
.box{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:14px 0}table{width:100%;border-collapse:collapse}td,th{padding:7px 8px;border-bottom:1px solid var(--line);text-align:left;font-size:14px}tr.hoy{font-weight:800;background:rgba(255,176,0,.14)}
.note{color:var(--mut);font-size:13px;margin:18px 0}footer{padding:22px 0;color:var(--mut);font-size:13px}footer a{color:var(--mut)}`;

function pageShell({ title, description, path, h1, lead, body, jsonld }) {
  const url = U.SITE + path;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${U.esc(title)} | Zero Vial</title><meta name="description" content="${U.esc(description)}">
<link rel="canonical" href="${U.esc(url)}"><link rel="icon" href="/favicon.png"><meta name="theme-color" content="#0b0f14">
<meta property="og:type" content="website"><meta property="og:site_name" content="Zero Vial"><meta property="og:title" content="${U.esc(title)}"><meta property="og:description" content="${U.esc(description)}"><meta property="og:url" content="${U.esc(url)}"><meta property="og:image" content="${U.SITE}/og-zero-vial.png"><meta property="og:image:secure_url" content="${U.SITE}/og-zero-vial.png"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Zero Vial — Panorama vial y de seguridad en México"><meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${U.jsonLd(jsonld)}</script><style>${CSS}</style></head><body>
<header><div class="wrap"><a href="/">ZERO <span>VIAL</span></a><a href="/acerca.html" style="font-weight:600;letter-spacing:0">Conoce más</a></div></header>
<main class="wrap"><h1>${U.esc(h1)}</h1><p class="lead">${U.esc(lead)}</p>
<a class="cta" href="/">Abrir el mapa en vivo</a><a class="cta sec" href="/">Ver todas las alertas</a>
${body}
<p class="note">Zero Vial es una herramienta informativa: reúne reportes de distintas fuentes y no es tiempo real. La ubicación puede ser aproximada y no sustituye avisos ni instrucciones de las autoridades.</p></main>
<footer><div class="wrap">© 2026 Zero Vial · <a href="/">Mapa</a> · <a href="/ayuda.html">Ayuda</a> · <a href="/terminos.html">Términos</a> · <a href="/privacidad.html">Privacidad</a></div></footer></body></html>`;
}

function renderCorridor(slug, rows, opts) {
  const now = (opts && opts.now) || Date.now();
  const meta = CORRIDORS[slug] || TOPICS[slug];
  if (!meta) return null;
  const path = slug === 'hoy-no-circula' ? '/hoy-no-circula' : slug === 'marchas-cdmx' ? '/cdmx/marchas-hoy' : `/carretera/${slug}`;
  if (slug === 'hoy-no-circula') {
    const h = hoyNoCircula(new Date(now));
    const rowsHtml = HNC_WEEK.map((r, i) => `<tr class="${h.weekday === i + 1 ? 'hoy' : ''}"><td>${r.dia}</td><td>${r.color}</td><td>${r.placas}</td></tr>`).join('');
    const body = `<div class="box"><b>${U.esc(h.text)}</b></div>
<div class="box"><table><thead><tr><th>Día</th><th>Engomado</th><th>Terminación de placa</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
<h2>CDMX y Estado de México</h2><p>La restricción aplica a vehículos con holograma 1 y 2 en la Zona Metropolitana del Valle de México. Los hologramas 0 y 00 están exentos. En contingencia ambiental pueden aplicar restricciones adicionales: confirma siempre con la Comisión Ambiental de la Megalópolis.</p>`;
    const description = `${h.text} Consulta el calendario semanal del Hoy No Circula para CDMX y Edomex.`.slice(0, 300);
    return pageShell({ title: `Hoy No Circula ${h.name} ${h.iso}`, description, path, h1: `Hoy No Circula: ${h.name}`, lead: `Fecha: ${h.iso} (hora de la Ciudad de México).`, body, jsonld: { '@context': 'https://schema.org', '@type': 'WebPage', name: meta.title, url: U.SITE + path, inLanguage: 'es-MX', dateModified: new Date(now).toISOString() } });
  }
  const alerts = selectAlerts(slug, rows, now);
  const list = alerts.length ? `<ul class="als">${alerts.map(a => alertItem(a, now)).join('')}</ul>` : `<div class="box">Sin alertas registradas en las últimas 72 horas para este tema. Eso no garantiza que la vía esté libre: revisa el mapa para el panorama completo.</div>`;
  const lead = CORRIDORS[slug] ? `Alertas recientes (últimas 72 h) en el corredor ${CORRIDORS[slug].places}.` : 'Marchas, bloqueos y movilizaciones registradas en la Ciudad de México en las últimas 72 horas.';
  const description = alerts.length ? `${alerts.length} alerta(s) reciente(s): ${alerts[0].title}`.slice(0, 280) : `Alertas viales y de seguridad recientes: ${meta.title}. Fuente y precisión de ubicación en cada reporte.`;
  const jsonld = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: meta.title, url: U.SITE + path, inLanguage: 'es-MX', dateModified: new Date(now).toISOString(),
    mainEntity: { '@type': 'ItemList', numberOfItems: alerts.length, itemListElement: alerts.slice(0, 10).map((a, i) => ({ '@type': 'ListItem', position: i + 1, name: a.title, url: `${U.SITE}/a/${encodeURIComponent(a.external_id || a.id)}` })) } };
  return pageShell({ title: meta.title, description, path, h1: meta.h1, lead, body: list, jsonld });
}

async function handler(req, res, deps) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET, HEAD'); return res.status(405).end(); }
  const slug = String((req.query && req.query.slug) || '').toLowerCase();
  const known = Object.prototype.hasOwnProperty.call(CORRIDORS, slug) || Object.prototype.hasOwnProperty.call(TOPICS, slug);
  if (!known) {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=60');
    return res.status(404).send('<!doctype html><meta charset="utf-8"><title>No encontrado | Zero Vial</title><meta name="robots" content="noindex"><p>Página no encontrada. <a href="/">Ir a Zero Vial</a></p>');
  }
  let rows = [];
  if (slug !== 'hoy-no-circula') {
    const since = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
    try { rows = await U.sbGet(`alerts?select=${U.ALERT_FIELDS}&event_at=gte.${encodeURIComponent(since)}&order=event_at.desc&limit=400`, deps && deps.fetch); }
    catch (e) { rows = []; }
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
  return res.status(200).send(renderCorridor(slug, rows));
}

module.exports = (req, res) => handler(req, res);
module.exports.handler = handler;
module.exports.CORRIDORS = CORRIDORS;
module.exports.hoyNoCircula = hoyNoCircula;
module.exports.selectAlerts = selectAlerts;
module.exports.renderCorridor = renderCorridor;
