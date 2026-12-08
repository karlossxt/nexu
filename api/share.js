// Vercel: /a/:id -> /api/share?id=...
// Bots (WhatsApp, Facebook, X, Telegram...) reciben HTML con etiquetas Open Graph de la alerta;
// las personas son redirigidas a /?alert=<id>, donde la app abre el detalle.
const U = require('../lib/page-utils');

const BOT_RE = /WhatsApp|facebookexternalhit|Facebot|Twitterbot|TelegramBot|Discordbot|Slackbot|LinkedInBot|Googlebot|Applebot|meta-externalagent|SkypeUriPreview|Pinterest|bingbot|Embedly|Iframely/i;
const isBot = ua => BOT_RE.test(String(ua || ''));

const DEFAULT_META = {
  title: 'Zero Vial — Alertas viales y de seguridad en México',
  description: 'Panorama de bloqueos, accidentes y seguridad en carreteras de México, con fuente y precisión de ubicación en cada alerta.'
};

function metaForAlert(a) {
  if (!a) return { ...DEFAULT_META };
  const place = U.placeOf(a);
  const prec = U.precisionLabel(a.location_precision);
  const parts = [place, prec && prec[0].toUpperCase() + prec.slice(1), a.source_name && `Fuente: ${a.source_name}`].filter(Boolean);
  return {
    title: `${String(a.title || 'Alerta').slice(0, 110)} · Zero Vial`,
    description: (parts.join(' · ') || DEFAULT_META.description).slice(0, 280)
  };
}

function renderShareHtml(id, a) {
  const m = metaForAlert(a);
  const url = `${U.SITE}/a/${encodeURIComponent(id)}`;
  const img = `${U.SITE}/og-zero-vial.png`;
  const target = `/?alert=${encodeURIComponent(id)}`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${U.esc(m.title)}</title>
<meta name="description" content="${U.esc(m.description)}">
<link rel="canonical" href="${U.esc(url)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="Zero Vial">
<meta property="og:title" content="${U.esc(m.title)}"><meta property="og:description" content="${U.esc(m.description)}">
<meta property="og:image" content="${U.esc(img)}"><meta property="og:image:secure_url" content="${U.esc(img)}"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Zero Vial — Panorama vial y de seguridad en México"><meta property="og:url" content="${U.esc(url)}"><meta property="og:locale" content="es_MX">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${U.esc(m.title)}"><meta name="twitter:description" content="${U.esc(m.description)}"><meta name="twitter:image" content="${U.esc(img)}">
<script>location.replace(${JSON.stringify(target).replace(/</g, '\\u003c')})</script>
</head><body><p><a href="${U.esc(target)}">Ver la alerta en Zero Vial</a></p></body></html>`;
}

async function findAlert(id, fetchImpl) {
  const enc = encodeURIComponent(id);
  const filter = U.UUID_RE.test(id) ? `or=(external_id.eq.${enc},id.eq.${enc})` : `external_id=eq.${enc}`;
  const rows = await U.sbGet(`alerts?select=${U.ALERT_FIELDS}&${filter}&limit=1`, fetchImpl);
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

async function handler(req, res, deps) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET, HEAD'); return res.status(405).end(); }
  const id = U.safeId(req.query && req.query.id);
  if (!isBot(req.headers && req.headers['user-agent'])) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'User-Agent');
    res.setHeader('Location', id ? `/?alert=${encodeURIComponent(id)}` : '/');
    return res.status(302).end();
  }
  let alert = null;
  if (id) { try { alert = await findAlert(id, deps && deps.fetch); } catch (e) { alert = null; } }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
  res.setHeader('Vary', 'User-Agent');
  return res.status(200).send(renderShareHtml(id || '', alert));
}

module.exports = (req, res) => handler(req, res);
module.exports.handler = handler;
module.exports.isBot = isBot;
module.exports.metaForAlert = metaForAlert;
module.exports.renderShareHtml = renderShareHtml;
