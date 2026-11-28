'use strict';
// Utilidades compartidas por las páginas públicas (api/share.js y api/corridor.js).

const SITE = 'https://www.zero-vial.com.mx';
const DEFAULT_SUPABASE_URL = 'https://hjymytmsstmhivjdtxso.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_iJtw2kIhrCr1dSkKL8Mg3w_IWtbdIep';
const ALERT_FIELDS = 'id,external_id,title,detail,category,severity,state,municipality,road,kilometer,location_label,latitude,longitude,location_precision,event_type,traffic_status,source_name,event_at,created_at';

function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
// JSON dentro de <script type="application/ld+json">: evita cerrar el script con "</".
function jsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}
function norm(v) {
  return String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Identificador seguro para consultas REST: letras, números y . _ : -
function safeId(v) {
  const s = String(v == null ? '' : v).trim();
  return /^[A-Za-z0-9._:-]{1,120}$/.test(s) ? s : '';
}
function supabaseConf() {
  return {
    url: String(process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL).trim().replace(/\/+$/, ''),
    key: String(process.env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY).trim()
  };
}
async function sbGet(pathAndQuery, fetchImpl) {
  const { url, key } = supabaseConf();
  const f = fetchImpl || fetch;
  const r = await f(`${url}/rest/v1/${pathAndQuery}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000)
  });
  if (!r.ok) throw new Error('supabase ' + r.status);
  return r.json();
}
const PRECISION = { exact: 'ubicación exacta', point: 'ubicación exacta', road: 'sobre la carretera', approx: 'ubicación aproximada', zone: 'zona aproximada', area: 'zona aproximada', state: 'solo estado' };
function precisionLabel(p) { return PRECISION[String(p || '').toLowerCase()] || ''; }
function relTime(iso, now) {
  const t = Date.parse(iso || '');
  if (!isFinite(t)) return '';
  const min = Math.max(0, Math.round(((now || Date.now()) - t) / 60000));
  if (min < 2) return 'hace un momento';
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
}
function placeOf(a) {
  const road = a.road ? a.road + (a.kilometer != null && a.kilometer !== '' ? ` km ${a.kilometer}` : '') : '';
  return [road || a.location_label, a.municipality, a.state].filter(Boolean).filter((x, i, arr) => arr.indexOf(x) === i).join(', ');
}

module.exports = { SITE, ALERT_FIELDS, esc, jsonLd, norm, UUID_RE, safeId, supabaseConf, sbGet, precisionLabel, relTime, placeOf };
