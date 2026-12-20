
/* =========================================
   SISTEMA ZERO VIAL v21.1
   ========================================= */

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>'"]/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;'
  }[char]));
}

function csvCell(value) {
  let text = String(value == null ? '' : value);
  if(/^\s*[=+\-@]/.test(text)) text = "'" + text;
  return '"' + text.replace(/"/g, '""') + '"';
}

/* =========================================
   CONFIGURACIÓN CENTRAL DE LINKS
   Todos los servidores/endpoints de la app.
   Los feeds se pueden sobrescribir desde las
   Variables de Vercel (RSS_PRI, RSS_SEC) y la
   app los toma vía /api/config.
   ========================================= */
const LINKS = {
  tilesLight: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  tilesDark: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  tilesSatellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  nominatim: 'https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&q={q}&limit=1&countrycodes=mx',
  photon: 'https://photon.komoot.io/api/?q={q}&limit=1&osm_tag=place:city&osm_tag=place:town&osm_tag=place:village',
  rssProxyJson: 'https://api.rss2json.com/v1/api.json?rss_url={u}',
  rssProxyRaw: 'https://api.allorigins.win/get?url={u}',
  weather: 'https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m,precipitation,visibility&timezone=auto',
  osrm: 'https://router.project-osrm.org/route/v1',
  waShare: 'https://wa.me/?text={t}',
  gmapsLink: 'https://www.google.com/maps/search/?api=1&query={lat},{lon}',
  logoFallback: 'https://cdn-icons-png.flaticon.com/512/1042/1042312.png',
  feeds: {
    pri: {
      label: 'RSS.app',
      placeholder: 'https://rss.app/feeds/...',
      url: 'https://rss.app/feeds/_xcLux4OS9bFKsrNa.xml'
    },
    sec: {
      label: 'Google News México',
      placeholder: 'https://news.google.com/rss/...',
      url: 'https://news.google.com/rss/search?q=accidente+OR+bloqueo+OR+asalto+carretera+mexico&hl=es-419&gl=MX&ceid=MX:es-419'
    }
  }
};

let alerts = []; 
let criticalPoints = [];

function colorWithAlpha(hex, alpha) {
  const raw = String(hex || '').replace('#', '');
  const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw;
  const r = parseInt(full.slice(0, 2), 16) || 0;
  const g = parseInt(full.slice(2, 4), 16) || 0;
  const b = parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r},${g},${b},${alpha})`;
}
function incidentClusterIcon(cluster) {
  const children = cluster.getAllChildMarkers();
  const count = children.length;
  const road = children.filter(m => m.category !== 'security').length;
  const security = count - road;
  const allExpired = count > 0 && children.every(m => m.expired);
  const critical = children.filter(m => m.severity === 'critical' && !m.expired).length;
  const critBadge = critical ? `<span class="cluster-crit" title="${critical} crítica${critical>1?'s':''}">${critical>99?'99+':critical}</span>` : '';
  const securityDominant = security > road;
  const color = allExpired ? '#64748B' : securityDominant ? '#DC2626' : '#F97316';
  const icon = allExpired ? 'fa-clock-rotate-left' : securityDominant ? 'fa-shield-halved' : 'fa-triangle-exclamation';
  const label = allExpired ? 'Alertas anteriores' : securityDominant ? 'Seguridad' : 'Incidencia vial';
  const size = count >= 100 ? 54 : count >= 25 ? 50 : count >= 10 ? 46 : 42;
  const countLabel = count > 999 ? '999+' : String(count);
  return L.divIcon({
    className: 'incident-cluster-wrap',
    html: `<div class="incident-cluster" style="--cluster:${color};--cluster-soft:${colorWithAlpha(color, .2)};--cluster-size:${size}px" title="${countLabel} ${label.toLowerCase()}"><i class="fa-solid ${icon}"></i><b>${countLabel}</b>${critBadge}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2]
  });
}
function casetaClusterIcon(cluster) {
  const count = cluster.getChildCount();
  const size = count >= 50 ? 48 : count >= 10 ? 44 : 40;
  return L.divIcon({
    className: 'incident-cluster-wrap',
    html: `<div class="incident-cluster" style="--cluster:#16A34A;--cluster-soft:${colorWithAlpha('#16A34A', .2)};--cluster-size:${size}px" title="${count} casetas"><i class="fa-solid fa-road-barrier"></i><b>${count}</b></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2]
  });
}

let activeRoute = null; 
let routeNearAlerts = []; 
let markers = L.markerClusterGroup({ disableClusteringAtZoom: 16, maxClusterRadius: 52, showCoverageOnHover: false, spiderfyDistanceMultiplier: 1.15, iconCreateFunction: incidentClusterIcon });
let alertAreaLayer = L.layerGroup();
let securityHeatLayer = L.layerGroup();
let securityHeatEnabled = false;
let staticLayer = L.layerGroup(); 
let risLayer = L.layerGroup();
let risMarkerLayer = L.markerClusterGroup({ disableClusteringAtZoom: 13, maxClusterRadius: 45, showCoverageOnHover: false, iconCreateFunction: incidentClusterIcon });
let trafficLayer = null;
let trafficEnabled = false;
let casetasLayer = L.markerClusterGroup({ disableClusteringAtZoom: 13, maxClusterRadius: 42, showCoverageOnHover: false, iconCreateFunction: casetaClusterIcon });
let casetasEnabled = false;
let feedInterval = null;
let ageInterval = null;
let processingQueue = []; 
let isProcessing = false;
let chartStatesInstance = null;
let chartTypesInstance = null;
let ucStatesInstance = null;
let ucTypesInstance = null;
let supabaseClient = null;
let zeroVialUser = null;
let authMode = 'login';
let landingAuthMode = 'login';
let zeroVialRole = 'user';
let zeroVialGuest = false;
const ZERO_VIAL_CANONICAL_ORIGIN = 'https://www.zero-vial.com.mx';

function enforceCanonicalOrigin() {
  if(window.location.hostname === 'zero-vial.com.mx') {
    window.location.replace(ZERO_VIAL_CANONICAL_ORIGIN + window.location.pathname + window.location.search + window.location.hash);
    return true;
  }
  return false;
}
function oauthReturnError() {
  const params=new URLSearchParams(window.location.search);
  const code=params.get('error_code')||'';
  const error=params.get('error')||'';
  const description=params.get('error_description')||'';
  if(!error && !code) return null;
  return {
    code,
    error,
    description,
    expired: code==='bad_oauth_state' || /oauth state has expired|state.*expired/i.test(description)
  };
}
function cleanOAuthErrorUrl() {
  const url=new URL(window.location.href);
  ['error','error_code','error_description','error_uri'].forEach(key=>url.searchParams.delete(key));
  history.replaceState({},document.title,url.pathname+(url.searchParams.toString()?'?'+url.searchParams.toString():'')+url.hash);
}

let centralWorkerHealthy = false;
let centralWorkerState = 'unknown';
let centralWorkerLastSuccess = null;
let centralWorkerStats = {};
const MAX_NOTIFICATION_AGE_MS = 15 * 60 * 1000;
let centralAlertsTimer = null;
let centralAlertsChannel = null;
const HISTORY_DAYS = 90;
const HISTORY_MAX_ROWS = 6000;
let historicalAlerts = [];
let historicalLoadedAt = 0;
let historicalLoadPromise = null;
let userPreferences = { categories:['road','security'], severities:['critical','high','medium','low'], states:[], radius_km:50, time_window_hours:3, blockages_only:false, push_enabled:false };
let correctionAlertId = null;
const chartInstances = {};
const diagnostics = { received:0, old:0, noise:0, queued:0, ia:0, accepted:0, noLocation:0, duplicates:0 };
function diagAdd(key, value=1) { diagnostics[key]=(diagnostics[key]||0)+value; }

function renderChartsInto(canvasSId, canvasTId, states, types) {
  const textColor = document.body.classList.contains('dark-mode') ? '#e0e0e0' : '#333';
  const cs = document.getElementById(canvasSId);
  if(cs) {
    const ctx = cs.getContext('2d');
    if(chartInstances[canvasSId]) chartInstances[canvasSId].destroy();
    chartInstances[canvasSId] = new Chart(ctx, { type: 'bar', data: { labels: Object.keys(states), datasets: [{ label: 'Incidentes', data: Object.values(states), backgroundColor: 'rgba(0, 188, 212, 0.6)', borderColor: 'rgba(0, 188, 212, 1)', borderWidth: 1 }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero:true, ticks: { precision:0, color: textColor } }, x: { ticks: { color: textColor } } } } });
  }
  const ct = document.getElementById(canvasTId);
  if(ct) {
    const ctx2 = ct.getContext('2d');
    if(chartInstances[canvasTId]) chartInstances[canvasTId].destroy();
    chartInstances[canvasTId] = new Chart(ctx2, { type: 'doughnut', data: { labels: Object.keys(types), datasets: [{ data: Object.values(types), backgroundColor: ['#ef5350', '#ffca28', '#66bb6a', '#ab47bc', '#29b6f6'] }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: textColor, font: {size: 10} } } } } });
  }
}

// MAPA
const lightLayer = L.tileLayer(LINKS.tilesLight, { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', subdomains: 'abc', maxZoom: 19 });
const darkLayer = L.tileLayer(LINKS.tilesDark, { attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', subdomains: 'abc', maxZoom: 19, className:'dark-map-tiles' });
const satelliteLayer = L.tileLayer(LINKS.tilesSatellite, { attribution: 'Imágenes &copy; Esri', maxZoom: 19 });
let baseMapMode = localStorage.getItem('nv_base_map') === 'satellite' ? 'satellite' : 'streets';
const map = L.map('map', { zoomControl: false }).setView([19.4326, -99.1332], 5);
L.control.zoom({ position: 'bottomright' }).addTo(map);
const PIN_LEGEND=[
  ['#94A3B8','Pin translúcido con ? · ubicación aproximada'],
  ['#DC2626','Incendio / seguridad grave'],
  ['#7C3AED','Seguridad'],
  ['#EA580C','Accidente'],
  ['#E11D48','Bloqueo / cierre'],
  ['#CA8A04','Obras'],
  ['#0284C7','Lluvia / inundación'],
  ['#0E7490','Visibilidad reducida'],
  ['#0D9488','Vehículo averiado'],
  ['#D97706','Tráfico'],
  ['#2563EB','Movilización programada'],
  ['#F97316','Incidencia vial'],
  ['#64748B','Alerta anterior']
];
// En escritorio la leyenda va abajo a la izquierda (junto a las herramientas del mapa):
// abajo a la derecha quedaba tapada por el panel de alertas.
const mapLegendControl=L.control({position:window.matchMedia('(min-width:701px)').matches?'bottomleft':'bottomright'});
mapLegendControl.onAdd=function(){
  const div=L.DomUtil.create('div','map-legend');
  div.innerHTML='<div class="map-legend-toggle"><i class="fa-solid fa-palette"></i><span>Símbolos del mapa</span><span class="mlt-badge">'+PIN_LEGEND.length+'</span></div>'+
    '<div class="map-legend-body">'+PIN_LEGEND.map(function(p){return '<div class="map-legend-row"><span class="map-legend-dot" style="background:'+p[0]+'"></span>'+p[1]+'</div>';}).join('')+'</div>';
  L.DomEvent.disableClickPropagation(div);
  div.querySelector('.map-legend-toggle').addEventListener('click',function(){div.classList.toggle('open');});
  return div;
};
mapLegendControl.addTo(map);
L.Control.MapTools = L.Control.extend({ options: { position: 'bottomleft' }, onAdd() { const div = L.DomUtil.create('div', 'nv-maptools'); div.setAttribute('role','toolbar'); div.setAttribute('aria-label','Herramientas del mapa'); div.innerHTML = '<button id="gps-toggle" class="nv-mtbtn" onclick="gpsTrack()" title="Mi ubicación" data-label="Mi ubicación" aria-label="Activar mi ubicación" aria-pressed="false"><i class="fa-solid fa-location-crosshairs"></i></button><button class="nv-mtbtn" onclick="map.setView([23.6345,-102.5528],5)" title="Vista nacional" data-label="Vista nacional" aria-label="Centrar mapa en México"><i class="fa-solid fa-map-location-dot"></i></button><button id="satellite-toggle" class="nv-mtbtn" onclick="toggleSatellite()" title="Vista satélite" data-label="Vista satélite" aria-label="Cambiar a vista satélite" aria-pressed="false"><i class="fa-solid fa-satellite"></i></button><button id="traffic-toggle" class="nv-mtbtn" onclick="toggleTraffic()" title="Tráfico en vivo" data-label="Tráfico en vivo" aria-label="Mostrar tráfico en vivo" aria-pressed="false"><i class="fa-solid fa-traffic-light"></i></button><button id="heat-toggle" class="nv-mtbtn" onclick="toggleSecurityHeat()" title="Mapa de calor de seguridad" data-label="Calor de seguridad" aria-label="Mostrar mapa de calor de incidencias de seguridad" aria-pressed="false"><i class="fa-solid fa-fire"></i></button><button id="theme-toggle" class="nv-mtbtn" onclick="toggleTheme()" title="Cambiar tema" data-label="Cambiar tema" aria-label="Cambiar modo claro u oscuro" aria-pressed="false"><i class="fa-solid fa-moon"></i></button>'; L.DomEvent.disableClickPropagation(div); L.DomEvent.disableScrollPropagation(div); return div; } });
(baseMapMode === 'satellite' ? satelliteLayer : lightLayer).addTo(map);
map.addLayer(alertAreaLayer); map.addLayer(markers); map.addLayer(staticLayer);
let routeLineLayer = L.layerGroup(); map.addLayer(routeLineLayer);
new L.Control.MapTools().addTo(map);

function buildCasetasLayer() {
  if(casetasLayer.getLayers().length) return;
  const data=Array.isArray(window.ZERO_VIAL_CASETAS)?window.ZERO_VIAL_CASETAS:[];
  const icon=L.divIcon({className:'',html:'<span class="toll-marker"><i class="fa-solid fa-road-barrier"></i></span>',iconSize:[24,24],iconAnchor:[12,12],popupAnchor:[0,-12]});
  data.forEach(toll => {
    const lat=Number(toll.lat), lon=Number(toll.lon);
    if(!Number.isFinite(lat)||!Number.isFinite(lon)) return;
    L.marker([lat,lon],{icon,title:toll.name||'Caseta de cobro'})
      .bindPopup('<div class="toll-popup"><b><i class="fa-solid fa-road-barrier"></i> '+escapeHtml(toll.name||'Caseta de cobro')+'</b><small>Referencia geográfica · OSM/Overpass</small></div>')
      .addTo(casetasLayer);
  });
  const count=document.getElementById('nc-casetas'); if(count) count.textContent=String(data.length);
}
function toggleCasetas(force) {
  const next=typeof force==='boolean'?force:!casetasEnabled;
  if(next) {
    buildCasetasLayer();
    if(!casetasLayer.getLayers().length) { trafficMessage('El catálogo de casetas todavía no está disponible.',true); return; }
    map.addLayer(casetasLayer);
  } else if(map.hasLayer(casetasLayer)) map.removeLayer(casetasLayer);
  casetasEnabled=next;
  const input=document.getElementById('nf-casetas'); if(input) input.checked=next;
  localStorage.setItem('nv_casetas',next?'1':'0');
}
setTimeout(()=>{ if(localStorage.getItem('nv_casetas')==='1') toggleCasetas(true); },100);

// MAPA DE CALOR DE SEGURIDAD
// Agrupa las incidencias de seguridad por municipio (o celda geográfica si no
// hay municipio) y dibuja un área cuyo tamaño/color/opacidad refleja cantidad y
// tipo. No inventa un pin exacto: representa concentración.
const SECURITY_EVENT_COLORS = {
  security_incident:'#DC2626', protest:'#E11D48', blockage:'#E11D48', closure:'#E11D48',
  crash:'#EA580C', road_hazard:'#D97706', emergency:'#DC2626'
};
function securityEventLabel(type) {
  return ({security_incident:'Seguridad',protest:'Protesta',blockage:'Bloqueo',closure:'Cierre',crash:'Accidente',road_hazard:'Riesgo en vía',emergency:'Emergencia'})[type] || 'Incidencia';
}
function securityHeatColor(group) {
  const dominant=Object.entries(group.types).sort((a,b)=>b[1]-a[1])[0];
  return SECURITY_EVENT_COLORS[dominant?dominant[0]:'security_incident'] || '#DC2626';
}
function securityHeatGroups(list) {
  const groups=new Map();
  (list||[]).filter(a=>a && hasAlertPoint(a) && a.category==='security' && a.location_precision!=='state').forEach(a=>{
    const lat=Number(a.lat), lon=Number(a.lon);
    if(!Number.isFinite(lat)||!Number.isFinite(lon)) return;
    const mun=String(a.municipality||'').trim();
    const st=String(a.state||'').trim();
    const key=(mun||st)?normAcc(mun+'|'+st):lat.toFixed(1)+','+lon.toFixed(1);
    let g=groups.get(key);
    if(!g){ g={lat:0,lon:0,count:0,types:{},municipality:mun,state:st}; groups.set(key,g); }
    g.lat+=lat; g.lon+=lon; g.count++;
    const type=String(a.event_type||'security_incident');
    g.types[type]=(g.types[type]||0)+1;
  });
  return [...groups.values()].map(g=>({ ...g, lat:g.lat/g.count, lon:g.lon/g.count }));
}
function buildSecurityHeat() {
  securityHeatLayer.clearLayers();
  const groups=securityHeatGroups(alerts);
  groups.forEach(g=>{
    const radius=Math.min(45000, 7000 + (g.count-1)*3000);
    const color=securityHeatColor(g);
    const fillOpacity=Math.min(.5, .14 + g.count*.05);
    const breakdown=Object.entries(g.types).sort((a,b)=>b[1]-a[1]).slice(0,4)
      .map(([t,n])=>`${securityEventLabel(t)}: ${n}`).join(' · ');
    L.circle([g.lat,g.lon],{ radius, color, weight:0, fillColor:color, fillOpacity, interactive:true })
      .bindTooltip(`<b>${g.count} incidencia${g.count===1?'':'s'} de seguridad</b><br>${escapeHtml([g.municipality,g.state].filter(Boolean).join(', ')||'Zona sin municipio')}${breakdown?'<br>'+breakdown:''}`,{ direction:'top' })
      .addTo(securityHeatLayer);
  });
  const legend=document.getElementById('heat-legend');
  if(legend) {
    const total=groups.reduce((n,g)=>n+g.count,0);
    const slot=legend.querySelector('[data-heat-count]');
    if(slot) slot.textContent=String(total);
  }
}
function refreshSecurityHeat() {
  if(!securityHeatEnabled) return;
  buildSecurityHeat();
  if(securityHeatLayer.getLayers().length) {
    if(!map.hasLayer(securityHeatLayer)) map.addLayer(securityHeatLayer);
    document.getElementById('heat-legend')?.classList.add('open');
  } else if(map.hasLayer(securityHeatLayer)) {
    map.removeLayer(securityHeatLayer);
  }
}
function toggleSecurityHeat(force) {
  const next=typeof force==='boolean'?force:!securityHeatEnabled;
  securityHeatEnabled=next;
  const btn=document.getElementById('heat-toggle');
  const legend=document.getElementById('heat-legend');
  if(next) {
    buildSecurityHeat();
    if(securityHeatLayer.getLayers().length) map.addLayer(securityHeatLayer);
  } else if(map.hasLayer(securityHeatLayer)) map.removeLayer(securityHeatLayer);
  if(btn){ btn.classList.toggle('active',next); btn.setAttribute('aria-pressed',String(next)); }
  if(legend) legend.classList.toggle('open',next&&securityHeatLayer.getLayers().length>0);
  localStorage.setItem('nv_security_heat',next?'1':'0');
}
setTimeout(()=>{ if(localStorage.getItem('nv_security_heat')==='1') toggleSecurityHeat(true); },120);

function setBaseMap(mode) {
  baseMapMode = mode === 'satellite' ? 'satellite' : 'streets';
  [lightLayer,darkLayer,satelliteLayer].forEach(layer => { if(map.hasLayer(layer)) map.removeLayer(layer); });
  if(baseMapMode === 'satellite') satelliteLayer.addTo(map);
  else (document.body.classList.contains('dark-mode') ? darkLayer : lightLayer).addTo(map);
  localStorage.setItem('nv_base_map',baseMapMode);
  const btn=document.getElementById('satellite-toggle');
  const satellite=baseMapMode === 'satellite';
  if(btn) {
    btn.classList.toggle('active',satellite);
    btn.setAttribute('aria-pressed',String(satellite));
    btn.setAttribute('aria-label',satellite?'Cambiar a vista de calles':'Cambiar a vista satélite');
    btn.dataset.label=satellite?'Vista de calles':'Vista satélite';
    btn.title=btn.dataset.label;
    btn.innerHTML=`<i class="fa-solid fa-${satellite?'map':'satellite'}"></i>`;
  }
}
function toggleSatellite() { setBaseMap(baseMapMode === 'satellite' ? 'streets' : 'satellite'); }
setTimeout(() => setBaseMap(baseMapMode),0);

function trafficMessage(message, error=false) {
  const old = document.getElementById('traffic-message'); if(old) old.remove();
  const box = document.createElement('div'); box.id = 'traffic-message'; box.className = 'toast-important';
  box.style.borderLeftColor = error ? '#EF4444' : '#2563EB';
  box.innerHTML = `<b><i class="fa-solid fa-traffic-light"></i> Tráfico</b><div>${escapeHtml(message)}</div>`;
  document.body.appendChild(box); setTimeout(() => box.remove(), 5000);
}
function showComingSoon(feature) {
  const old=document.getElementById('coming-soon-message'); if(old) old.remove();
  const box=document.createElement('div'); box.id='coming-soon-message'; box.className='toast-important'; box.style.borderLeftColor='#F59E0B';
  box.innerHTML=`<b style="color:#D97706"><i class="fa-solid fa-hourglass-half"></i> Próximamente</b><div><b>${escapeHtml(feature)}</b> está en revisión para ofrecer una experiencia confiable.</div>`;
  document.body.appendChild(box); setTimeout(()=>box.remove(),4500);
}
async function toggleTraffic() {
  const btn = document.getElementById('traffic-toggle');
  const legend = document.getElementById('traffic-legend');
  if(trafficEnabled) {
    if(trafficLayer && map.hasLayer(trafficLayer)) map.removeLayer(trafficLayer);
    trafficEnabled = false; btn?.classList.remove('active'); btn?.setAttribute('aria-pressed','false'); legend?.classList.remove('open');
    return;
  }
  if(btn) { btn.disabled = true; btn.classList.add('active'); }
  try {
    const check = await fetch('/api/traffic?check=1', { cache:'no-store' });
    const status = await check.json().catch(() => ({}));
    if(!check.ok || !status.available) throw new Error(status.reason || 'config');
    if(!trafficLayer) trafficLayer = L.tileLayer('/api/traffic?z={z}&x={x}&y={y}', { opacity:.82, maxZoom:20, zIndex:450, attribution:'Tráfico © TomTom' });
    trafficLayer.addTo(map); trafficEnabled = true; btn?.setAttribute('aria-pressed','true'); legend?.classList.add('open');
    trafficMessage('Capa de circulación en vivo activada.');
  } catch(e) {
    btn?.classList.remove('active');
    const msg = e.message === 'key_forbidden' ? 'TomTom rechazó la clave. Revisa que Traffic API esté habilitada y sin restricciones incompatibles.' : e.message === 'missing_key' ? 'Falta configurar TOMTOM_API_KEY en Vercel.' : 'La fuente de tráfico no está disponible en este momento.';
    trafficMessage(msg, true);
  } finally { if(btn) btn.disabled = false; }
}

// DIRECTORIO COMPLETO
const directoryData = [
    {category:"🚨 Emergencias", contacts:[{name:"Emergencias",phone:"911"},{name:"Guardia Nacional",phone:"088"},{name:"Ángeles Verdes",phone:"078"},{name:"Denuncia Anónima",phone:"089"}]},
    {category:"🛡️ Aseguradoras", contacts:[{name:"Qualitas Siniestros",phone:"8008002880"},{name:"GNP Seguros",phone:"5552279000"},{name:"AXA Seguros",phone:"8009001292"}]},
    {category:"🏢 Corporativo", contacts:[{name:"Gerencia Seguridad",phone:"5512345678"},{name:"Recursos Humanos",phone:"5587654321"}]}
];

function log(msg, type='info') {
  const d = document.createElement('div');
  d.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
  if(type==='err') d.className = 'log-err'; if(type==='success') d.className = 'log-success'; if(type==='warn') d.className = 'log-warn';
  const logBox = document.getElementById('sysLog');
  if(logBox) { logBox.prepend(d); if(logBox.childElementCount>50) logBox.lastChild.remove(); }
}

window.onload = function() {
  // La entrada siempre es en modo usuario: se descarta cualquier modo operador persistido.
  try { localStorage.removeItem('nv_mode'); } catch(e) {}
  // Restaurar alertas de la sesión (máx 24h)
  try {
    const savedAlerts = localStorage.getItem('nv_alerts');
    if(savedAlerts) {
      alerts = (JSON.parse(savedAlerts) || []).filter(a => a && (typeof a.lat === 'number' || a.lat === null) && a.time && String(a.title || '').trim().length >= 8 && String(a.detail || '').trim().length >= 15 && (Date.now() - new Date(a.time).getTime()) < 24*3600*1000).map(a => ({ ...a, source_type: a.source_type || 'system', source_name: inferSourceName({ title: `${a.title || ''} ${a.detail || ''}`, source_name: a.source_name || 'Zero Vial' }), verification_status: a.verification_status || 'verified', importante: !!a.importante })).filter(a => !unsafeLegacyHybridLocation(a));
      alerts.forEach(a => addMarkerToMap(a));
      if(alerts.length) { updateLists(); persistAlerts(); }
    }
  } catch(e) {}

  if(localStorage.getItem('steele_critical')) { document.getElementById('criticalPointsInput').value = localStorage.getItem('steele_critical'); loadCriticalPoints(); }
  let savedModel = localStorage.getItem('steele_model');
  if(savedModel === 'openai/gpt-oss-20b') { savedModel = 'qwen/qwen3.8-27b'; localStorage.setItem('steele_model', savedModel); }
  if(savedModel && savedModel !== 'undefined') { const s=document.getElementById('modelSelect'); const o=document.createElement('option'); o.value=savedModel; o.text=savedModel; s.add(o); s.value=savedModel; }
  const savedRModel = localStorage.getItem('steele_rmodel');
  if(savedRModel && savedRModel !== 'undefined') { const s=document.getElementById('reportModelSelect'); const o=document.createElement('option'); o.value=savedRModel; o.text=savedRModel; s.add(o); s.value=savedRModel; }
  const savedToken = localStorage.getItem('nv_token');
  if(savedToken) document.getElementById('tokenInput').value = savedToken;
  const soundOn = localStorage.getItem('nv_sound');
  if(soundOn === 'off') document.getElementById('soundToggle').checked = false;
  const savedTheme = localStorage.getItem('steele_theme');
  const themeChosenByUser = localStorage.getItem('nv_theme_user_set') === '1';
  applyTheme(themeChosenByUser && savedTheme === 'dark');
  const rss1 = localStorage.getItem('steele_rss1'); if(rss1) document.getElementById('rssInputPrimary').value = rss1;
  const rss2 = localStorage.getItem('steele_rss2'); if(rss2) document.getElementById('rssInputSecondary').value = rss2;
  if(!document.getElementById('rssInputPrimary').value) document.getElementById('rssInputPrimary').value = LINKS.feeds.pri.url;
  if(!document.getElementById('rssInputSecondary').value) document.getElementById('rssInputSecondary').value = LINKS.feeds.sec.url;

  // Renderizar Directorio y Estados al inicio
  renderDirectory();
  renderStateFilters();
  buildStateFilter();
  buildRisFilters();
  buildEntryStates();
  rebuildU();
  graphRis('u');
  uxResponsive();
  hncTick();
  setInterval(hncTick, 1000);
  log("Sistema Zero Vial listo.");
  setTimeout(autoBoot, 400);
};

function saveConfig() {
  localStorage.setItem('steele_model', document.getElementById('modelSelect').value);
  localStorage.setItem('steele_rmodel', document.getElementById('reportModelSelect').value);
  localStorage.setItem('steele_rss1', document.getElementById('rssInputPrimary').value.trim());
  localStorage.setItem('steele_rss2', document.getElementById('rssInputSecondary').value.trim());
}
function saveToken() {
  localStorage.setItem('nv_token', document.getElementById('tokenInput').value.trim());
}
function unsafeLegacyHybridLocation(a) {
  if(!a || a.central_id || a.source_type !== 'media' || a.category !== 'road') return false;
  if(!['estado','municipio'].includes(String(a.precision || '').toLowerCase())) return false;
  const hasRoadEvidence =
    a.km != null ||
    String(a.reference || '').trim().length > 0 ||
    String(a.corridor || '').trim().length > 0 ||
    /\b(km|carretera|autopista|federal|mex[-\s]?\d+)\b/i.test(String(a.location || ''));
  return !!hasRoadEvidence;
}
function persistAlerts() { try { localStorage.setItem('nv_alerts', JSON.stringify(alerts)); } catch(e) {} }

function toggleTheme() { const isDark = document.body.classList.contains('dark-mode'); localStorage.setItem('nv_theme_user_set', '1'); applyTheme(!isDark); }
function applyTheme(toDark) {
    if(toDark) { document.body.classList.add('dark-mode'); localStorage.setItem('steele_theme', 'dark'); }
    else { document.body.classList.remove('dark-mode'); localStorage.setItem('steele_theme', 'light'); }
    setBaseMap(baseMapMode);
    const themeBtn=document.getElementById('theme-toggle');
    if(themeBtn) { themeBtn.classList.toggle('active',toDark); themeBtn.setAttribute('aria-pressed',String(toDark)); themeBtn.dataset.label=toDark?'Usar modo claro':'Usar modo oscuro'; themeBtn.title=themeBtn.dataset.label; themeBtn.innerHTML=`<i class="fa-solid fa-${toDark?'sun':'moon'}"></i>`; }
    if(document.getElementById('u-ris-state')) { graphRis('u', true); graphRis('op', true); }
}

let lastPanel = 'config';
function togglePanel() {
  const launcher = document.getElementById('panel-launcher');
  const active = document.querySelector('.panel-container.active');
  if(active) {
    lastPanel = active.id.replace('panel-', '');
    active.classList.remove('active');
    launcher.style.display = 'flex';
  } else {
    launcher.style.display = 'none';
    document.getElementById(`panel-${lastPanel}`).classList.add('active');
  }
}

function switchPanel(id) {
  document.getElementById('panel-launcher').style.display = 'none';
  document.querySelectorAll('.panel-container').forEach(p => p.classList.remove('active'));
  document.getElementById(`panel-${id}`).classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
  event.currentTarget.classList.add('active');
  map.removeLayer(risLayer); map.removeLayer(risMarkerLayer); map.removeLayer(alertAreaLayer); map.removeLayer(markers); map.removeLayer(staticLayer);
  if (id === 'ris') { graphRis('op', true).catch(()=>{}); map.addLayer(risLayer); map.addLayer(risMarkerLayer); }
  else if (id === 'road') { map.addLayer(alertAreaLayer); map.addLayer(markers); filterMapMarkers('road'); }
  else if (id === 'security') { map.addLayer(alertAreaLayer); map.addLayer(markers); map.addLayer(staticLayer); filterMapMarkers('security'); }
  else if (id === 'config') { map.addLayer(staticLayer); }
  else { map.addLayer(alertAreaLayer); map.addLayer(markers); map.addLayer(staticLayer); filterMapMarkers('all'); }
  if (id === 'corrections') loadLocationCorrections();
}

/* =========================================
   SISTEMA HÍBRIDO + RESPALDO (V20)
   ========================================= */
async function startHybridSystem() {
    if(feedInterval) return;
    const urlPri = document.getElementById('rssInputPrimary').value.trim();
    const urlSec = document.getElementById('rssInputSecondary').value.trim();

    saveConfig();
    log(`📡 Iniciando escaneo...`, 'info');
    document.getElementById('btnConnect').disabled = true;
    document.getElementById('btnConnect').innerText = "Monitoreando\u2026";
    setLiveStatus(true);

    await fetchCycles(urlPri, urlSec);
    if(feedInterval) clearInterval(feedInterval);
    feedInterval = setInterval(() => fetchCycles(urlPri, urlSec), 180000);
    if(!ageInterval) ageInterval = setInterval(refreshAlertAges, 300000);
    togglePanel();
}

// PARSEA UN FEED (JSON o XML). Primero vía /api/feed (servidor, sin CORS);
// si falla, respaldo directo + proxies.
// === PUERTA DE FILTRADO CLIENTE (México + vial) ===
// Mismo criterio que api/feed.js; evita que el ruido extranjero
// consuma tokens de Groq y ensucie la RIS.
const MX_STATES_CLI = ['aguascalientes','baja california','baja california sur','campeche','chiapas','chihuahua','coahuila','colima','durango','guanajuato','guerrero','hidalgo','jalisco','michoaca','morelos','nayarit','nuevo leon','oaxaca','puebla','queretaro','quintana roo','san luis potosi','sinaloa','sonora','tabasco','tamaulipas','tlaxcala','veracruz','yucatan','zacatecas','cdmx','ciudad de mexico','estado de mexico','edomex'];
const MX_CITIES_CLI = ['guadalajara','monterrey','tijuana','ciudad juarez','leon','merida','toluca','mexicali','acapulco','cuernavaca','mazatlan','culiacan','laredo','tampico','xalapa','pachuca','morelia','saltillo','torreon','hermosillo','oaxaca','villahermosa','cancun','chihuahua','puebla','veracruz','texcoco','tultitlan','ecatepec','tlalnepantla','naucalpan','zihuatanejo','taxco','iguala','chilpancingo'];
const VIAL_WORDS_CLI = ['carretera','autopista','vial','tramo','choque','accidente','volcadura','incendio','derrumbe','deslave','bloqueo','cierre','caseta','puente','pavimento','lluvia','niebla','neblina','inundaci','carril','circul','camion','trailer','derrape','mirador','kilometro','obra','reduccion'];
const FOREIGN_CLI = ['cuba','venezuela','ecuador','espana','chile','argentina','colombia','peru','bolivia','honduras','guatemala','belice','estados unidos','ee.uu','china','rusia','ucrania','irak','iran','israel','palestina','marro','ceuta','arabia','hutie','yemen','africa','tiktok','futbol','barquisimeto','sismo detector'];
function feedIsRelevant(text) {
  const t = (text || '').toLowerCase().replace(/[áàäâ]/g,'a').replace(/[éèëê]/g,'e').replace(/[íìïî]/g,'i').replace(/[óòöô]/g,'o').replace(/[úùüû]/g,'u').replace(/ñ/g,'n').replace(/ç/g,'c');
  let mex = 0, vial = 0, fori = 0;
  MX_STATES_CLI.forEach(s => { if (t.includes(s)) mex += 3; });
  MX_CITIES_CLI.forEach(c => { if (t.includes(c)) mex += 2; });
  if (t.includes('alcaldia')) mex += 1;
  VIAL_WORDS_CLI.forEach(w => { if (t.includes(w)) vial += 1; });
  if (/\bkm\s*\d/i.test(t)) vial += 2;
  FOREIGN_CLI.forEach(f => { if (t.includes(f)) fori += 1; });
  if (fori >= 2) return false;
  if (fori >= 1 && vial === 0) return false;
  if (vial >= 1 && mex >= 1) return true;
  if (vial >= 2 && fori === 0) return true;
  return false;
}
function inferSourceName(item, feedUrl='') {
  const supplied = String(item?.source_name || item?.source || item?.author || '').trim();
  const friendlySource = value => {
    const raw = String(value || '').trim();
    if(!raw || raw === '[object Object]' || /^fuente rss$/i.test(raw) || /^(?:www\.)?rss\.app$/i.test(raw)) return '';
    const handle = raw.replace(/^@/, '');
    const key = handle.toLowerCase().replace(/[_\s-]+/g, '');
    const known = { capufe:'CAPUFE', gncarreteras:'Guardia Nacional Carreteras', ovialcdmx:'OVIAL CDMX', ssccdmx:'SSC CDMX', conaguaclima:'CONAGUA Clima' };
    if(known[key]) return known[key];
    if(/^[\w.-]+\.[a-z]{2,}$/i.test(handle)) {
      const brand = handle.replace(/^www\./i, '').split('.')[0];
      return brand.charAt(0).toUpperCase() + brand.slice(1);
    }
    return handle.replace(/_/g, ' ').slice(0, 80);
  };
  const cleaned = friendlySource(supplied);
  if(cleaned) return cleaned;
  const hay = ((item?.title || '') + ' ' + feedUrl).toLowerCase();
  if(hay.includes('capufe')) return 'CAPUFE';
  if(hay.includes('guardia nacional')) return 'Guardia Nacional';
  try { return friendlySource(new URL(feedUrl).hostname) || 'Fuente no identificada'; } catch(e) { return 'Fuente no identificada'; }
}
async function parseFeedItems(url) {
    let raw = null;
    try {
        const apiRes = await fetch('/api/feed?url=' + encodeURIComponent(url));
        if(apiRes.ok) { const d = await apiRes.json(); if(d.items) return d.items; }
    } catch(e) {}
    try {
        const res = await fetch(url);
        if(!res.ok) throw new Error('HTTP ' + res.status);
        raw = await res.text();
    } catch(e) {
        raw = null;
        const proxies = [
          u => LINKS.rssProxyJson.replace('{u}', encodeURIComponent(u)),
          u => LINKS.rssProxyRaw.replace('{u}', encodeURIComponent(u))
        ];
        for(const make of proxies) {
          try {
            const pRes = await fetch(make(url));
            if(!pRes.ok) continue;
            const pData = await pRes.json();
            if(pData.contents) { raw = pData.contents; break; }
            if(Array.isArray(pData) || (pData && pData.items)) { raw = JSON.stringify(pData); break; }
          } catch(e2) {}
        }
        if(!raw) throw new Error('CORS/fetch: ' + url);
    }
    const items = [];
    const trimmed = raw.trim();
    if(trimmed.startsWith('[') || trimmed.startsWith('{')) {
        let data;
        try { data = JSON.parse(trimmed); } catch(err) { return []; }
        let list = [];
        if(Array.isArray(data)) list = data;
        else if(Array.isArray(data.items)) list = data.items;
        else if(data.data && Array.isArray(data.data) && data.data.length && Array.isArray(data.data[0].items)) list = data.data.flatMap(f => f.items || []);
        else if(Array.isArray(data.channel)) list = data.channel;
        list.forEach(it => {
            const title = it.title || it.description_text || '';
            const content = it.description_text || it.description_html || it.description || it.content || '';
            const rawDate = it.published_at || it.pubDate || it.pub_date || it.isoDate || it.date || it.published || it.updated || it.created_at || '';
            const parsedDate = rawDate && new Date(rawDate);
            const published_at = parsedDate && Number.isFinite(parsedDate.getTime()) ? parsedDate.toISOString() : '';
            const source_url = String(it.url || it.link || it.guid || it.source_url || '').trim();
            if(title && String(content).trim().length >= 15) items.push({ title, content_text: content, source_name: inferSourceName(it, url), source_url, published_at });
        });
    } else {
        const doc = new DOMParser().parseFromString(trimmed, 'text/xml');
        if(doc.querySelector('parsererror')) return [];
        doc.querySelectorAll('item').forEach(node => {
            const title = (node.querySelector('title')?.textContent || '').trim();
            const desc = node.querySelector('description')?.textContent || '';
            const sourceNode = Array.from(node.children).find(el => ['creator','source','author'].includes(el.localName));
            const source = sourceNode?.textContent || '';
            const dateNode = Array.from(node.children).find(el => ['pubDate','date','published','updated'].includes(el.localName));
            const parsedDate = dateNode?.textContent && new Date(dateNode.textContent);
            const published_at = parsedDate && Number.isFinite(parsedDate.getTime()) ? parsedDate.toISOString() : '';
            const linkNode = node.querySelector('link');
            const guidNode = node.querySelector('guid');
            const source_url = (linkNode?.textContent || guidNode?.textContent || '').trim();
            if(title && desc.trim().length >= 15) items.push({ title, content_text: desc, source_name: inferSourceName({ title, source_name: source }, url), source_url, published_at });
        });
    }
    return items;
}

const SEEN_TTL = 6 * 3600 * 1000; // no reprocesar el mismo título dentro de 6h
const ALERT_EXPIRE_MS = 6 * 3600 * 1000;
const FEED_MAX_AGE_MS = 24 * 3600 * 1000; // nunca convertir noticias de otros días en alertas nuevas
// Movilizaciones programadas (agenda SSC): México no usa horario de verano, CDMX = UTC-6 fijo.
function scheduledDayEnd(iso) {
  const ms = Date.parse(iso); if(!Number.isFinite(ms)) return null;
  const d = new Date(ms - 6*3600*1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) + 6*3600*1000;
}
function isScheduledActive(a) { return !!(a && a.scheduled && Number.isFinite(a.scheduled_end) && Date.now() <= a.scheduled_end); }
function scheduledHasRoadImpact(a) { return /afectaci[oó]n de vialidades/i.test(String(a && a.detail || '')) && !/sin afectaci[oó]n/i.test(String(a && a.detail || '')); }
function isAlertExpired(a) {
  try {
    if(a && a.scheduled) return !isScheduledActive(a);
    return Date.now() - new Date(a.time).getTime() > ALERT_EXPIRE_MS;
  } catch(e) { return false; }
}
function isSeen(key) {
  try {
    const list = JSON.parse(localStorage.getItem('nv_seen') || '[]');
    const now = Date.now();
    const keep = list.filter(x => now - x.t < 24 * 3600 * 1000);
    const hit = keep.some(x => x.k === key && now - x.t < SEEN_TTL);
    keep.push({ k: key, t: now });
    localStorage.setItem('nv_seen', JSON.stringify(keep.slice(-400)));
    return hit;
  } catch(e) { return false; }
}
function unsee(key) {
  try {
    const list = JSON.parse(localStorage.getItem('nv_seen') || '[]');
    const now = Date.now();
    localStorage.setItem('nv_seen', JSON.stringify(list.filter(x => !(x.k === key && now - x.t < SEEN_TTL)).slice(-400)));
  } catch(e) {}
}

async function fetchCycles(pri, sec) {
    let combinedItems = [];
    const bust = (u) => u + (u.includes('?') ? '&' : '?') + 't=' + Date.now();
    if(pri) {
        try { combinedItems.push(...await parseFeedItems(bust(pri))); }
        catch(e) { log(`⚠️ RSS1: ${e.message}`, 'warn'); }
    }
    if(sec) {
        try { combinedItems.push(...await parseFeedItems(bust(sec))); }
        catch(e) { log(`⚠️ RSS2: ${e.message}`, 'warn'); }
    }

    const uniqueItems = new Set();
    diagAdd('received', combinedItems.length);
    let added = 0;
    let skippedNoise = 0;
    let skippedOld = 0;
    for(const item of combinedItems) {
        if(added >= 10) break; // máx. 10 análisis de Groq por ciclo
        const body = String(item.content_text || item.description || '').replace(/<[^>]*>?/gm, '').replace(/\s+/g, ' ').trim();
        const title = String(item.title || '').replace(/\s+/g, ' ').trim();
        if(title.length < 8 || body.length < 15) { skippedNoise++; continue; }
        const publishedAt = item.published_at ? new Date(item.published_at) : null;
        if(publishedAt && Number.isFinite(publishedAt.getTime())) {
            const age = Date.now() - publishedAt.getTime();
            if(age > FEED_MAX_AGE_MS || age < -30 * 60 * 1000) { skippedOld++; continue; }
        }
        const text = `${title}. ${body}`.slice(0, 450);
        if(!feedIsRelevant(text)) { skippedNoise++; continue; }
        if(!uniqueItems.has(item.title) && !isSeen(item.title)) {
            uniqueItems.add(item.title);
            processingQueue.push({ key: item.title, text, sourceName: inferSourceName(item), sourceUrl: item.source_url || '', publishedAt: publishedAt && Number.isFinite(publishedAt.getTime()) ? publishedAt.toISOString() : '' });
            added++;
        }
    }
    if(skippedNoise) log(`🗑️ Filtro: ${skippedNoise} noticias irrelevantes (Otros países / no vial).`, 'info');
    if(skippedOld) log(`🕓 Filtro temporal: ${skippedOld} publicaciones antiguas descartadas antes del análisis IA.`, 'info');
    diagAdd('noise',skippedNoise); diagAdd('old',skippedOld); diagAdd('queued',added);
    if(added) log(`📦 Cola: ${added} noticias nuevas para analizar.`, 'info');
    
    if(processingQueue.length > 0) {
        if(!isProcessing) processQueue();
    } else {
        const seenCount = combinedItems.length;
        log(`ℹ️ Sin noticias nuevas (${seenCount} publicaciones ya revisadas en el feed).`, 'warn');
    }
}

async function processQueue() {
    if(processingQueue.length === 0) { isProcessing = false; return; }
    isProcessing = true; const job = processingQueue.shift();
    try { await processAlert(job.key, job.text, job.sourceName, job.publishedAt, job.sourceUrl); } catch(e) { log(`❌ Cola: ${String((e && e.message) || e)}`, 'warn'); unsee(job.key); }
    setTimeout(processQueue, 4500); 
}

function stopSystem() {
  if(feedInterval) clearInterval(feedInterval);
  if(ageInterval) clearInterval(ageInterval);
  feedInterval = null; ageInterval = null; processingQueue = []; isProcessing = false; document.getElementById('btnConnect').disabled = false; setLiveStatus(false); log("🛑 Detenido.", 'info');
}

// === IA & GEOCODING ===
// Freno: si /api/groq responde con un error de configuración (401/403/500/503), el navegador deja de
// insistir 30 min. Sin esto, cada noticia se reintentaba en cada ciclo y la consola se llenaba de 500.
const GROQ_BLOCK_MS = 30 * 60 * 1000;
function groqBlocked() {
  try { return Number(sessionStorage.getItem('zv_groq_block_until') || 0) > Date.now(); } catch(e) { return false; }
}
function blockGroq(status) {
  try { sessionStorage.setItem('zv_groq_block_until', String(Date.now() + GROQ_BLOCK_MS)); } catch(e) {}
  log(`⚠️ IA del navegador en pausa 30 min (respuesta ${status} de /api/groq).`, 'warn');
}
async function consultGroq(prompt, model, maxTokens=700) {
  if(groqBlocked()) return null;
  const sel = document.getElementById('modelSelect');
  const GOOD = ['qwen/qwen3.8-27b', 'allam-2-7b'];
  const m = model || (sel && GOOD.includes(sel.value) ? sel.value : 'qwen/qwen3.8-27b');
  const token = localStorage.getItem('nv_token') || '';
  const headers = { 'Content-Type': 'application/json' };
  if(token) headers['x-app-token'] = token;
  let retries = 0, attempts = 0;
  while(attempts <= 3) {
    attempts++;
    try {
      const response = await fetch('/api/groq', { method: 'POST', headers, body: JSON.stringify({
        model: m,
        messages: [
          { role: 'system', content: 'Eres un analista de seguridad vial y logística en México. Respondes en español.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.2,
        max_tokens: Math.max(80, Math.min(1200, maxTokens))
      }) });
      if([401,403,500,503].includes(response.status)) { blockGroq(response.status); return null; }
      const data = await response.json();
      if(data.error) { if(data.error.status === 429 && retries < 3) { await new Promise(r => setTimeout(r, 10000)); retries++; continue; } return null; }
      const msg = data.choices?.[0]?.message;
      return (msg && (msg.content || msg.reasoning)) || null;
    } catch(e) { return null; }
  }
  return null;
}

function extractJSON(str) { const first = str.indexOf('{'); const last = str.lastIndexOf('}'); if (first !== -1 && last !== -1) return str.substring(first, last + 1); return null; }

const MEXICO_BBOX = { minLat: 14.3, maxLat: 32.9, minLon: -118.6, maxLon: -86.5 };
function isInMexico(lat, lon) { return lat >= MEXICO_BBOX.minLat && lat <= MEXICO_BBOX.maxLat && lon >= MEXICO_BBOX.minLon && lon <= MEXICO_BBOX.maxLon; }

function cleanGeoQuery(q) {
    const c = q.replace(/\b(accidente|choque|volcadura|incendio|asalto|robo|balacera|enfrentamiento|operativo|bloqueo|manifestacion|protesta|cierre|vialidad|carretera|autopista|km)\b/gi, ' ')
         .replace(/\bkm\s*\d+\b/gi, ' ')
         .replace(/\d+/g, ' ')
         .replace(/\s+/g, ' ').trim();
    return c ? c : q;
}

async function requestGeocoder(params = {}) {
    const query = new URLSearchParams(params);
    const response = await fetch(`/api/geocode?${query.toString()}`, { cache: 'no-store' });
    if(!response.ok) throw new Error(`geocoder_${response.status}`);
    return response.json();
}

async function geocodeRoutePoint(label) {
    const data = await requestGeocoder({ mode:'search', q:label });
    const lat = Number(data.lat), lon = Number(data.lon);
    if(!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('coordenadas_invalidas');
    return { lat, lon, label:data.formatted_address || label, provider:data.provider || 'geocoder' };
}

async function reverseGeocodePoint(lat, lon) {
    const data = await requestGeocoder({ mode:'reverse', lat:String(lat), lon:String(lon) });
    return data.formatted_address || 'Mi ubicación actual';
}

function looksLikeStreetQuery(value) {
    return /\b(av\.?|avenida|calle|blvd\.?|boulevard|bulevar|perif\.?|periferico|periférico|calzada|carr\.?|carretera|autop\.?|autopista|libramiento|viaducto|eje|circuito|entronque|puente|km\s*\d|kil[oó]metro|esquina|cruce)\b/i.test(String(value || ''));
}

async function geocodeBest(place, options = {}) {
    const cleaned = cleanGeoQuery(place);
    const candidates = options.strictRoad
      ? [place]
      : [place, cleaned].filter((v, i, a) => a.indexOf(v) === i);
    for(const c of candidates) {
        try {
            const headers = {}; const token = localStorage.getItem('nv_token');
            if(token) headers['x-app-token'] = token;
            const secureUrl = `/api/geocode?q=${encodeURIComponent(c)}&snap=${options.snapToRoad ? '1' : '0'}${options.expectedState ? '&state=' + encodeURIComponent(options.expectedState) : ''}${options.expectedRoad ? '&road=' + encodeURIComponent(options.expectedRoad) : ''}`;
            const secureRes = await fetch(secureUrl, { headers, cache: 'no-store' });
            if(secureRes.ok) {
                const data = await secureRes.json();
                const lat = Number(data.lat), lon = Number(data.lon);
                if(Number.isFinite(lat) && Number.isFinite(lon)) {
                    const result = {
                        lat, lon, provider: data.provider || 'google', confidence: Number(data.confidence) || 0.5,
                        roadSnapped: !!data.road_snapped, locationType: data.location_type || '',
                        formattedAddress: data.formatted_address || c,
                        stateVerified: !!data.state_verified,
                        routeVerified: !!data.route_verified,
                        resolvedRoad: data.resolved_road || '',
                        snapDistanceM: Number(data.snap_distance_m)||null
                    };
                    if(options.strictRoad) {
                        const stateOk = !options.expectedState || result.stateVerified;
                        const roadOk = !options.expectedRoad || result.routeVerified;
                        const type = String(result.locationType || '').toUpperCase();
                        const typeOk = !['APPROXIMATE','GEOMETRIC_CENTER'].includes(type);
                        const minConfidence = options.expectedRoad ? .68 : .62;
                        if(!result.roadSnapped && !(stateOk && roadOk && typeOk && result.confidence >= minConfidence)) continue;
                    }
                    return result;
                }
            }
        } catch(e) {}
        if(options.strictRoad) continue;
        try {
            const geoUrl = LINKS.nominatim.replace('{q}', encodeURIComponent(c + ', Mexico'));
            const res = await fetch(geoUrl); const geoData = await res.json();
            if(geoData && geoData.length > 0) {
              const resolvedState=geoData[0]?.address?.state||'';
              if(options.expectedState && (!resolvedState || !stateMatches(options.expectedState,resolvedState))) continue;
              return {
                lat:parseFloat(geoData[0].lat), lon:parseFloat(geoData[0].lon),
                provider:'openstreetmap', confidence:0.62, roadSnapped:false,
                resolvedState,
                stateVerified:!!options.expectedState && !!resolvedState && stateMatches(options.expectedState,resolvedState)
              };
            }
        } catch(e) {}
    }
    if(options.strictRoad) return null;
    if(looksLikeStreetQuery(place)) return null;
    try {
        const backupUrl = LINKS.photon.replace('{q}', encodeURIComponent(place + ', Mexico'));
        const res2 = await fetch(backupUrl); const data2 = await res2.json();
        if(data2.features?.length > 0) {
            const feature=data2.features[0];
            const c = feature.geometry.coordinates;
            const resolvedState = feature.properties?.state || feature.properties?.county || '';
            if(options.expectedState && (!resolvedState || !stateMatches(options.expectedState,resolvedState))) return null;
            return {
                lat:c[1], lon:c[0], provider:'photon', confidence:0.52, roadSnapped:false,
                locationType:'city_fallback', approximate:true,
                formattedAddress:feature.properties?.name || place,
                resolvedState
            };
        }
    } catch(e2) {}
    return null;
}

// === GEOCODER DE CORREDORES (RED_VIAL) ===
// Interpreta "km 36+200 de la autopista Querétaro–Irapuato" y lo
// convierte en un punto SOBRE la vía (interpolando el km oficial en
// la polyline), mucho más preciso que un nominatim ciudad-centro.
function normAcc(s) { return (s || '').toLowerCase().replace(/[áàäâ]/g,'a').replace(/[éèëê]/g,'e').replace(/[íìïî]/g,'i').replace(/[óòöô]/g,'o').replace(/[úùüû]/g,'u').replace(/ñ/g,'n').replace(/ç/g,'c').replace(/[^a-z0-9]+/g,' ').trim(); }
function stateKey(s) {
  const k=normAcc(s).replace(/\b(?:estado de|state of)\b/g,'').replace(/\s/g,'');
  return ({
    cdmx:'cdmx',ciudaddemexico:'cdmx',distritofederal:'cdmx',
    edomex:'edomex',mexico:'edomex',estadodemexico:'edomex',
    michoacan:'michoacan',michoacandeocampo:'michoacan',
    veracruz:'veracruz',veracruzdeignaciodelallave:'veracruz',
    coahuila:'coahuila',coahuiladezaragoza:'coahuila'
  }[k]||k);
}
function stateMatches(expected,resolved) {
  if(!expected || !resolved) return true;
  return stateKey(expected)===stateKey(resolved);
}
function distKm2(lat1, lon1, lat2, lon2) { const R=6371, dLat=(lat2-lat1)*Math.PI/180, dLon=(lon2-lon1)*Math.PI/180, a=Math.sin(dLat/2)**2+Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2; return 2*R*Math.asin(Math.sqrt(a)); }
function matchCorridor(text) {
  if(typeof RED_VIAL === 'undefined' || !window.RED_VIAL || !Array.isArray(window.RED_VIAL)) return null;
  const n = normAcc(text);
  const compact = n.replace(/\s+/g, '');
  let best = null, bestLen = 0;
  (window.RED_VIAL).forEach(c => {
    [c.name, ...(c.aliases || [])].forEach(value => {
      const spaced = normAcc(value).replace(/\s+/g, ' ');
      const joined = spaced.replace(/\s+/g, '');
      if(spaced.length < 4) return;
      const matches = n.includes(spaced) || (joined.length >= 5 && compact.includes(joined));
      if(matches && joined.length > bestLen) { bestLen = joined.length; best = c; }
    });
  });
  return best || null;
}
function extractKmRef(text) {
  const m = text.toLowerCase().match(/km\s*[:.]?\s*(\d{1,4})(?:\s*[+]\s*(\d{1,3}))?/);
  if(!m) return null;
  let km = parseFloat(m[1]);
  if(m[2]) km += parseFloat(m[2]) / 1000;
  return km;
}
function pointAtKm(corridor, km) {
  const pts = corridor.pts; if(!pts || pts.length < 2) return null;
  const start = corridor.kmStart || 0, end = corridor.kmEnd || 0;
  if(end > start && (km < start - 2 || km > end + 2)) return null;
  const frac = end > start ? (km - start) / (end - start) : 0.5;
  const clamp = Math.max(0, Math.min(1, frac));
  let total = 0;
  for(let i = 0; i < pts.length - 1; i++) total += distKm2(pts[i][0], pts[i][1], pts[i+1][0], pts[i+1][1]);
  const target = clamp * total;
  let acc = 0;
  for(let i = 0; i < pts.length - 1; i++) {
    const seg = distKm2(pts[i][0], pts[i][1], pts[i+1][0], pts[i+1][1]);
    if(acc + seg >= target || i === pts.length - 2) {
      const t = seg > 0 ? Math.min(1, Math.max(0, (target - acc) / seg)) : 0;
      return { lat: pts[i][0] + (pts[i+1][0] - pts[i][0]) * t, lon: pts[i][1] + (pts[i+1][1] - pts[i][1]) * t };
    }
    acc += seg;
  }
  return { lat: pts[0][0], lon: pts[0][1] };
}
function geocodeCorridor(text) {
  const c = matchCorridor(text);
  if(!c || !c.chainageVerified) return null;
  const km = extractKmRef(text);
  let p = null;
  if(km !== null) p = pointAtKm(c, km);
  if(km !== null && !p) return null;
  if(!p) { const mid = c.pts && c.pts.length ? c.pts[Math.floor(c.pts.length/2)] : null; if(mid) p = { lat: mid[0], lon: mid[1] }; }
  if(!p) return null;
  return { lat: p.lat, lon: p.lon, km: km, prec: km !== null ? 'kilometro' : 'tramo', corridor: c.name, confidence: km !== null ? 0.90 : 0.66, provider: 'red_vial' };
}
async function processAlert(key, text, sourceName='Fuente RSS', publishedAt='', sourceUrl='') {
  const prompt = `Clasifica este texto. Rechaza si no es un incidente en México o no tiene ubicación clara. Extrae literalmente carretera, kilómetro, sentido, cruce/caseta/entronque y municipio cuando existan; usa cadena vacía si no aparecen. Categoría: road=accidente/cierre/congestión; security=asalto/bloqueo/balacera/manifestación/operativo. importante=true solo con riesgo alto. trafico: fluido, moderado o detenido para road; null para security. No inventes datos. Devuelve solo JSON válido: {"valido":false,"ubicacion":"","referencia":"","carretera":"","kilometro":"","sentido":"","municipio":"","estado":"","categoria":"road","resumen":"","trafico":null,"detail":"","importante":false}. resumen corto; detail fiel, máximo 280 caracteres. TEXTO: ${text}`;
  diagAdd('ia');
  const rawResponse = await consultGroq(prompt, null, 320);
  if(!rawResponse) { log(`❌ La IA no respondió para: ${text.slice(0, 70)}... Reintentaré el próximo ciclo.`, 'warn'); unsee(key); return; }
  try {
    const cleanJson = extractJSON(rawResponse); if (!cleanJson) { log(`⚠️ La IA no devolvió JSON válido: ${text.slice(0, 70)}... Reintentaré el próximo ciclo.`, 'warn'); unsee(key); return; }
    const data = JSON.parse(cleanJson);
    if(!data.valido) return;
    if(!['road','security'].includes(data.categoria)) return;
    data.resumen = String(data.resumen || '').replace(/\s+/g, ' ').trim();
    data.detail = String(data.detail || '').replace(/\s+/g, ' ').trim();
    if(data.resumen.length < 8 || data.detail.length < 15) { log('🗑️ Alerta descartada: texto insuficiente.', 'info'); return; }
    log(`📍 Ubicando [${data.categoria}]: ${data.resumen}...`);
    const estado = data.estado || '';
    const candidates = [];
    let loc = null;
    const cc = geocodeCorridor(text);
    if(cc) { loc = { lat: cc.lat, lon: cc.lon, prec: cc.prec, corridor: cc.corridor, confidence: cc.confidence, provider: cc.provider, roadSnapped: false }; log(`🛣️ Corredor detectado: ${cc.corridor}${cc.km != null ? ' (km ' + cc.km.toFixed(3) + ')' : ''}`, 'info'); }
    const requiresSpecificRoadLocation = data.categoria === 'road' && !!(String(data.carretera||'').trim() || String(data.kilometro||'').trim() || String(data.referencia||'').trim());
    const exactParts = [data.referencia, data.carretera, data.kilometro ? 'km ' + data.kilometro : '', data.ubicacion, data.municipio, estado].filter(Boolean);
    if(exactParts.length >= 2) candidates.push({ q: [...new Set(exactParts)].join(', '), prec: data.referencia ? 'punto' : 'zona' });
    if(data.ubicacion) candidates.push({ q: data.ubicacion + (data.municipio ? ', ' + data.municipio : '') + (estado ? ', ' + estado : ''), prec: 'zona' });
    // Si la alerta habla de carretera/km/referencia, NO degradar a centro de municipio/estado.
    if(!requiresSpecificRoadLocation && data.municipio) candidates.push({ q: data.municipio + (estado ? ', ' + estado : ''), prec: 'municipio' });
    if(!requiresSpecificRoadLocation && estado) candidates.push({ q: estado + ', Mexico', prec: 'estado' });
    const seen = new Set();
    for(const c of candidates) {
      if(loc) break;
      if(seen.has(c.q)) continue; seen.add(c.q);
      const g = await geocodeBest(c.q, {
        snapToRoad: data.categoria === 'road' && ['punto','zona'].includes(c.prec),
        expectedState: estado,
        strictRoad: requiresSpecificRoadLocation && !cc,
        expectedRoad: requiresSpecificRoadLocation ? data.carretera : ''
      });
      if(g) {
        const adjustedConfidence = c.prec === 'estado' ? Math.min(g.confidence,0.38) : c.prec === 'municipio' ? Math.min(g.confidence,0.58) : g.confidence;
        loc = {
          lat:g.lat, lon:g.lon, prec:g.roadSnapped || g.routeVerified ? 'carretera' : c.prec,
          corridor:null, confidence:adjustedConfidence, provider:g.provider,
          roadSnapped:!!g.roadSnapped, routeVerified:!!g.routeVerified, stateVerified:!!g.stateVerified
        }; break;
      }
    }
    if(requiresSpecificRoadLocation && !cc && loc && !loc.roadSnapped && !loc.routeVerified) {
      log(`🚫 Ubicación vial ambigua descartada: ${data.resumen}`, 'warn');
      diagAdd('noLocation'); return;
    }
    if(!loc) {
      if(data.importante) log(`🚩 Importante sin coordenadas: ${data.resumen} (${estado || 'sin ubicación conocida'})`, 'warn');
      else log(`🚫 Sin ubicación: ${data.resumen}`, 'warn');
      diagAdd('noLocation'); return;
    }
    if(!isInMexico(loc.lat, loc.lon)) { log(`🚫 Fuera de México: ${data.resumen}`, 'warn'); return; }
    const titleKey=normAcc(data.resumen);
    const isDup = alerts.some(a => normAcc(a.title) === titleKey && Math.abs(Date.now()-new Date(a.time).getTime()) < 6*3600*1000);
    if(isDup) { diagAdd('duplicates'); return; }
    const sourceDate = publishedAt && new Date(publishedAt);
    const alertTime = sourceDate && Number.isFinite(sourceDate.getTime()) ? sourceDate : new Date();
    const locationLabel = [data.carretera, (cc?.km ?? data.kilometro) ? 'km ' + (cc?.km ?? data.kilometro) : '', data.referencia || data.ubicacion, data.municipio, estado].filter(Boolean).filter((v,i,a)=>a.indexOf(v)===i).join(', ');
    const alertObj = { id: Date.now(), lat: loc.lat, lon: loc.lon, category: data.categoria, title: data.resumen, location: locationLabel || data.ubicacion || data.referencia || data.municipio || estado, state: estado, precision: loc.prec, corridor: loc.corridor || null, km: cc?.km ?? data.kilometro ?? null, direction: data.sentido || '', reference: data.referencia || '', location_confidence: loc.confidence || 0.5, location_provider: loc.provider || 'local', road_snapped: !!loc.roadSnapped, time: alertTime, published_at: alertTime.toISOString(), trafico: data.trafico || null, detail: data.detail.slice(0, 280), importante: !!data.importante, source_type: 'media', source_name: sourceName || 'Fuente RSS', source_url: sourceUrl || '', verification_status: 'verified', sync_pending: true, sync_since: Date.now(), local_feed_key: key, liked: false };
    alerts.push(alertObj); diagAdd('accepted'); addMarkerToMap(alertObj); updateLists(); persistAlerts(); log(`✅ ALERTA [${data.categoria}]${loc.prec !== 'punto' ? ' (aprox: ' + loc.prec + ')' : ''}: ${data.resumen} @ ${loc.lat.toFixed(4)}, ${loc.lon.toFixed(4)}`, 'success');
    if(data.importante) notifyImportant(alertObj);
    if(processingQueue.length === 0 && !document.getElementById('panel-ris').classList.contains('active')) map.panTo([loc.lat, loc.lon]);
  } catch(e) { log(`❌ Error al procesar: ${String((e && e.message) || e)}. Reintentaré el próximo ciclo.`, 'warn'); unsee(key); }
}

function removeAlert(id) { alerts = alerts.filter(a => a.id !== id); historicalAlerts = historicalAlerts.filter(a => a.id !== id); markers.clearLayers(); alertAreaLayer.clearLayers(); alerts.forEach(a => addMarkerToMap(a)); updateLists(); persistAlerts(); }
function looksLikePersonalReporter(sourceName) {
  const source = String(sourceName || '').replace(/^@/, '').replace(/[_-]+/g, ' ').trim();
  if(!source) return false;
  const institutional = /\b(capufe|guardia|nacional|c5|ovial|ssc|protecci[oó]n civil|polic[ií]a|fiscal[ií]a|gobierno|secretar[ií]a|municipio|ayuntamiento|autopista|carreteras?|tr[aá]nsito|vialidad|noticias?|diario|peri[oó]dico|radio|televisi[oó]n|tv|fm|am|prensa|informativo|comunicaci[oó]n|agencia|red|alerta|reporte|monitor|conagua|cruz roja|bomberos|universal|milenio|reforma|exc[eé]lsior|heraldo|jornada)\b/i;
  if(institutional.test(source) || /\.[a-z]{2,}$/i.test(source)) return false;
  const words = source.split(/\s+/).filter(Boolean);
  const connectors = /^(de|del|la|las|los|y)$/i;
  const nameParts = words.filter(word => !connectors.test(word));
  return words.length >= 2 && words.length <= 5 && nameParts.length >= 2 && words.every(word => connectors.test(word) || /^[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ'.]+$/.test(word));
}
function alertSourceLabel(a) {
  if(a.source_type === 'community') {
    if(a.verification_status === 'verified') return 'Reportado por usuario · Verificado';
    if(a.verification_status === 'corroborated') return 'Reportado por usuario · Coincidente';
    return 'Reportado por usuario · Sin verificar';
  }
  if(a.source_type === 'operator') return 'Operador Zero Vial';
  if(looksLikePersonalReporter(a.source_name)) return 'Reportado por usuario';
  if(isGenericSourceName(a.source_name)) return '';
  return 'Fuente: ' + a.source_name;
}
// Fuentes que no dicen nada al usuario (agregador RSS o nombre genérico): no se muestran.
function isGenericSourceName(n){ return /^\s*(www\.)?(rss\.app|fuente rss|fuente verificada|zero vial)?\s*$/i.test(String(n||'')); }
function alertSourceWith(a, rest){ const l=alertSourceLabel(a); return [l, rest].filter(Boolean).join(' · '); }
function precisionLabel(a) {
  if(a.location_precision === 'state' || a.precision === 'estado') return 'Solo referencia estatal';
  if(!hasAlertPoint(a)) return 'Sin ubicación exacta · la fuente no la precisa';
  if(a.location_precision === 'corridor_reference') return 'Punto orientativo de la autopista · km sin verificar';
  if(a.location_precision === 'learned_reference') return 'Lugar confirmado por un operador';
  if(a.location_precision === 'toll_reference') return 'Referencia de caseta';
  if(a.location_precision === 'rnc_poste') return 'Poste kilométrico oficial (RNC)';
  if(a.location_precision === 'kilometer_rnc_network') return 'Kilómetro calculado sobre la red (RNC)';
  if(a.location_precision === 'kilometer_rnc') return 'Poste kilométrico aproximado';
  if(a.location_precision === 'kilometer_rnc_estimated') return 'Kilómetro estimado entre postes RNC';
  if(a.location_precision === 'kilometer_static') return 'Kilómetro estimado en corredor';
  if(a.location_precision === 'road_approximate') return 'Área aproximada sobre la vía';
  if(a.location_precision === 'municipality_approximate') return 'Área del municipio · sin punto exacto';
  if(a.location_precision === 'area_security') return 'Concentración de seguridad por municipio';
  if(a.location_precision === 'intersection') return 'Intersección localizada';
  if(a.precision === 'carretera') return 'Ajustado a carretera';
  if(a.precision === 'kilometro') return 'Kilómetro calculado';
  if(a.precision === 'punto') return 'Punto localizado';
  if(a.precision === 'tramo') return 'Tramo aproximado';
  if(a.precision === 'municipio') return 'Centro del municipio';
  if(a.precision === 'estado') return 'Solo referencia estatal';
  return 'Zona aproximada';
}
function alertKnownReference(a) {
  const direct=String(a.reference||'').trim();
  if(direct && /\b(caseta|plaza\s+de\s+cobro|peaje)\b/i.test(direct)) return direct;
  const location=String(a.location||'');
  const refMatch=location.match(/(?:^|·)\s*ref\.\s*([^·]+)/i);
  if(refMatch && /\b(caseta|plaza\s+de\s+cobro|peaje)\b/i.test(refMatch[1])) return refMatch[1].trim();
  const first=location.split('·')[0].trim();
  if(/\b(caseta|plaza\s+de\s+cobro|peaje)\b/i.test(first)) return first;
  return '';
}
function referenceChipHTML(a) {
  const ref=alertKnownReference(a);
  return ref ? `<span class="reference-chip"><i class="fa-solid fa-road-barrier"></i> Referencia: ${escapeHtml(ref)}</span>` : '';
}
function estimatedRadiusMeters(a) {
  if(a.location_precision === 'corridor_reference') return 0;
  if(a.location_precision === 'learned_reference') return 150;
  if(a.location_precision === 'toll_reference') return 500;
  if(a.location_precision === 'rnc_poste') return 300;
  if(a.location_precision === 'kilometer_rnc_network') return 500;
  if(a.location_precision === 'kilometer_rnc') return 1500;
  if(a.location_precision === 'kilometer_rnc_estimated') return 2000;
  if(a.location_precision === 'kilometer_static') return 500;
  if(a.location_precision === 'intersection') return 250;
  if(a.location_precision === 'road_approximate') return 2500;
  if(a.location_precision === 'municipality_approximate') return 8000;
  if(a.location_precision === 'area_security') return 12000;
  return ({ punto:200, carretera:500, kilometro:a.location_precision === 'kilometer_rnc' ? 1500 : 500, tramo:2500, zona:3000, municipio:6000, estado:15000 }[a.precision] || 3000);
}
function estimatedRadiusLabel(a) {
  if(!hasAlertPoint(a)) return 'sin radio';
  const meters=estimatedRadiusMeters(a);
  if(!meters) return 'no determinado';
  return meters < 1000 ? `${meters} m` : `${(meters/1000).toLocaleString('es-MX',{maximumFractionDigits:1})} km`;
}
function alertDistanceKm(a) {
  return myPosition && hasAlertPoint(a) && a.location_precision !== 'corridor_reference' ? haversineKm(myPosition.lat, myPosition.lon, a.lat, a.lon) : null;
}
function navigateToAlert(id) {
  const a = findAlertById(id);
  if(!isNavigableAlert(a)) {
    if(a) trafficMessage('Esta alerta solo tiene una ubicación aproximada. Revisa la zona o abre la fuente; no hay un punto exacto al cual navegar.', true);
    return;
  }
  const destination = `${a.lat},${a.lon}`;
  const origin = myPosition ? `&origin=${myPosition.lat},${myPosition.lon}` : '';
  window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}${origin}&travelmode=driving`, '_blank', 'noopener');
}
function showAlertFocus(a) {
  if(!a) return;
  currentAlertId=a.id;
  selectAlertPin(a.id);
  const visual=incidentVisual(a);
  const banner=document.getElementById('focus-banner'), card=document.getElementById('selected-alert-card');
  document.getElementById('focus-title').textContent=a.title || 'Incidente vial';
  document.getElementById('sac-title').textContent=a.title || 'Incidente vial';
  document.getElementById('sac-location').textContent=a.location || 'Ubicación aproximada';
  const knownRef=alertKnownReference(a);
  document.getElementById('sac-meta').textContent=alertSourceWith(a, `${precisionLabel(a)}${knownRef?' · Referencia: '+knownRef:''} · ${alertWhenLabel(a)}`);
  document.querySelector('#selected-alert-card .sac-actions .btn-outline')?.toggleAttribute('hidden', !isNavigableAlert(a));
  card.style.setProperty('--sac-color', visual.color);
  const icon=document.getElementById('sac-icon'); icon.style.background=visual.color; icon.innerHTML=glyphHTML(visual);
  banner.classList.add('open'); card.classList.add('open');
  // En móvil la tarjeta de abajo ya trae el resumen y los botones: se cierra el globo del pin para no repetir la alerta.
  if(window.matchMedia('(max-width:760px)').matches) setTimeout(()=>{ try { map.closePopup(); } catch(e) {} },0);
}
function clearAlertFocus() {
  selectAlertPin(null);
  document.getElementById('focus-banner')?.classList.remove('open');
  document.getElementById('selected-alert-card')?.classList.remove('open');
  map.closePopup();
}
// Vuelo animado a una alerta: con pin exacto acerca a calle; con zona aproximada encuadra el círculo
// de incertidumbre (antes se quedaba en zoom 10 y se veía lejísimos).
function flyToAlert(a, minExactZoom) {
  if(!a || !hasAlertPoint(a)) return;
  const ll=L.latLng(a.lat,a.lon);
  if(locationTier(a)==='area') {
    const r=Math.max(1500, Math.min(30000, estimatedRadiusMeters(a)||5000));
    map.flyToBounds(ll.toBounds(r*2.6), { maxZoom:14, padding:[24,24], duration:1.1 });
  } else {
    map.flyTo(ll, Math.max(map.getZoom(), minExactZoom||15), { duration:0.9 });
  }
}
function centerFocusedAlert() { const a=alerts.find(x=>x.id===currentAlertId); if(!hasAlertPoint(a)) return; flyToAlert(a,15); }
function openFocusedDetail() { if(currentAlertId!=null) openAlertDetail(currentAlertId); }
function navigateFocusedAlert() { if(currentAlertId!=null) navigateToAlert(currentAlertId); }
function shareFocusedAlert() { if(currentAlertId!=null) shareAlert(currentAlertId); }
function incidentVisual(alert) {
  const text=((alert.title || '')+' '+(alert.detail || '')).toLowerCase();
  if(isAlertExpired(alert)) return { color:'#64748B', icon:'fa-clock-rotate-left', label:alert.scheduled ? 'Movilización finalizada' : 'Alerta anterior' };
  if(alert.scheduled) return { color:'#2563EB', icon:'fa-people-group', label:'Movilización programada' };
  if(/incendio|fuego|explosi/.test(text)) return { color:'#DC2626', icon:'fa-fire', label:'Incendio' };
  if(/inundaci|encharcamiento|desbord|lluvia|granizo|tormenta/.test(text)) return { color:'#0284C7', icon:'fa-cloud-showers-heavy', label:'Lluvia / inundación' };
  if(/niebla|neblina|humo/.test(text)) return { color:'#0E7490', icon:'fa-smog', label:'Visibilidad reducida' };
  if(/obra|mantenimiento|reparaci|repavimenta/.test(text)) return { color:'#CA8A04', icon:'fa-person-digging', label:'Obras' };
  if(/bloqueo|cierre|manifestaci|protesta/.test(text)) return { color:'#E11D48', icon:'fa-ban', label:'Bloqueo' };
  if(/asalto|robo|balacera|arma|disparo|homicidio|secuestro/.test(text)) return { color:'#7C3AED', icon:'fa-shield-halved', label:'Seguridad' };
  if(/volcadura|choque|accidente|colisi|atropell/.test(text)) return { color:'#EA580C', icon:'fa-car-burst', label:'Accidente' };
  if(/aver[ií]|descompuest|varado|falla mec|desponch/.test(text)) return { color:'#0D9488', icon:'fa-wrench', label:'Vehículo averiado' };
  if(/tráfico|trafico|congesti|carga vehicular|lento/.test(text)) return { color:'#D97706', icon:'fa-traffic-light', label:'Tráfico' };
  return alert.category === 'security' ? { color:'#DC2626', icon:'fa-user-shield', label:'Seguridad' } : { color:'#F97316', icon:'fa-triangle-exclamation', label:'Incidencia vial' };
}
// Glifos propios (sprite SVG al inicio del <body>). Si un icono no tiene glifo se usa Font Awesome.
const GLYPH_BY_ICON = {
  'fa-car-burst':'gl-accident', 'fa-ban':'gl-block', 'fa-road-barrier':'gl-block', 'fa-shield-halved':'gl-security', 'fa-user-shield':'gl-security',
  'fa-fire':'gl-fire', 'fa-cloud-showers-heavy':'gl-rain', 'fa-smog':'gl-fog', 'fa-person-digging':'gl-works', 'fa-traffic-light':'gl-traffic',
  'fa-wrench':'gl-repair', 'fa-people-group':'gl-crowd', 'fa-triangle-exclamation':'gl-alert', 'fa-clock-rotate-left':'gl-clock'
};
function glyphHTML(visualOrIcon) {
  const icon = typeof visualOrIcon === 'string' ? visualOrIcon : (visualOrIcon && visualOrIcon.icon);
  const glyph = GLYPH_BY_ICON[icon];
  return glyph ? `<svg class="gl" aria-hidden="true" focusable="false"><use href="#${glyph}"></use></svg>` : `<i class="fa-solid ${icon || 'fa-triangle-exclamation'}" aria-hidden="true"></i>`;
}
function incidentPinIcon(alert, compact=false, approx=false) {
  const visual=incidentVisual(alert), expired=isAlertExpired(alert);
  const sev=alertSeverity(alert);
  const classes=['incident-pin',compact?'compact':'',approx?'approx':'',alert.importante?'important':'',expired?'expired':'',(!expired&&sev!=='medium')?'sev-'+sev:''].filter(Boolean).join(' ');
  const sevBadge=(!expired&&sev!=='medium')?`<span class="pin-sev ${sev}" aria-hidden="true">${sev==='critical'?'!':''}</span>`:'';
  const size=compact?24:34;
  return L.divIcon({
    className:'incident-pin-wrap',
    html:`<div class="${classes}" data-alert-id="${alert.id}" style="--pin:${visual.color}" title="${visual.label}${approx?' · ubicación aproximada':''}">${glyphHTML(visual)}${sevBadge}${approx?'<span class="pin-q" aria-hidden="true">?</span>':''}</div>`,
    iconSize:[size,size],
    iconAnchor:[size/2,size/2],
    popupAnchor:[0,-(size/2+6)]
  });
}
function selectAlertPin(id) {
  document.querySelectorAll('.incident-pin.is-selected').forEach(el=>el.classList.remove('is-selected'));
  if(id==null) return;
  document.querySelectorAll(`.incident-pin[data-alert-id="${id}"]`).forEach(el=>el.classList.add('is-selected'));
}
function formatRelativeAlertTime(value) {
  const stamp = new Date(value).getTime();
  if(!Number.isFinite(stamp)) return 'Hora no disponible';
  const minutes = Math.max(0, Math.floor((Date.now() - stamp) / 60000));
  if(minutes < 1) return 'Hace un momento';
  if(minutes < 60) return `Hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if(hours < 24) return `Hace ${hours} h`;
  return new Date(stamp).toLocaleDateString('es-MX', { day:'numeric', month:'short' });
}
function reportedTimeLabel(value) {
  const relative=formatRelativeAlertTime(value);
  return relative === 'Hora no disponible' ? relative : `Reportado ${relative.toLowerCase()}`;
}
function activateWithKeyboard(event, action) {
  if(event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  action();
}
const SEV_LABELS={critical:'Crítica',high:'Alta',medium:'Media'};
function popupHeadHTML(alert) {
  const v=incidentVisual(alert), sev=alertSeverity(alert), expired=isAlertExpired(alert);
  const sevChip=alert.scheduled
    ? ((!expired&&scheduledHasRoadImpact(alert))?`<span class="pop-sev high">Posible afectación vial</span>`:'')
    : ((!expired&&sev!=='medium')?`<span class="pop-sev ${sev}">Gravedad ${SEV_LABELS[sev]}</span>`:'');
  return `<div class="pop-head"><span class="pop-type" style="--incident:${v.color}">${glyphHTML(v)} ${v.label}</span>${sevChip}<time class="pop-time">${alertWhenLabel(alert)}</time></div>`;
}
function addMarkerToMap(alert) {
  if(!hasAlertPoint(alert)) return;
  let approxPin = false;
  // La seguridad que solo se ubica por municipio no se pinta como pin: se
  // representa con el mapa de calor (concentración), no con un punto exacto.
  if(alert.location_precision === 'area_security') return;
  // Nivel 2: ubicación aproximada. Se dibuja un área, nunca un pin.
  // Esto evita el pin falso en alertas de ciudad o de corredor.
  if(locationTier(alert) === 'area') {
    const visual = incidentVisual(alert);
    const color = visual.color;
    const measuredRadius = estimatedRadiusMeters(alert);
    const radius = measuredRadius || 5000;
    const radiusLabel = measuredRadius ? estimatedRadiusLabel(alert) : 'zona de referencia';
    const area = L.circle([Number(alert.lat), Number(alert.lon)], {
      radius, color, weight:2, opacity:.85, dashArray:'7 6',
      fillColor:color, fillOpacity:.13, interactive:true
    });
    area.bindTooltip(`Zona aproximada · ${precisionLabel(alert)} · ${radiusLabel}`, {direction:'top'});
    area.bindPopup(`<div style="max-width:240px;">
      ${popupHeadHTML(alert)}
      <b>${escapeHtml(alert.title)}</b><br>
      <span style="color:#5f6368;font-size:12px;">${escapeHtml(alert.location || 'Zona aproximada')}</span>
      <div class="location-meta"><span class="precision-chip"><i class="fa-solid fa-crosshairs"></i> ${precisionLabel(alert)}</span><span class="distance-chip"><i class="fa-solid fa-circle-dot"></i> Área de referencia: ${radiusLabel}</span>${referenceChipHTML(alert)}</div>
      ${alertSourceLabel(alert)?`<div class="alert-source"><i class="fa-solid fa-circle-info"></i> ${escapeHtml(alertSourceLabel(alert))}</div>`:''}
      <br><button onclick="openAlertDetail(${alert.id})" style="margin-top:8px;width:100%;padding:7px;border:none;border-radius:6px;background:#1976d2;color:#fff;cursor:pointer;font-size:12px;font-weight:600;">Ver detalle</button>
    </div>`);
    area.on('click', () => showAlertFocus(alert));
    alertAreaLayer.addLayer(area);
    // Con un radio acotado (≤ 6 km) también se pone un pin translúcido con "?": se encuentra y se toca
    // fácil, pero no pretende ser el punto exacto. Si es ambiguo (radio grande o desconocido)
    // queda solo la zona/mapa de calor.
    if(!(measuredRadius && measuredRadius <= 6000)) return;
    approxPin = true;
  }
  const isSec = alert.category === 'security';
  const expired = isAlertExpired(alert);
  const visual = incidentVisual(alert); const color=visual.color;
  const icon = incidentPinIcon(alert, false, approxPin);
  const markerLabel = `${visual.label}: ${alert.title || 'Incidente'}; ${alert.location || 'ubicación aproximada'}`;
  const m = L.marker([alert.lat, alert.lon], {icon, keyboard:true, title:markerLabel, alt:markerLabel});
  m.on('click',()=>showAlertFocus(alert));
  const radius=approxPin ? 0 : estimatedRadiusMeters(alert);
  if(radius) L.circle([alert.lat,alert.lon],{radius,color,weight:1.5,opacity:.7,dashArray:alert.precision==='punto'?null:'5 5',fillColor:color,fillOpacity:alert.precision==='punto'?.06:.12,interactive:true}).bindTooltip(`Área estimada · radio ${estimatedRadiusLabel(alert)}`,{direction:'top'}).addTo(alertAreaLayer);
  const nota = `<div class="location-meta"><span class="precision-chip"><i class="fa-solid fa-location-dot"></i> ${precisionLabel(alert)}</span>${radius?`<span class="distance-chip"><i class="fa-solid fa-circle-dot"></i> Área estimada: ${estimatedRadiusLabel(alert)}</span>`:''}${referenceChipHTML(alert)}</div>`;
  const chip = (!isSec && alert.trafico) ? `<div style="margin-top:5px;"><span class="traffic-chip" style="background:${trafficStyle(alert.trafico).bg}; color:${trafficStyle(alert.trafico).color};">${trafficStyle(alert.trafico).label}</span></div>` : '';
  const stale = expired ? `<div style="margin-top:5px;"><span class="traffic-chip" style="background:rgba(154,160,166,.2); color:#80868b;">🕓 Hace más de 6h</span></div>` : '';
  m.bindPopup(`
    <div style="max-width:240px;">
      ${popupHeadHTML(alert)}
      <b>${escapeHtml(alert.title)}</b><br>
      <span style="color:#5f6368;font-size:12px;">${escapeHtml(alert.location)}</span>${nota}${chip}${stale}
      ${alertSourceLabel(alert)?`<div class="alert-source"><i class="fa-solid fa-circle-info"></i> ${escapeHtml(alertSourceLabel(alert))}</div>`:''}
      <br><div style="display:flex;gap:6px;"><button onclick="openAlertDetail(${alert.id})" style="margin-top:8px;width:100%;padding:7px;border:none;border-radius:6px;background:#1976d2;color:#fff;cursor:pointer;font-size:12px;font-weight:600;">Ver detalle</button>${radius?`<button onclick="navigateToAlert(${alert.id})" style="margin-top:8px;width:100%;padding:7px;border:1px solid #2563EB;border-radius:6px;background:transparent;color:#60A5FA;cursor:pointer;font-size:12px;font-weight:600;">Cómo llegar</button>`:''}</div>
    </div>`);
  m.category = alert.category; m.expired = expired; m.severity = alertSeverity(alert); markers.addLayer(m);
}
function alertCardHTML(a) {
  const t = trafficStyle(a.trafico || 'moderado');
  const visual = incidentVisual(a);
  const trafficChip = a.category === 'road' && a.trafico ? `<span class="traffic-chip" style="background:${t.bg}; color:${t.color};">${t.label}</span>` : '';
  const stale = isAlertExpired(a) ? `<span class="traffic-chip" style="background:rgba(154,160,166,.2); color:#80868b;">Alerta anterior</span>` : '';
  const syncAge=Date.now()-Number(a.sync_since||new Date(a.time).getTime()||0);
  const syncChip = a.sync_pending && syncAge >= 0 && syncAge <= 60*60*1000 ? `<span class="traffic-chip" style="background:rgba(14,165,233,.12);color:#0284C7"><i class="fa-solid fa-rotate"></i> Pendiente de sincronización</span>` : '';
  const distance = alertDistanceKm(a);
  const distanceChip = distance === null ? '' : `<span class="distance-chip"><i class="fa-solid fa-route"></i> ${distance < 10 ? distance.toFixed(1) : Math.round(distance)} km${locationTier(a)==='area' ? ' aprox.' : ''}</span>`;
  return `
    <div class="ac-head">
      <span class="ac-icon" style="--incident:${visual.color}">${glyphHTML(visual)}</span>
      <span class="ac-kind"><b style="color:${visual.color}!important">${visual.label}</b><time datetime="${new Date(a.time).toISOString()}">${alertWhenLabel(a)}</time></span>
      ${a.importante ? '<span class="traffic-chip" style="background:rgba(239,68,68,.12);color:#EF4444">Importante</span>' : ''}
    </div>
    <b class="ac-title">${escapeHtml(a.title)}</b>
    <div class="ac-location"><i class="fa-solid fa-location-dot"></i><span>${escapeHtml(a.location || 'Ubicación aproximada')}</span></div>
    <div class="ac-tags"><span class="precision-chip"><i class="fa-solid fa-crosshairs"></i> ${precisionLabel(a)}${hasAlertPoint(a) && estimatedRadiusMeters(a) ? ' · radio '+estimatedRadiusLabel(a) : ''}</span>${referenceChipHTML(a)}${distanceChip}${trafficChip}${syncChip}${stale}${isNavigableAlert(a) ? `<button class="card-nav" onclick="event.stopPropagation(); navigateToAlert(${a.id})"><i class="fa-solid fa-diamond-turn-right"></i> Ir</button>` : ''}</div>
    <div class="ac-source"><i class="fa-solid fa-circle-info"></i><span>${escapeHtml(alertSourceWith(a, alertTimingLabel(a)))}</span><span class="ac-actions"><button onclick="event.stopPropagation(); toggleLike(${a.id})" id="btn-heart-${a.id}" class="ac-action${a.liked ? ' liked' : ''}" title="Guardar alerta" aria-label="Guardar alerta"><i class="fa-solid fa-heart"></i></button><button onclick="event.stopPropagation(); shareAlert(${a.id})" class="ac-action share" title="Compartir" aria-label="Compartir alerta"><i class="fa-brands fa-whatsapp"></i></button><button onclick="event.stopPropagation(); removeAlert(${a.id})" class="ac-action delete" title="Eliminar" aria-label="Eliminar alerta"><i class="fa-solid fa-xmark"></i></button></span></div>
  `;
}
function makeAlertCard(a) {
  const div = document.createElement('div'); div.className = `alert-card type-${a.category}${isAlertExpired(a) ? ' expired' : ''}`;
  div.setAttribute('role', 'article');
  div.setAttribute('tabindex', '0');
  div.setAttribute('aria-label', `Alerta: ${a.title || 'Incidente'}; ${a.location || 'ubicación aproximada'}. Presiona Enter para abrir el detalle`);
  div.innerHTML = alertCardHTML(a);
  div.onclick = () => openAlertDetail(a.id);
  div.onkeydown = event => {
    if(event.target === div) activateWithKeyboard(event, () => openAlertDetail(a.id));
  };
  return div;
}
function updateLists() {
  const roadList = document.getElementById('list-road'); const secList = document.getElementById('list-security');
  if(roadList) roadList.innerHTML = ''; if(secList) secList.innerHTML = '';
  [...alerts].sort((a,b) => b.time - a.time).forEach(a => {
    (a.category === 'road' ? roadList : secList).appendChild(makeAlertCard(a));
  });
  document.getElementById('count-road').innerText = roadList.childElementCount;
  document.getElementById('count-security').innerText = secList.childElementCount;
  refreshSecurityHeat();
  renderDrawer();
}
function renderDrawer() {
  if(!document.getElementById('feed-list')) return;
  rebuildU();
  refreshRisAuto();
}
function filterMapMarkers(context) { markers.clearLayers(); alertAreaLayer.clearLayers(); alerts.forEach(a => { if(context === 'all' || a.category === context) addMarkerToMap(a); }); refreshSecurityHeat(); }
function shareAlert(id) {
    const alert = findAlertById(id); if(!alert) return;
    // WhatsApp lleva la ubicación (enlace de mapa), no el enlace de la fuente.
    const lp = String(alert.location_precision || '').toLowerCase();
    const tier = locationTier(alert);
    const hasPoint = tier !== 'none' && Number.isFinite(Number(alert.lat)) && Number.isFinite(Number(alert.lon));
    const pointIsUseful = tier === 'exact' || !['state','area_security','unlocated'].includes(lp);
    const mapUrl = (hasPoint && pointIsUseful) ? LINKS.gmapsLink.replace('{lat}', alert.lat).replace('{lon}', alert.lon) : '';
    const approx = tier !== 'exact';
    const placeLabel = approx ? 'Ubicación aproximada' : 'Ubicación';
    const trafico = alert.category === 'road' && alert.trafico ? `\n🚦 *Tráfico:* ${trafficStyle(alert.trafico).label}` : '';
    const locLine = `📍 *${placeLabel}:* ${alert.location}${mapUrl || !approx ? '' : ' (sin ubicación exacta)'}`;
    const shareRef = alert.external_id || alert.central_id || '';
    const shareUrl = shareRef ? `https://www.zero-vial.com.mx/a/${encodeURIComponent(shareRef)}` : '';
    const linkLine = shareUrl ? `\n🔗 *Ver la alerta:* ${shareUrl}` : mapUrl ? `\n🗺️ *Ver en el mapa:* ${mapUrl}` : `\n🌐 *Más alertas:* https://www.zero-vial.com.mx`;
    const text = `🚨 *ZERO VIAL - ALERTA* 🚨\n\n📌 *Evento:* ${alert.title}\n${locLine}${trafico}${alertSourceLabel(alert)?`\n📰 *${alertSourceLabel(alert)}*`:''}${linkLine}`;
    window.open(LINKS.waShare.replace('{t}', encodeURIComponent(text)), '_blank');
}

// === DETALLE DE ALERTA + CLIMA ===
let currentAlertId = null;
let weatherCache = {};
const WMO = { 0:['Despejado','☀️'],1:['Mayormente despejado','🌤️'],2:['Parcialmente nublado','⛅'],3:['Nublado','☁️'],45:['Niebla','🌫️'],48:['Niebla helada','🌫️'],51:['Llovizna ligera','🌦️'],53:['Llovizna','🌦️'],55:['Llovizna intensa','🌧️'],56:['Llovizna helada','🌧️'],57:['Llovizna helada intensa','🌧️'],61:['Lluvia ligera','🌧️'],63:['Lluvia','🌧️'],65:['Lluvia intensa','⛈️'],66:['Lluvia helada','🌧️'],67:['Lluvia helada intensa','🌧️'],71:['Nieve ligera','❄️'],73:['Nieve','❄️'],75:['Nieve intensa','❄️'],77:['Células de nieve','❄️'],80:['Chubascos ligeros','🌦️'],81:['Chubascos','🌧️'],82:['Chubascos violentos','⛈️'],85:['Chubascos de nieve','❄️'],86:['Chubascos de nieve','❄️'],95:['Tormenta','⛈️'],96:['Tormenta con granizo','⛈️'],99:['Tormenta con granizo intenso','⛈️'] };
function trafficStyle(t) {
  return t === 'fluido' ? { color:'#1e8e3e', bg:'rgba(30,142,62,.12)', label:'Flujo normal' }
       : t === 'detenido' ? { color:'#d93025', bg:'rgba(217,48,37,.12)', label:'Tráfico detenido' }
       : { color:'#b06000', bg:'rgba(249,171,0,.15)', label:'Tráfico moderado' };
}
async function fetchWeather(lat, lon) {
  const key = lat.toFixed(2) + ',' + lon.toFixed(2);
  if(weatherCache[key]) return weatherCache[key];
  try {
    const u = LINKS.weather.replace('{lat}', lat).replace('{lon}', lon);
    const r = await fetch(u); const d = await r.json(); const c = d.current || {};
    const def = WMO[c.weather_code] || ['Sin dato', '🌡️'];
    const w = { temp: Math.round(c.temperature_2m), desc: def[0], emoji: def[1], wind: Math.round(c.wind_speed_10m || 0), hum: c.relative_humidity_2m || 0, precip: c.precipitation || 0, vis: Math.round((c.visibility || 0) / 1000), code: c.weather_code };
    weatherCache[key] = w; return w;
  } catch(e) { return null; }
}
function alertWhenLabel(a) {
  if(!a || !a.scheduled) return reportedTimeLabel(a && a.time);
  const tz = { timeZone:'America/Mexico_City' };
  const ev = new Date(a.time), now = new Date();
  const dayKey = d => d.toLocaleDateString('en-CA', tz);
  const tomorrow = new Date(now.getTime() + 86400000);
  const day = dayKey(ev) === dayKey(now) ? 'hoy' : dayKey(ev) === dayKey(tomorrow) ? 'mañana' : ev.toLocaleDateString('es-MX', { ...tz, day:'numeric', month:'short' });
  if(!isScheduledActive(a)) return 'Programada · ya finalizó';
  if(a.all_day) return `Programada ${day} · durante el día`;
  return `Programada ${day} · ${ev.toLocaleTimeString('es-MX', { ...tz, hour:'2-digit', minute:'2-digit', hour12:false })} h`;
}
function formatAlertTime(t) { return new Date(t).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }); }
function alertTimingLabel(a) {
  if(a && a.scheduled) return alertWhenLabel(a);
  const published=`Publicado ${formatRelativeAlertTime(a.time)}`;
  if(!a.detected_at) return published;
  const delay=Math.max(0,Math.round((new Date(a.detected_at).getTime()-new Date(a.time).getTime())/60000));
  return `${published} · detectado ${delay<1?'en menos de 1 min':`${delay} min después`}`;
}
function detectionDelayLabel(a) {
  if(!a.detected_at) return 'Latencia de detección no disponible';
  const delay=Math.max(0,Math.round((new Date(a.detected_at).getTime()-new Date(a.time).getTime())/60000));
  return `Detectado ${delay<1?'en menos de 1 min':`${delay} min después de su publicación`}`;
}
function toggleLike(id) {
  const a = findAlertById(id); if(!a) return;
  a.liked = !a.liked;
  document.querySelectorAll('#btn-heart-' + id).forEach(h => h.classList.toggle('liked', a.liked));
  persistAlerts();
  openAlertDetail(id);
}
function openAlertDetail(id) {
  const a = findAlertById(id); if(!a) return;
  currentAlertId = id;
  showAlertFocus(a);
  document.getElementById('am-title').textContent = a.title;
  document.getElementById('am-loc').textContent = (a.precision && a.precision !== 'punto' ? (a.precision === 'tramo' && a.corridor ? '🛣️ ' + a.corridor + ' · km' : '📍 aprox ' + a.precision) + ' · ' : '') + a.location;
  document.getElementById('am-desc').textContent = a.detail || 'Sin descripción detallada.';
  document.getElementById('am-desc').textContent += (a.state ? '\n📍 Estado: ' + a.state : '');
  document.getElementById('am-time').textContent = a.scheduled ? alertWhenLabel(a) : `${formatAlertTime(a.time)} · ${detectionDelayLabel(a)}`;
  document.getElementById('am-source').textContent = alertSourceLabel(a);
  document.getElementById('am-precision').textContent = precisionLabel(a) + (a.km !== null && a.km !== undefined && a.km !== '' ? ' · km reportado ' + a.km : '');
  if(hasAlertPoint(a) && estimatedRadiusMeters(a)) document.getElementById('am-precision').textContent += ' · área estimada: radio ' + estimatedRadiusLabel(a);
  document.getElementById('am-navigate').style.display=isNavigableAlert(a)?'':'none';
  const knownReference=alertKnownReference(a);
  if(knownReference) document.getElementById('am-precision').textContent += ' · referencia: ' + knownReference;
  if(hasAlertPoint(a) && a.location_confidence != null && Number.isFinite(Number(a.location_confidence))) document.getElementById('am-precision').textContent += ' · confianza ' + Math.round(Number(a.location_confidence) * 100) + '%';
  const distance = alertDistanceKm(a);
  document.getElementById('am-distance-row').style.display = distance === null ? 'none' : 'flex';
  document.getElementById('am-distance').textContent = distance === null ? '' : `${distance < 10 ? distance.toFixed(1) : Math.round(distance)} km desde tu ubicación${locationTier(a)==='area' ? ' (centro de la zona)' : ''}`;
  const visual = incidentVisual(a);
  const card = document.getElementById('alert-modal-card');
  card.style.setProperty('--am-color', visual.color);
  document.getElementById('am-icon').innerHTML = glyphHTML(visual);
  const sevEl = document.getElementById('am-sev'), sev = alertSeverity(a);
  if(a.scheduled) {
    if(!isAlertExpired(a) && scheduledHasRoadImpact(a)) { sevEl.textContent = 'Posible afectación vial'; sevEl.style.display = 'inline-block'; sevEl.style.background = '#F59E0B'; sevEl.style.color = '#fff'; }
    else sevEl.style.display = 'none';
  } else if(!isAlertExpired(a) && sev !== 'medium') { sevEl.textContent = 'Gravedad ' + (sev === 'critical' ? 'crítica' : 'alta'); sevEl.style.display = 'inline-block'; sevEl.style.background = sev === 'critical' ? '#DC2626' : '#F59E0B'; sevEl.style.color = '#fff'; }
  else sevEl.style.display = 'none';
  const whenLabel = document.querySelector('#am-time')?.closest('.am-meta-item')?.querySelector('small'); if(whenLabel) whenLabel.textContent = a.scheduled ? 'Horario' : 'Reportado';
  const cat = document.getElementById('am-cat');
  cat.textContent = visual.label;
  cat.style.background = `color-mix(in srgb, ${visual.color} 16%, transparent)`;
  cat.style.color = visual.color;
  const tr = document.getElementById('am-traffic');
  if(a.category === 'road' && a.trafico) { const t = trafficStyle(a.trafico); tr.textContent = t.label; tr.style.display = 'inline-block'; tr.style.background = t.bg; tr.style.color = t.color; }
  else { tr.style.display = 'none'; }
  const w = document.getElementById('am-weather');
  w.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Cargando clima...';
  if(hasAlertPoint(a)) fetchWeather(a.lat, a.lon).then(res => {
    if(res) w.innerHTML = `${res.emoji} ${res.desc}, <b>${res.temp}°C</b> · viento ${res.wind} km/h${isNavigableAlert(a) ? '' : ' · referencia de zona'}`;
    else w.textContent = 'Clima no disponible';
  }); else w.textContent='Clima no disponible sin ubicación verificada';
  document.getElementById('alert-modal').style.display = 'flex';
}

// === IMPORTAR AGENDA DE MOVILIZACIONES (solo operadores/admin) ===
let agendaEvents = [];
function agendaMsg(text, kind) {
  const box = document.getElementById('agenda-msg'); if(!box) return;
  box.style.display = text ? 'block' : 'none'; box.textContent = text || '';
  box.style.color = kind === 'err' ? 'var(--danger,#EF4444)' : kind === 'ok' ? '#22C55E' : 'var(--text-muted)';
}
async function openAgendaImport() {
  agendaBack(); agendaMsg('');
  openModal('agenda-modal');
  const box = document.getElementById('agenda-account'), btn = document.getElementById('agenda-parse-btn');
  const show = (text, ok) => { box.style.display = 'block'; box.textContent = text; box.style.color = ok ? '#22C55E' : 'var(--danger,#EF4444)'; btn.disabled = !ok; };
  show('Verificando tu cuenta…', false);
  try {
    if(!supabaseClient) return show('No hay conexión con el servidor de cuentas. Recarga la página.', false);
    const sess = (await supabaseClient.auth.getSession()).data.session;
    if(!sess) return show('No hay una sesión iniciada. Inicia sesión con tu cuenta de operador (el modo invitado no puede importar).', false);
    const email = sess.user && sess.user.email || 'cuenta sin correo';
    const { data, error } = await supabaseClient.from('profiles').select('role').eq('id', sess.user.id).maybeSingle();
    if(error) return show(`Sesión: ${email}. No se pudo leer tu rol: ${error.message}`, false);
    const role = data && data.role;
    if(!['operator', 'admin'].includes(role)) return show(`Sesión: ${email} · rol actual: ${role || 'sin perfil'}. Se necesita rol operator o admin; se asigna desde Supabase (tabla profiles).`, false);
    zeroVialRole = role; applyRoleAccess();
    show(`Sesión: ${email} · rol: ${role} ✓`, true);
  } catch(e) { show('No se pudo verificar tu cuenta: ' + (e.message || e), false); }
}
function agendaBack() {
  document.getElementById('agenda-step-1').style.display = '';
  document.getElementById('agenda-step-2').style.display = 'none';
}
async function agendaCall(payload) {
  const sess = supabaseClient ? (await supabaseClient.auth.getSession()).data.session : null;
  if(!sess) throw new Error('Inicia sesión con tu cuenta de operador.');
  const res = await fetch('/api/agenda', { method:'POST', headers:{ 'Content-Type':'application/json', Authorization:'Bearer ' + sess.access_token }, body:JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  if(!res.ok) throw new Error(data.error || 'Error ' + res.status);
  return data;
}
function agendaInCdmx(lat, lon) { return lat >= 19.0 && lat <= 19.65 && lon >= -99.4 && lon <= -98.9; }
async function agendaGeocode(ev) {
  try {
    const g = await geocodeBest(ev.geocodeQuery, { expectedState:'Ciudad de México', snapToRoad:false });
    if(!g || !isInMexico(g.lat, g.lon)) return null;
    if(!agendaInCdmx(g.lat, g.lon)) return { note:'La ubicación quedó fuera de la CDMX; revísala.' };
    const zone = !!(g.approximate || g.locationType === 'city_fallback' || /APPROXIMATE|GEOMETRIC_CENTER/i.test(g.locationType || ''));
    return { geo:{ latitude:g.lat, longitude:g.lon, precision:zone ? 'zone' : 'exact', confidence:g.confidence || 0.5 } };
  } catch(e) { return null; }
}
async function agendaParse() {
  const text = document.getElementById('agenda-text').value;
  const btn = document.getElementById('agenda-parse-btn');
  if(!text.trim()) return agendaMsg('Pega el texto de la agenda.', 'err');
  btn.disabled = true; agendaMsg('Analizando agenda…');
  try {
    const out = await agendaCall({ action:'parse', text });
    agendaEvents = out.events || [];
    if(!agendaEvents.length) { agendaMsg((out.warnings || [])[0] || 'No se detectaron movilizaciones.', 'err'); return; }
    let done = 0;
    const queue = agendaEvents.slice();
    const worker = async () => {
      while(queue.length) {
        const ev = queue.shift();
        const r = await agendaGeocode(ev);
        if(r && r.geo) ev.geo = r.geo; else ev.geoNote = (r && r.note) || 'No se localizó; se publicará solo en la lista.';
        done++; agendaMsg(`Localizando ${done} de ${agendaEvents.length}…`);
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    agendaRender(out);
    agendaMsg('');
  } catch(e) { agendaMsg(e.message || 'No se pudo analizar la agenda.', 'err'); }
  finally { btn.disabled = false; }
}
function agendaRender(out) {
  document.getElementById('agenda-step-1').style.display = 'none';
  document.getElementById('agenda-step-2').style.display = '';
  const located = agendaEvents.filter(e => e.geo).length;
  document.getElementById('agenda-summary').innerHTML = `<b>${agendaEvents.length}</b> movilizaciones del <b>${escapeHtml(out.date || 'fecha sin detectar')}</b> · ${located} localizadas en el mapa.${(out.warnings || []).length ? '<br>' + out.warnings.map(escapeHtml).join('<br>') : ''}`;
  const sevLabel = { low:'Sin afectación', medium:'Media', high:'Alta', critical:'Crítica' };
  document.getElementById('agenda-list').innerHTML = agendaEvents.map((e, i) => `
    <label class="agenda-row">
      <input type="checkbox" data-i="${i}" checked>
      <span class="agenda-main">
        <b>${escapeHtml(e.publicName ? e.publicName : 'Caso anonimizado')}${e.placeCount > 1 ? ` · punto ${e.placeIndex + 1}/${e.placeCount}` : ''}</b>
        <small>${escapeHtml(e.allDay ? 'Durante el día' : (e.time ? e.time + ' h' : 'Horario por confirmar'))} · ${escapeHtml(e.kind)} · ${escapeHtml(e.place.split(',')[0])}${e.aforo ? ' · aforo ' + e.aforo : ''}</small>
        <small class="${e.geo ? 'ok' : 'warn'}">${e.geo ? '📍 Localizada' : '⚠ ' + escapeHtml(e.geoNote || 'Sin ubicación')}${e.sensitive ? ' · 🔒 anonimizada' : ''}${e.roadImpact ? ' · 🚧 posible afectación vial' : ''}</small>
      </span>
      <select data-sev="${i}" aria-label="Prioridad">${['low','medium','high','critical'].map(v => `<option value="${v}"${v === e.severity ? ' selected' : ''}>${sevLabel[v]}</option>`).join('')}</select>
    </label>`).join('');
}
async function agendaPublish() {
  const chosen = [...document.querySelectorAll('#agenda-list input[type=checkbox]:checked')].map(cb => {
    const i = Number(cb.dataset.i), ev = { ...agendaEvents[i] };
    const sel = document.querySelector(`#agenda-list select[data-sev="${i}"]`); if(sel) ev.severity = sel.value;
    return ev;
  });
  if(!chosen.length) return agendaMsg('Selecciona al menos una movilización.', 'err');
  const btn = document.getElementById('agenda-publish-btn'); btn.disabled = true; agendaMsg('Publicando…');
  try {
    const out = await agendaCall({ action:'publish', events:chosen, sourceUrl:(document.getElementById('agenda-source').value || '').trim() || undefined });
    agendaMsg(`Listo: ${out.saved} movilizaciones publicadas${out.skipped ? ` (${out.skipped} omitidas por validación)` : ''}.`, 'ok');
    try { await ensureHistoricalAlerts(true); await loadCentralAlerts(); updateLists(); if(typeof renderPanorama === 'function') renderPanorama(); } catch(e) {}
  } catch(e) { agendaMsg(e.message || 'No se pudo publicar.', 'err'); }
  finally { btn.disabled = false; }
}
function closeAlertModal() { document.getElementById('alert-modal').style.display = 'none'; }
document.addEventListener('keydown', e => { if(e.key === 'Escape') { const m = document.getElementById('alert-modal'); if(m && m.style.display === 'flex') closeAlertModal(); } });
document.addEventListener('click', e => { if(e.target && e.target.id === 'alert-modal') closeAlertModal(); });
function correctionMessage(message,error=false) {
  const box=document.getElementById('corr-preview'); if(!box) return;
  box.textContent=message; box.style.color=error?'var(--danger)':'var(--text-muted)';
}
function openLocationCorrection(id) {
  const a=alerts.find(x=>x.id===id); if(!a) return;
  correctionAlertId=id;
  document.getElementById('corr-query').value=a.location||'';
  document.getElementById('corr-lat').value=hasAlertPoint(a) ? Number(a.lat).toFixed(6) : '';
  document.getElementById('corr-lon').value=hasAlertPoint(a) ? Number(a.lon).toFixed(6) : '';
  document.getElementById('corr-label').value=a.location||'';
  document.getElementById('corr-reason').value='';
  correctionMessage(hasAlertPoint(a) ? `Punto original: ${Number(a.lat).toFixed(5)}, ${Number(a.lon).toFixed(5)} · ${a.location||'sin etiqueta'}` : 'Alerta sin punto; introduce una ubicación verificada.');
  closeAlertModal(); openModal('correction-modal');
}
async function searchCorrectionLocation() {
  const a=alerts.find(x=>x.id===correctionAlertId); if(!a) return;
  const query=document.getElementById('corr-query').value.trim();
  if(query.length<5) return correctionMessage('Escribe una referencia más completa.',true);
  correctionMessage('Buscando el punto más probable…');
  const result=await geocodeBest(query,{expectedState:a.state||'',snapToRoad:true});
  if(!result) return correctionMessage('No se encontró una coincidencia confiable. Puedes introducir las coordenadas manualmente.',true);
  document.getElementById('corr-lat').value=Number(result.lat).toFixed(6);
  document.getElementById('corr-lon').value=Number(result.lon).toFixed(6);
  document.getElementById('corr-label').value=result.formattedAddress||query;
  correctionMessage(`Punto encontrado: ${Number(result.lat).toFixed(5)}, ${Number(result.lon).toFixed(5)} · ${result.provider||'geocodificador'}`);
}
async function saveLocationCorrection() {
  const a=alerts.find(x=>x.id===correctionAlertId); if(!a) return;
  const lat=Number(document.getElementById('corr-lat').value),lon=Number(document.getElementById('corr-lon').value);
  const label=document.getElementById('corr-label').value.trim(),reason=document.getElementById('corr-reason').value.trim();
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<14.3||lat>32.9||lon< -118.6||lon> -86.5) return correctionMessage('Las coordenadas deben corresponder a un punto dentro de México.',true);
  if(label.length<5) return correctionMessage('Agrega el nombre correcto del lugar.',true);
  if(reason.length<5) return correctionMessage('Explica brevemente qué estaba incorrecto.',true);
  // OJO: a.id es un hash local para mostrar en pantalla, no existe en Supabase.
  // Hay que guardar el external_id real (o, si la alerta es local/no sincronizada
  // todavía, el id tal cual) para que luego sí se pueda encontrar la fila real.
  const realId=a.external_id||a.central_id||String(a.id);
  const correction={alert_external_id:realId,original_latitude:hasAlertPoint(a)?a.lat:null,original_longitude:hasAlertPoint(a)?a.lon:null,corrected_latitude:lat,corrected_longitude:lon,corrected_label:label,reason,status:'pending',created_at:new Date().toISOString()};
  const local=JSON.parse(localStorage.getItem('zv_location_corrections')||'[]'); local.unshift(correction); localStorage.setItem('zv_location_corrections',JSON.stringify(local.slice(0,100)));
  if(supabaseClient&&zeroVialUser) {
    const {error}=await supabaseClient.from('location_corrections').insert({...correction,user_id:zeroVialUser.id});
    if(error) return correctionMessage('La corrección quedó guardada en este dispositivo, pero aún no pudo sincronizarse.',true);
  }
  a.correction_pending=true; persistAlerts(); closeModal('correction-modal');
  trafficMessage(zeroVialUser?'Corrección enviada para validación.':'Corrección guardada. Inicia sesión para sincronizarla.');
}

// === PANEL DE OPERADOR: revisión de correcciones de ubicación ===
// Las correcciones que la gente envía se guardaban en Supabase pero nadie
// las volvía a leer. Este panel (solo visible en Centro de Operaciones,
// role operator/admin) deja aprobar o rechazar cada una a mano.
async function loadLocationCorrections() {
  const box=document.getElementById('corrections-list'); if(!box) return;
  if(!supabaseClient) { box.innerHTML='<div class="fz-empty" style="padding:16px 0;color:var(--text-muted);font-size:12px;">Sin conexión a Supabase.</div>'; return; }
  box.innerHTML='Cargando…';
  const {data,error}=await supabaseClient.from('location_corrections').select('*').eq('status','pending').order('created_at',{ascending:false}).limit(100);
  const badge=document.getElementById('corrections-badge');
  if(error) { box.innerHTML='<div class="fz-empty" style="padding:16px 0;color:var(--text-muted);font-size:12px;">No se pudieron cargar las correcciones.</div>'; return; }
  window._pendingCorrections=Object.fromEntries(data.map(c=>[c.id,c]));
  if(badge) { badge.style.display=data.length?'inline-block':'none'; badge.textContent=data.length; }
  if(!data.length) { box.innerHTML='<div class="fz-empty" style="padding:16px 0;color:var(--text-muted);font-size:12px;">No hay correcciones pendientes.</div>'; return; }
  box.innerHTML=data.map(c=>{
    const orig=(c.original_latitude!=null&&c.original_longitude!=null)?`${Number(c.original_latitude).toFixed(4)}, ${Number(c.original_longitude).toFixed(4)}`:'sin ubicación previa';
    return `<div class="unit-card" style="margin-bottom:9px;">
      <div style="font-size:12.5px;font-weight:700;">${escapeHtml(c.corrected_label||'Sin etiqueta')}</div>
      <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Alerta: ${escapeHtml(c.alert_external_id)}</div>
      <div style="font-size:11px;color:var(--text-muted);">Antes: ${escapeHtml(orig)} → Corregido: ${Number(c.corrected_latitude).toFixed(4)}, ${Number(c.corrected_longitude).toFixed(4)}</div>
      <div style="font-size:11.5px;margin-top:5px;"><i class="fa-solid fa-comment" style="color:var(--text-muted)"></i> ${escapeHtml(c.reason||'')}</div>
      <div style="font-size:10px;color:var(--text-muted);margin-top:3px;">${new Date(c.created_at).toLocaleString('es-MX')}</div>
      <div style="display:flex;gap:7px;margin-top:9px;">
        <button class="btn-outline" style="flex:1;padding:6px;font-size:11px;color:var(--success,#10B981);border-color:var(--success,#10B981);" onclick="reviewLocationCorrection('${c.id}','approved')"><i class="fa-solid fa-check"></i> Aprobar</button>
        <button class="btn-outline" style="flex:1;padding:6px;font-size:11px;color:var(--danger);border-color:var(--danger);" onclick="reviewLocationCorrection('${c.id}','rejected')"><i class="fa-solid fa-xmark"></i> Rechazar</button>
      </div>
    </div>`;
  }).join('');
}
function learnedLocationKey(label) {
  return String(label||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase()
    .replace(/\b(plaza|de|cobro|caseta|peaje|km|kilometro)\b/g,' ').replace(/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim();
}
// Etiqueta corta y limpia: sin código postal, país ni "C.P." (las direcciones largas casi nunca vuelven a coincidir).
function cleanLearnedLabel(label) {
  const parts=String(label||'').split(',').map(x=>x.trim()).filter(Boolean)
    .filter(x=>!/^(m[eé]xico|mexico|mx)$/i.test(x))
    .map(x=>x.replace(/\b(c\.?\s?p\.?\s*)?\d{5}\b/ig,'').trim()).filter(Boolean);
  return parts.slice(0,3).join(', ').slice(0,120);
}
// ¿Es un lugar concreto (km, caseta, cruce…)? Una autopista completa no se guarda porque empataría con todo.
function isSpecificLearnedPlace(label,km) {
  if(km!=null&&km!==''&&Number.isFinite(Number(km))) return true;
  const t=String(label||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return /(caseta|plaza de cobro|entronque|cruce|crucero|puente|glorieta|esquina|libramiento|distribuidor|acceso|salida|incorporacion|\d)/.test(t);
}
async function reviewLocationCorrection(id,status) {
  if(!supabaseClient||!zeroVialUser) return;
  const {error}=await supabaseClient.from('location_corrections').update({status,reviewed_by:zeroVialUser.id,reviewed_at:new Date().toISOString()}).eq('id',id);
  if(error) return trafficMessage('No se pudo actualizar la corrección.',true);
  let note='';
  if(status==='approved') {
    const c=(window._pendingCorrections||{})[id];
    const ref=c?c.alert_external_id:null;
    const a=c?[...(alerts||[]),...(historicalAlerts||[])].find(x=>x&&(x.external_id===ref||x.central_id===ref||String(x.id)===String(ref))):null;
    const label=cleanLearnedLabel(c&&c.corrected_label);
    const key=learnedLocationKey(label);
    const kmRaw=a?(a.km ?? a.kilometer):null;
    const km=kmRaw!=null&&kmRaw!==''&&Number.isFinite(Number(kmRaw))?Number(kmRaw):null;
    if(c&&key&&!isSpecificLearnedPlace(label,km)) {
      note=' No se guardó como lugar aprendido porque es una vía completa; indica un km, caseta o cruce.';
    } else if(c&&key) {
      // Alias: la frase original con la que la alerta mencionaba el lugar (la que falló al geocodificar).
      const roadAlias=a&&a.road&&km!=null?`${a.road} km ${km}`:'';
      const aliases=[...new Set([roadAlias,...[a&&a.location_label,a&&a.location,a&&a.reference].map(v=>cleanLearnedLabel(v))].filter(v=>v&&learnedLocationKey(v)&&learnedLocationKey(v)!==key))].slice(0,6);
      const payload={
        match_key:key, label, latitude:c.corrected_latitude, longitude:c.corrected_longitude,
        source_correction_id:c.id, approved_by:zeroVialUser.id, updated_at:new Date().toISOString(),
        state:(a&&a.state)||null, kilometer:Number.isFinite(km)?km:null, aliases, road_norm:learnedLocationKey(a&&a.road)||null
      };
      let {error:learnErr}=await supabaseClient.from('learned_locations').upsert(payload,{onConflict:'match_key'});
      if(learnErr) { // la migración v2 puede no estar corrida: reintenta con las columnas originales
        const {state,kilometer,aliases:al,road_norm,...basic}=payload;
        ({error:learnErr}=await supabaseClient.from('learned_locations').upsert(basic,{onConflict:'match_key'}));
      }
      if(learnErr) note=' Pero no se pudo guardar como referencia aprendida.';
    }
  }
  trafficMessage(status==='approved'?('Corrección aprobada.'+(note||' Las alertas futuras en ese lugar usarán esta coordenada.')):'Corrección rechazada.',!!note);
  loadLocationCorrections();
}
function centerAlert() {
  const a = findAlertById(currentAlertId); if(!hasAlertPoint(a)) return;
  flyToAlert(a,15); closeAlertModal();
}
document.getElementById('alert-modal') && document.getElementById('alert-modal').addEventListener('click', e => { if(e.target === e.currentTarget) closeAlertModal(); });

// === DIRECTORIO ===
function renderDirectoryInto(containerId) { const container = document.getElementById(containerId); if(!container) return; container.innerHTML = ''; directoryData.forEach(group => { const groupDiv = document.createElement('div'); groupDiv.className = 'contact-group'; const title = document.createElement('div'); title.className = 'contact-group-title'; title.innerText = group.category; groupDiv.appendChild(title); group.contacts.forEach(contact => { const card = document.createElement('div'); card.className = 'contact-card'; card.dataset.name = contact.name.toLowerCase(); card.innerHTML = `<div class="contact-info"><b>${contact.name}</b><span>${contact.phone}</span></div><div class="contact-actions"><button class="btn-copy" onclick="navigator.clipboard.writeText('${contact.phone}');alert('Copiado')" title="Copiar"><i class="fa-solid fa-copy"></i></button></div>`; groupDiv.appendChild(card); }); container.appendChild(groupDiv); }); }
function renderDirectory() { renderDirectoryInto('directory-list'); }
function filterDirectoryIn(containerId, queryElId) { const query = document.getElementById(queryElId).value.toLowerCase(); document.getElementById(containerId).querySelectorAll('.contact-card').forEach(card => { card.style.display = card.dataset.name.includes(query) ? 'flex' : 'none'; }); }
function filterDirectory() { filterDirectoryIn('directory-list', 'dirSearch'); }
function buildStateFilter() { const sel = document.getElementById('lp-state'); if(!sel) return; sel.innerHTML = '<option value="">📍 Todos los estados</option>'; MEXICO_STATES.forEach(s => { const o = document.createElement('option'); o.value = s; o.textContent = s; sel.appendChild(o); }); }
function securityType(t) { const s = (t || '').toLowerCase(); if(/bloqueo|manifestaci|protesta|marcha|planton|cierre total/.test(s)) return 'Bloqueo / Manifestación'; if(/asalto|robo|atraco|secuestro|extorsi/.test(s)) return 'Asalto / Robo'; if(/balacera|tiroteo|disparo|enfrentamiento|ataque|ejecuci|narcobloqueo|quema|veta/.test(s)) return 'Ataque Armado'; if(/opera|detenci|polic|guardia|federal|fiscal|militar/.test(s)) return 'Operativo Policial'; return 'Otro'; }
function roadIncidentType(a) { const s = ((a.title || '') + ' ' + (a.detail || '')).toLowerCase(); if(/choque|accidente|volcadura|derrape/.test(s)) return 'Accidente'; if(/bloqueo|cierre|manifestaci/.test(s)) return 'Cierre / Bloqueo'; if(/obra|mantenimiento|reducci/.test(s)) return 'Obras'; if(/tráfico|trafico|carga|congesti|detenido/.test(s)) return 'Tráfico'; if(/lluvia|niebla|inundaci|derrumbe|deslave/.test(s)) return 'Clima / Vía'; return 'Otra vial'; }
function buildRisFilters() {
  ['u','op'].forEach(prefix => { const sel=document.getElementById(prefix+'-ris-state'); if(!sel) return; sel.innerHTML='<option value="">Todo México</option>'; MEXICO_STATES.forEach(s=>{ const o=document.createElement('option'); o.value=s; o.textContent=s; sel.appendChild(o); }); });
}
async function graphRis(prefix='u', quiet=false) {
  const state = document.getElementById(prefix+'-ris-state')?.value || '';
  const type = document.getElementById(prefix+'-ris-type')?.value || 'all';
  const hours = +(document.getElementById(prefix+'-ris-time')?.value || 0);
  const norm = s => normAcc(s || '');
  let source = alerts;
  if(hours === 0 || hours > 24) {
    try { source = await ensureHistoricalAlerts(); } catch(e) { source = alerts; }
  }
  const selected = source.filter(a => {
    if(type !== 'all' && a.category !== type) return false;
    if(state && !norm((a.state || '') + ' ' + (a.location || '')).includes(norm(state))) return false;
    if(hours && !isScheduledActive(a) && Date.now() - new Date(a.time).getTime() > hours*3600000) return false;
    return true;
  });
  const st = {}, ty = {};
  selected.forEach(a => { const s=a.state || 'Sin estado'; const t=a.category === 'security' ? securityType(a.title+' '+(a.detail||'')) : roadIncidentType(a); st[s]=(st[s]||0)+1; ty[t]=(ty[t]||0)+1; });
  risLayer.clearLayers();
  risMarkerLayer.clearLayers();
  selected.filter(hasAlertPoint).forEach(a => {
    const color=a.category==='security'?'#EF4444':'#F97316';
    // Mismo criterio que el mapa principal: una zona aproximada no se dibuja como pin.
    if(locationTier(a)==='area') {
      if(a.location_precision==='area_security') return;
      const radius=estimatedRadiusMeters(a)||5000;
      L.circle([a.lat,a.lon],{radius,color,weight:1.5,opacity:.8,dashArray:'6 5',fillColor:color,fillOpacity:.08,interactive:true})
        .bindPopup(`<b>${escapeHtml(a.title)}</b><br>${escapeHtml(a.location || '')}<br><small>${precisionLabel(a)} · sin pin exacto</small>`)
        .addTo(risLayer);
      return;
    }
    const icon=incidentPinIcon(a, true);
    const risMarker=L.marker([a.lat,a.lon],{icon}).bindPopup(`<b>${escapeHtml(a.title)}</b><br>${escapeHtml(a.location || '')}<br><small>${escapeHtml(alertSourceLabel(a))}</small>`);
    risMarker.category=a.category; risMarker.expired=isAlertExpired(a); risMarker.addTo(risMarkerLayer);
  });
  const ids = prefix === 'u' ? ['uc-states','uc-types'] : ['chartStates','chartTypes'];
  renderChartsInto(ids[0], ids[1], st, ty);
  const set=(suffix,value)=>{ const el=document.getElementById(prefix+'-ris-'+suffix); if(el) el.textContent=value; };
  set('total',selected.length); set('road',selected.filter(a=>a.category==='road').length); set('security',selected.filter(a=>a.category==='security').length);
  if(prefix === 'u') { const emp=document.getElementById('ris-empty'); if(emp) emp.style.display=selected.length?'none':'block'; }
  if(!quiet) log(`📊 Radar Vial: ${selected.length} incidencia(s) graficadas${state ? ' en '+state : ' en México'}.`, 'success');
}
function refreshRisAuto() { graphRis('u', true).catch(()=>{}); if(document.getElementById('panel-ris')?.classList.contains('active')) graphRis('op', true).catch(()=>{}); }
function riskPointType(p) { return p && (p.risk_type === 'road_risk' || p.type === 'road_risk') ? 'road_risk' : 'red_zone'; }
function loadCriticalPoints() { const input = document.getElementById('criticalPointsInput').value; try { const points = JSON.parse(input); if(!Array.isArray(points)) throw new Error('Se esperaba una lista'); localStorage.setItem('steele_critical', input); criticalPoints = points.filter(p => p && Number.isFinite(+p.lat) && Number.isFinite(+p.lon) && p.title).map(p => ({ ...p, lat:+p.lat, lon:+p.lon, risk_type:riskPointType(p) })); applyFilter(''); rebuildU(); log(`✅ Zonas cargadas: ${criticalPoints.length}.`, 'success'); } catch(e) { log("Error JSON de zonas de riesgo", 'err'); } }
function renderRiskPoints(keyword='') {
  staticLayer.clearLayers();
  const q = String(keyword || '').toLowerCase();
  criticalPoints.filter(p => (!q || String(p.title || '').toLowerCase().includes(q)) && (riskPointType(p) === 'red_zone' ? nfState.redZone : nfState.roadRisk)).forEach(p => {
    const red = riskPointType(p) === 'red_zone';
    const color = red ? '#DC2626' : '#F59E0B';
    const iconClass = red ? 'fa-shield-halved' : 'fa-road-barrier';
    const label = red ? 'ZONA ROJA' : 'RIESGO VIAL';
    const icon = L.divIcon({ className:'custom-pin', html:`<div style="background:${color};width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:white;border:2px solid white;"><i class="fa-solid ${iconClass}"></i></div>`, iconSize:[28,28], iconAnchor:[14,28] });
    L.marker([p.lat,p.lon],{icon}).bindPopup(`<b style="color:${color}">${label}: ${p.title}</b><br>${p.desc || ''}`).addTo(staticLayer);
    L.circle([p.lat,p.lon],{color,weight:1,fillColor:color,fillOpacity:.1,radius:+p.radius || 3000}).addTo(staticLayer);
  });
}
const MEXICO_STATES = ["Aguascalientes","Baja California","Baja California Sur","Campeche","CDMX","Chiapas","Chihuahua","Coahuila","Colima","Durango","Estado de México","Guanajuato","Guerrero","Hidalgo","Jalisco","Michoacán","Morelos","Nayarit","Nuevo León","Oaxaca","Puebla","Querétaro","Quintana Roo","San Luis Potosí","Sinaloa","Sonora","Tabasco","Tamaulipas","Tlaxcala","Veracruz","Yucatán","Zacatecas"];
let lastFilter = '';
function renderStateFilters() {
  const grid = document.getElementById('state-grid');
  if(!grid) return;
  grid.innerHTML = '';
  MEXICO_STATES.forEach(s => {
    const b = document.createElement('button');
    b.className = 'btn-outline';
    b.textContent = s;
    b.style.marginBottom = '0';
    b.onclick = () => applyFilter(s);
    grid.appendChild(b);
  });
}
function applyFilter(keyword) {
  lastFilter = keyword;
  markers.clearLayers();
  alertAreaLayer.clearLayers();
  const filteredAlerts = keyword ? alerts.filter(a => (a.state && a.state.toLowerCase().includes(keyword.toLowerCase())) || a.location.toLowerCase().includes(keyword.toLowerCase()) || a.title.toLowerCase().includes(keyword.toLowerCase())) : alerts;
  filteredAlerts.forEach(a => addMarkerToMap(a));
  document.querySelectorAll('#state-grid button').forEach(btn => btn.style.background = btn.textContent === keyword ? 'var(--accent)' : '');
  document.querySelectorAll('#state-grid button').forEach(btn => btn.style.color = btn.textContent === keyword ? '#fff' : '');
  renderRiskPoints(keyword); }
async function detectModels() { try { const res = await fetch('/api/groq?action=models'); const data = await res.json(); const select = document.getElementById('modelSelect'); const rsel = document.getElementById('reportModelSelect'); const saved = rsel ? rsel.value : ''; select.innerHTML = ''; if(rsel){ rsel.innerHTML=''; const o0=document.createElement('option'); o0.value=''; o0.text='(igual que alertas)'; rsel.appendChild(o0); } const preferred = ['openai/gpt-oss-20b', 'openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'allam-2-7b']; const models = (data.data || []).map(x => (typeof x === 'string' ? x : x.id)); const addOpt = (id, target) => { const o = document.createElement('option'); o.value = id; o.text = id; target.appendChild(o); }; preferred.forEach(p => { if(models.includes(p)) { addOpt(p, select); if(rsel) addOpt(p, rsel); } }); models.forEach(id => { if(!preferred.includes(id)) { addOpt(id, select); if(rsel) addOpt(id, rsel); } }); if(rsel && saved) rsel.value = saved; if(select.options.length === 0) log("Sin modelos disponibles", 'warn'); else { log(`✅ Modelos cargados (${select.options.length}).`, 'success'); saveConfig(); } } catch(e) { log(`Error detección (necesitas servidor)`,'err'); } }
const ROUTE_BUFFER_KM = 8;
function haversineKm(lat1, lon1, lat2, lon2) { const R=6371, dLat=(lat2-lat1)*Math.PI/180, dLon=(lon2-lon1)*Math.PI/180, a=Math.sin(dLat/2)**2+Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)**2; return 2*R*Math.asin(Math.sqrt(a)); }
function pointToSegmentKm(lat, lon, aLat, aLon, bLat, bLon) { const R=6371, toRad=v=>v*Math.PI/180, lat0=(lat+aLat+bLat)/3; const x=toRad(lon)*Math.cos(toRad(lat0))*R, y=toRad(lat)*R; const ax=toRad(aLon)*Math.cos(toRad(lat0))*R, ay=toRad(aLat)*R; const bx=toRad(bLon)*Math.cos(toRad(lat0))*R, by=toRad(bLat)*R; const dx=bx-ax, dy=by-ay; const t=(dx===0&&dy===0)?0:Math.max(0, Math.min(1, ((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy))); return Math.hypot(x-(ax+t*dx), y-(ay+t*dy)); }
function distToPolylineKm(lat, lon, coords) { let best=Infinity; for(let i=0;i<coords.length-1;i++){ const d=pointToSegmentKm(lat, lon, coords[i].lat, coords[i].lng, coords[i+1].lat, coords[i+1].lng); if(d<best) best=d; } return best===Infinity? null : best; }
function recentRouteAlerts() { return alerts.filter(a => hasAlertPoint(a) && !isAlertExpired(a)); }
function updateRouteAlerts(coords) {
  const mbox = document.getElementById('routeModalAlerts');
  if(!mbox) return;
  routeNearAlerts = [];
  const defMsg = '<div style="font-size:12px;color:var(--text-muted);"><i class="fa-solid fa-spinner fa-spin"></i> Analizando entorno...</div>';
  mbox.innerHTML = defMsg;
  if(!coords || !coords.length) { mbox.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">Sin datos de ruta.</div>'; return; }
  recentRouteAlerts().forEach(a => { const d = distToPolylineKm(a.lat, a.lon, coords); if(d !== null && d <= ROUTE_BUFFER_KM) routeNearAlerts.push(Object.assign({}, a, { distKm: d })); });
  routeNearAlerts.sort((x,y) => x.distKm - y.distKm);
  mbox.innerHTML = routeNearAlerts.length
    ? routeNearAlerts.map(a => {
        const color = a.category === 'security' ? '#d93025' : trafficStyle(a.trafico || 'moderado').color;
        return `<div class="route-alert-item" onclick="openAlertDetail(${a.id})"><div class="ra-dot" style="background:${color}"></div><div class="ra-info"><b>${escapeHtml(a.title)}</b><span>${escapeHtml(a.location)} · a ${a.distKm.toFixed(1)} km</span></div></div>`;
      }).join('')
    : `<div style="font-size:12px;color:var(--success);">✅ Sin alertas de las últimas 6 horas en un radio de ${ROUTE_BUFFER_KM} km de la ruta.</div>`;
}
async function applyServerConfig() {
  if(enforceCanonicalOrigin()) return;
  try {
    const res = await fetch('/api/config');
    if(!res.ok) return;
    const cfg = await res.json();
    if(cfg.rss) {
      if(cfg.rss[0]) { const i1 = document.getElementById('rssInputPrimary'); if(!localStorage.getItem('steele_rss1')) i1.value = cfg.rss[0]; }
      if(cfg.rss[1]) { const i2 = document.getElementById('rssInputSecondary'); if(!localStorage.getItem('steele_rss2')) i2.value = cfg.rss[1]; }
    }
    applyTilesConfig(cfg.tiles);
    await initSupabase(cfg.supabase||{});
  } catch(e) {}
}
// Proveedor de mosaicos definido en el servidor (TILES_LIGHT_URL/TILES_DARK_URL en Vercel). Sin ellos se queda OpenStreetMap.
function applyTilesConfig(t) {
  try {
    if(!t||!/^https:\/\//.test(t.light||'')) return;
    const attr=t.attribution?escapeHtml(t.attribution):'';
    [[lightLayer,t.light],[darkLayer,t.dark||t.light]].forEach(([layer,url])=>{
      if(!/^https:\/\//.test(url)) return;
      if(attr&&map.hasLayer(layer)) { try { map.attributionControl.removeAttribution(layer.options.attribution); map.attributionControl.addAttribution(attr); } catch(e) {} }
      if(attr) layer.options.attribution=attr;
      layer.setUrl(url);
    });
  } catch(e) {}
}
async function initSupabase(config) {
  if(!config.url||!config.anonKey||!window.supabase?.createClient) return;
  supabaseClient=window.supabase.createClient(config.url,config.anonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
  const oauthError=oauthReturnError();
  const {data}=await supabaseClient.auth.getSession(); zeroVialUser=data?.session?.user||null; updateAccountButton();
  if(oauthError) {
    cleanOAuthErrorUrl();
    if(!zeroVialUser) {
      const message=oauthError.expired
        ? 'La sesión de Google expiró. Inicia sesión nuevamente.'
        : 'No fue posible completar el inicio de sesión con Google. Intenta nuevamente.';
      landingMessage(message,true);
    }
  }
  if(zeroVialUser) {
    setGuestMode(false);
    await Promise.all([loadUserRole(),loadUserPreferences()]);
    continueAfterAuthentication();
  }
  supabaseClient.auth.onAuthStateChange((event,session)=>{
    zeroVialUser=session?.user||null; updateAccountButton();
    if(zeroVialUser) {
      setGuestMode(false);
      setTimeout(async ()=>{
        await Promise.all([loadUserRole(),loadUserPreferences()]);
        if(event==='SIGNED_IN') continueAfterAuthentication();
      },0);
    } else { zeroVialRole='user'; applyRoleAccess(); }
    if(event==='PASSWORD_RECOVERY') setTimeout(openRecoveryModal,0);
  });
  if(window.location.hash.includes('type=recovery')) setTimeout(openRecoveryModal,0);
  await initCentralAlerts();
}
function centralNumericId(value) {
  let h=2166136261; const text=String(value||'');
  for(let i=0;i<text.length;i++){ h^=text.charCodeAt(i); h=Math.imul(h,16777619); }
  return Math.abs(h>>>0)||1;
}
function centralPrecisionToUi(rawPrecision,status,confidence) {
  if(status==='unlocated' || rawPrecision==='unlocated') return 'sin_punto';
  if(['corrected','verified'].includes(status)) return 'punto';
  const raw=String(rawPrecision||'').toLowerCase();
  if(['exact','toll_reference'].includes(raw)) return 'punto';
  if(['rnc_poste','kilometer_rnc_network','kilometer_rnc','kilometer_rnc_estimated','kilometer_static','kilometer'].includes(raw)) return 'kilometro';
  if(raw==='corridor_reference') return 'tramo';
  if(raw==='road_approximate') return 'carretera';
  if(['municipality_approximate','area_security'].includes(raw)) return 'municipio';
  if(raw==='intersection') return 'punto';
  if(['reference','road'].includes(raw)) return 'carretera';
  if(raw==='zone') return 'zona';
  if(raw==='municipality') return 'municipio';
  if(raw==='state') return 'estado';
  // Compatibilidad con alertas antiguas que aún no tienen location_precision.
  return confidence>=.92?'punto':confidence>=.82?'carretera':confidence>=.68?'tramo':confidence>=.48?'municipio':'estado';
}
function hasAlertPoint(a) {
  return a && a.precision !== 'estado' && a.location_precision !== 'state' && a.lat != null && a.lon != null && Number.isFinite(Number(a.lat)) && Number.isFinite(Number(a.lon)) && isInMexico(Number(a.lat),Number(a.lon));
}
function centralAlertToUi(row,receivedAt=0) {
  const confidence=Number(row.location_confidence)||0;
  const severity=row.severity||'medium';
  // Las alertas anteriores con km se guardaron como "intersection" aunque el
  // proveedor solo devolvió un punto genérico de la autopista.
  const locationPrecision=row.location_precision==='intersection' && row.kilometer != null && row.road ? 'corridor_reference' : row.location_precision;
  const precision=centralPrecisionToUi(locationPrecision,row.location_status,confidence);
  const scheduled=row.event_type==='scheduled_mobilization';
  return {
    scheduled, all_day:scheduled&&row.traffic_status==='allday', scheduled_end:scheduled?scheduledDayEnd(row.event_at):null, severity_level:severity,
    id:centralNumericId(row.id||row.external_id), central_id:row.id, external_id:row.external_id,
    lat:row.latitude == null ? null : Number(row.latitude), lon:row.longitude == null ? null : Number(row.longitude), category:row.category,
    title:row.title, detail:row.detail||row.title, location:row.location_label||[row.road,row.municipality,row.state].filter(Boolean).join(', '),
    state:row.state||'', municipality:row.municipality||'', road:row.road||'', precision, km:row.kilometer ?? null, location_precision:locationPrecision||null,
    location_confidence:confidence, location_provider:'central', road_snapped:false,
    time:new Date(row.event_at), published_at:row.event_at, detected_at:row.created_at||null, received_at:receivedAt,
    event_type:row.event_type||null, traffic_status:row.traffic_status||null,
    trafico:row.category==='road'&&!scheduled
      ? ({flowing:'fluido',restored:'fluido',slow:'moderado',partial:'moderado',blocked:'detenido',closed:'detenido'}[row.traffic_status] || (severity==='critical'?'detenido':severity==='high'?'moderado':'fluido'))
      : null,
    importante:!scheduled&&['critical','high'].includes(severity), source_type:'media', source_name:row.source_name||'',
    source_url:row.source_url||'', verification_status:row.location_status==='verified'?'verified':'automatic', liked:false
  };
}
async function refreshCentralWorkerHealth() {
  if(!supabaseClient) return false;
  const wasHealthy=centralWorkerHealthy;
  const {data,error}=await supabaseClient.from('worker_status').select('status,last_success_at,last_started_at,last_error,last_stats,updated_at').eq('id','main').maybeSingle();
  if(error||!data) { centralWorkerHealthy=false; centralWorkerState='unavailable'; updateCentralStatus(); return false; }
  centralWorkerState=data.status||'unknown';
  centralWorkerLastSuccess=data.last_success_at||null;
  centralWorkerStats=data.last_stats||{};
  centralWorkerHealthy=data.status==='healthy'&&(Date.now()-new Date(data.last_success_at).getTime()<10*60*1000);
  updateCentralStatus();
  if(centralWorkerHealthy&&feedInterval) {
    stopSystem(); setLiveStatus(true); log('✅ Worker central activo. Monitoreo del navegador detenido.', 'success');
  } else if(wasHealthy&&!centralWorkerHealthy&&sessionStorage.getItem('steele_entered')==='1'&&!feedInterval) {
    log('⚠️ Worker central sin señal reciente. Activando respaldo temporal.', 'warn'); startHybridSystem();
  }
  return centralWorkerHealthy;
}
function updateCentralStatus() {
  const el=document.getElementById('ub-status'); if(!el) return;
  const age=centralWorkerLastSuccess ? Math.max(0,Math.round((Date.now()-new Date(centralWorkerLastSuccess).getTime())/60000)) : null;
  if(centralWorkerHealthy) {
    el.innerHTML=`<span class="dot-live"></span> Monitoreo activo${age===null?'':` · actualizado hace ${age<1?'menos de 1':age} min`}`;
    el.classList.remove('off');
  } else if(centralWorkerState==='running') {
    el.innerHTML='<i class="fa-solid fa-circle-notch fa-spin"></i> Actualizando fuentes…'; el.classList.remove('off');
  } else {
    el.innerHTML='<i class="fa-solid fa-triangle-exclamation"></i> Sin sincronización reciente'; el.classList.add('off');
  }
}
function alertMatchWords(value) {
  const ignored=new Set(['para','por','con','del','las','los','una','uno','que','esta','este','desde','hacia','sobre','carretera','autopista','alerta']);
  return new Set(normAcc(value).split(' ').filter(word=>word.length>3&&!ignored.has(word)));
}
function alertWordOverlap(left,right) {
  const a=alertMatchWords(left),b=alertMatchWords(right);
  if(!a.size||!b.size) return 0;
  let shared=0; a.forEach(word=>{ if(b.has(word)) shared++; });
  return shared/Math.min(a.size,b.size);
}
function alertsLikelySame(local,central) {
  if(local.central_id||local.category!==central.category) return false;
  if(local.external_id&&central.external_id&&local.external_id===central.external_id) return true;
  const localUrl=String(local.source_url||'').trim();
  const centralUrl=String(central.source_url||'').trim();
  if(localUrl&&centralUrl&&localUrl===centralUrl) return true;
  const localTime=new Date(local.time).getTime(),centralTime=new Date(central.time).getTime();
  if(!Number.isFinite(localTime)||!Number.isFinite(centralTime)||Math.abs(localTime-centralTime)>6*3600*1000) return false;
  const titleScore=alertWordOverlap(`${local.title} ${local.detail||''}`,`${central.title} ${central.detail||''}`);
  const locationScore=alertWordOverlap(`${local.location||''} ${local.state||''}`,`${central.location||''} ${central.state||''}`);
  const sameSource=normAcc(local.source_name)===normAcc(central.source_name);
  return titleScore>=.5||(sameSource&&titleScore>=.35&&locationScore>=.3);
}
const CENTRAL_ALERT_FIELDS='id,external_id,title,detail,category,severity,state,municipality,road,kilometer,location_label,latitude,longitude,location_confidence,location_precision,location_status,event_type,traffic_status,source_name,source_url,event_at,created_at';
async function fetchCentralAlertRows(since,maxRows=500) {
  if(!supabaseClient) return [];
  const rows=[];
  const pageSize=Math.min(1000,maxRows);
  for(let from=0;from<maxRows;from+=pageSize) {
    const to=Math.min(from+pageSize,maxRows)-1;
    const {data,error}=await supabaseClient.from('alerts').select(CENTRAL_ALERT_FIELDS).gte('event_at',since).order('event_at',{ascending:false}).range(from,to);
    if(error||!Array.isArray(data)) break;
    rows.push(...data);
    if(data.length<pageSize) break;
  }
  return rows;
}
async function ensureHistoricalAlerts(force=false) {
  if(!supabaseClient) return alerts;
  if(!force && historicalAlerts.length && Date.now()-historicalLoadedAt<30*60*1000) return historicalAlerts;
  if(historicalLoadPromise) return historicalLoadPromise;
  historicalLoadPromise=(async()=>{
    try {
      const since=new Date(Date.now()-HISTORY_DAYS*24*3600*1000).toISOString();
      const rows=await fetchCentralAlertRows(since,HISTORY_MAX_ROWS);
      if(rows.length) {
        historicalAlerts=rows.map(row=>centralAlertToUi(row,0));
        historicalLoadedAt=Date.now();
      }
    } catch(e) {}
    return historicalAlerts.length?historicalAlerts:alerts;
  })().finally(()=>{ historicalLoadPromise=null; });
  return historicalLoadPromise;
}
function reportSourceAlerts() {
  if(!historicalAlerts.length) return alerts;
  const historicalIds=new Set(historicalAlerts.map(a=>a.central_id).filter(Boolean));
  const liveCentral=alerts.filter(a=>a.central_id&&!historicalIds.has(a.central_id));
  const local=alerts.filter(a=>!a.central_id);
  return [...historicalAlerts,...liveCentral,...local];
}
function findAlertById(id) {
  return alerts.find(a=>a.id===id) || historicalAlerts.find(a=>a.id===id) || null;
}
async function loadCentralAlerts() {
  if(!supabaseClient) return;
  const since=new Date(Date.now()-24*3600*1000).toISOString();
  const data=await fetchCentralAlertRows(since,500);
  if(!data.length) return;
  const previous=new Map(alerts.filter(a=>a.central_id).map(a=>[a.central_id,Number(a.received_at)||0]));
  const central=data.map(row=>centralAlertToUi(row,previous.get(row.id)||0));
  const local=alerts.filter(a=>!a.central_id && !unsafeLegacyHybridLocation(a));
  const remainingLocal=[...local];
  const mergedCentral=central.map(current=>{
    const matchIndex=remainingLocal.findIndex(candidate=>alertsLikelySame(candidate,current));
    if(matchIndex<0) return current;
    const matched=remainingLocal.splice(matchIndex,1)[0];
    return {...current,liked:!!matched.liked,sync_pending:false};
  });
  remainingLocal.forEach(alert=>{
    if(alert.source_type!=='media') return;
    const since=Number(alert.sync_since||new Date(alert.time).getTime()||0);
    const age=Date.now()-since;
    if(age>=0&&age<=60*60*1000) {
      alert.sync_pending=true;
      if(!alert.sync_since) alert.sync_since=since||Date.now();
    } else {
      alert.sync_pending=false;
      alert.verification_status=alert.verification_status||'verified';
    }
  });
  alerts=[...remainingLocal,...mergedCentral];
  persistAlerts(); updateLists(); rebuildU();
}
async function initCentralAlerts() {
  await Promise.all([refreshCentralWorkerHealth(),loadCentralAlerts()]);
  // El histórico de 90 días se carga aparte para no descargarlo cada minuto.
  // Se usa en reportes, Centro de Alertas y Radar Vial.
  setTimeout(()=>{ ensureHistoricalAlerts().catch(()=>{}); },1200);
  // Polling robusto: evita depender de Realtime/WebSocket para el mapa público.
  // Las alertas centrales se refrescan cada minuto aunque Realtime esté caído,
  // bloqueado por red corporativa o deshabilitado en Supabase.
  if(!centralAlertsTimer) centralAlertsTimer=setInterval(()=>{ refreshCentralWorkerHealth(); loadCentralAlerts(); },60000);
}
function applyRoleAccess() {
  const authorized=['operator','admin'].includes(zeroVialRole);
  document.body.classList.toggle('operator-authorized',authorized);
  if(!authorized&&document.body.classList.contains('operator-mode')) enterPlatform('user');
}
async function loadUserRole() {
  zeroVialRole='user';
  if(supabaseClient&&zeroVialUser) {
    const {data}=await supabaseClient.from('profiles').select('role').eq('id',zeroVialUser.id).maybeSingle();
    if(data&&['user','operator','admin'].includes(data.role)) zeroVialRole=data.role;
  }
  applyRoleAccess();
}
function updateAccountButton() {
  const button=document.getElementById('account-button'); if(!button) return;
  const label=button.querySelector('span'); if(label) { label.textContent=zeroVialUser?(zeroVialUser.email||'Mi cuenta'):'Iniciar sesión'; button.setAttribute('aria-label', label.textContent || 'Cuenta'); }
  const prefs=document.getElementById('auth-preferences'); if(prefs) prefs.style.display=zeroVialUser?'block':'none';
}
function setAuthMode(mode) {
  authMode=mode==='register'?'register':'login';
  document.getElementById('auth-login-tab')?.classList.toggle('active',authMode==='login');
  document.getElementById('auth-register-tab')?.classList.toggle('active',authMode==='register');
  const button=document.getElementById('auth-submit'); if(button) button.innerHTML=authMode==='login'?'<i class="fa-solid fa-right-to-bracket"></i> Iniciar sesión':'<i class="fa-solid fa-user-plus"></i> Crear cuenta';
  const consent=document.getElementById('auth-consent-row'); if(consent) consent.style.display=authMode==='register'?'flex':'none';
  const forgot=document.getElementById('auth-forgot'); if(forgot) forgot.style.display=authMode==='login'?'block':'none';
}
function authErrorSpanish(error) {
  const message=String(error?.message||error||'').toLowerCase();
  if(message.includes('invalid login credentials')) return 'El correo o la contraseña no son correctos.';
  if(message.includes('email not confirmed')) return 'Confirma tu correo antes de iniciar sesión.';
  if(message.includes('email rate limit exceeded')||message.includes('rate limit')) return 'Se alcanzó el límite temporal de correos. Espera una hora antes de intentarlo nuevamente.';
  if(message.includes('user already registered')) return 'Ese correo ya tiene una cuenta. Inicia sesión o recupera tu contraseña.';
  if(message.includes('password')) return 'La contraseña no cumple los requisitos de seguridad.';
  return error?.message||'No fue posible completar la solicitud.';
}
function authMessage(message,error=false) {
  const box=document.getElementById('auth-message'); if(!box) return; box.style.display='block'; box.style.color=error?'var(--danger)':'var(--success)'; box.textContent=message;
}
function landingMessage(message,error=false) {
  const box=document.getElementById('landing-message'); if(!box) return;
  box.style.display='block'; box.style.color=error?'#FF9E9E':'#8BE3B7'; box.textContent=message;
}
function setLandingAuthMode(mode) {
  landingAuthMode=mode==='register'?'register':'login';
  const login=document.getElementById('landing-login-tab'),register=document.getElementById('landing-register-tab');
  login?.classList.toggle('active',landingAuthMode==='login');
  register?.classList.toggle('active',landingAuthMode==='register');
  login?.setAttribute('aria-selected',landingAuthMode==='login'?'true':'false');
  register?.setAttribute('aria-selected',landingAuthMode==='register'?'true':'false');
  const consent=document.getElementById('landing-consent-row'); if(consent) consent.style.display=landingAuthMode==='register'?'flex':'none';
  const recovery=document.getElementById('landing-recovery'); if(recovery) recovery.style.display=landingAuthMode==='login'?'block':'none';
  const password=document.getElementById('landing-password'); if(password) password.autocomplete=landingAuthMode==='login'?'current-password':'new-password';
  const submit=document.getElementById('landing-submit');
  if(submit) submit.innerHTML=landingAuthMode==='login'?'<i class="fa-solid fa-right-to-bracket"></i> Iniciar sesión':'<i class="fa-solid fa-user-plus"></i> Crear cuenta';
}
function toggleLandingPassword() {
  const input=document.getElementById('landing-password'),button=document.querySelector('.landing-password-toggle');
  if(!input||!button) return;
  const visible=input.type==='text'; input.type=visible?'password':'text';
  button.setAttribute('aria-label',visible?'Mostrar contraseña':'Ocultar contraseña');
  button.setAttribute('aria-pressed',visible?'false':'true');
  button.innerHTML=`<i class="fa-solid ${visible?'fa-eye':'fa-eye-slash'}"></i>`;
}
function setGuestMode(on) {
  zeroVialGuest=!!on;
  document.body.classList.toggle('guest-mode',zeroVialGuest);
  if(zeroVialGuest) sessionStorage.setItem('zero_vial_guest','1'); else sessionStorage.removeItem('zero_vial_guest');
}
async function landingAuth(requestedMode) {
  const mode=requestedMode==='register'||requestedMode==='login'?requestedMode:landingAuthMode;
  if(!supabaseClient) return landingMessage('La conexión está iniciando. Espera unos segundos e inténtalo nuevamente.',true);
  const email=document.getElementById('landing-email').value.trim().toLowerCase();
  const password=document.getElementById('landing-password').value;
  if(!email||!email.includes('@')||password.length<6) return landingMessage('Ingresa un correo válido y una contraseña de al menos 6 caracteres.',true);
  if(mode==='register'&&!document.getElementById('landing-consent')?.checked) return landingMessage('Acepta los Términos y el Aviso de Privacidad para crear tu cuenta.',true);
  landingMessage(mode==='register'?'Creando tu cuenta…':'Iniciando sesión…');
  const submit=document.getElementById('landing-submit'); if(submit) submit.disabled=true;
  const result=mode==='register'
    ? await supabaseClient.auth.signUp({email,password,options:{emailRedirectTo:ZERO_VIAL_CANONICAL_ORIGIN+'/'}})
    : await supabaseClient.auth.signInWithPassword({email,password});
  if(submit) submit.disabled=false;
  if(result.error) return landingMessage(authErrorSpanish(result.error),true);
  if(mode==='register'&&!result.data.session) return landingMessage('Cuenta creada. Revisa tu correo para confirmarla y después inicia sesión.');
  zeroVialUser=result.data.user; setGuestMode(false); updateAccountButton();
  await Promise.all([loadUserRole(),loadUserPreferences()]);
  continueAfterAuthentication();
}
async function enterAsGuest() {
  setGuestMode(true);
  await loadUserPreferences();
  continueAfterAuthentication();
}
async function requestLandingRecovery() {
  const email=document.getElementById('landing-email').value.trim().toLowerCase();
  await requestPasswordRecovery(email,landingMessage);
}
function openAuthModal() {
  openModal('auth-modal');
  // Con sesión iniciada solo se muestra la cuenta (sin casillas vacías de correo/contraseña).
  const modal=document.getElementById('auth-modal'); if(modal) modal.classList.toggle('logged',!!zeroVialUser);
  const accBox=document.getElementById('auth-account');
  if(accBox) {
    accBox.style.display=zeroVialUser?'flex':'none';
    if(zeroVialUser) {
      document.getElementById('auth-account-email').textContent=zeroVialUser.email||'Cuenta Zero Vial';
      const roles={admin:'Administrador',operator:'Operador',user:'Usuario'};
      document.getElementById('auth-account-role').textContent=roles[zeroVialRole]||'Usuario';
    }
  }
  document.getElementById('auth-logout').style.display=zeroVialUser?'block':'none';
  document.getElementById('auth-submit').style.display=zeroVialUser?'none':'block';
  document.getElementById('auth-forgot').style.display=!zeroVialUser&&authMode==='login'?'block':'none';
  document.getElementById('auth-message').style.display='none';
  if(!supabaseClient) authMessage('La conexión con Supabase está preparada, pero falta configurar la clave pública en Vercel.',true);
}
async function signInWithGoogle() {
  if(!supabaseClient) return authMessage('Supabase todavía no está configurado en Vercel.',true);
  authMessage('Abriendo inicio de sesión con Google…');
  const { error } = await supabaseClient.auth.signInWithOAuth({
    provider:'google',
    options:{ redirectTo: ZERO_VIAL_CANONICAL_ORIGIN + '/' }
  });
  if(error) authMessage(authErrorSpanish(error),true);
}
async function submitAuth() {
  if(!supabaseClient) return authMessage('Supabase todavía no está configurado en Vercel.',true);
  const email=document.getElementById('auth-email').value.trim(),password=document.getElementById('auth-password').value;
  if(!email||password.length<6) return authMessage('Ingresa un correo válido y una contraseña de al menos 6 caracteres.',true);
  if(authMode==='register'&&!document.getElementById('auth-consent')?.checked) return authMessage('Acepta los Términos y el Aviso de Privacidad para crear tu cuenta.',true);
  const result=authMode==='register'
    ? await supabaseClient.auth.signUp({email,password,options:{emailRedirectTo:window.location.origin+'/'}})
    : await supabaseClient.auth.signInWithPassword({email,password});
  if(result.error) return authMessage(authErrorSpanish(result.error),true);
  if(authMode==='register'&&!result.data.session) return authMessage('Cuenta creada. Revisa tu correo para confirmarla.');
  zeroVialUser=result.data.user; setGuestMode(false); updateAccountButton(); authMessage('Sesión iniciada correctamente.');
  await Promise.all([loadUserRole(),loadUserPreferences()]);
  closeModal('auth-modal');
  continueAfterAuthentication();
}
async function logoutZeroVial() { if(supabaseClient) await supabaseClient.auth.signOut(); zeroVialUser=null; zeroVialRole='user'; setGuestMode(false); applyRoleAccess(); updateAccountButton(); closeModal('auth-modal'); sessionStorage.removeItem('steele_entered'); const landing=document.getElementById('landing'); if(landing) landing.style.display='flex'; }
async function requestPasswordRecovery(emailOverride='',messageFn=authMessage) {
  if(!supabaseClient) return messageFn('Supabase todavía no está configurado.',true);
  const email=(emailOverride||document.getElementById('auth-email').value).trim().toLowerCase();
  if(!email||!email.includes('@')) return messageFn('Escribe primero el correo de tu cuenta.',true);
  const last=Number(localStorage.getItem('zero_vial_recovery_sent')||0);
  const remaining=Math.ceil((60000-(Date.now()-last))/1000);
  if(remaining>0) return messageFn('Espera '+remaining+' segundos antes de solicitar otro correo.',true);
  const button=document.getElementById('auth-forgot'); button.disabled=true; button.textContent='Enviando…';
  localStorage.setItem('zero_vial_recovery_sent',String(Date.now()));
  const {error}=await supabaseClient.auth.resetPasswordForEmail(email,{redirectTo:ZERO_VIAL_CANONICAL_ORIGIN+'/'});
  button.disabled=false; button.textContent='¿Olvidaste tu contraseña?';
  if(error) return messageFn(authErrorSpanish(error),true);
  messageFn('Te enviamos un enlace. Revisa también spam y promociones.');
}
function recoveryMessage(message,error=false) {
  const box=document.getElementById('recovery-message'); if(!box) return;
  box.style.display='block'; box.style.color=error?'var(--danger)':'var(--success)'; box.textContent=message;
}
function openRecoveryModal() {
  closeModal('auth-modal');
  const landing=document.getElementById('landing'); if(landing) landing.style.display='none';
  const box=document.getElementById('recovery-message'); if(box) box.style.display='none';
  openModal('recovery-modal');
}
function cancelPasswordRecovery() {
  closeModal('recovery-modal');
  const landing=document.getElementById('landing'); if(landing) landing.style.display='flex';
}
async function completePasswordRecovery() {
  if(!supabaseClient) return recoveryMessage('No se pudo conectar con Supabase.',true);
  const password=document.getElementById('recovery-password').value;
  const confirm=document.getElementById('recovery-confirm').value;
  if(password.length<8) return recoveryMessage('La contraseña debe tener al menos 8 caracteres.',true);
  if(password!==confirm) return recoveryMessage('Las contraseñas no coinciden.',true);
  const button=document.getElementById('recovery-submit'); button.disabled=true; button.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> Guardando…';
  const {error}=await supabaseClient.auth.updateUser({password});
  button.disabled=false; button.innerHTML='<i class="fa-solid fa-lock"></i> Guardar nueva contraseña';
  if(error) return recoveryMessage(authErrorSpanish(error),true);
  history.replaceState(null,'',window.location.pathname+window.location.search);
  recoveryMessage('Contraseña actualizada. Ya puedes continuar con tu cuenta.');
  setGuestMode(false);
  setTimeout(()=>{ closeModal('recovery-modal'); updateAccountButton(); continueAfterAuthentication(); },1400);
}
function prefMessage(message,error=false) {
  const box=document.getElementById('pref-message'); if(!box) return;
  box.style.display='block'; box.style.color=error?'var(--danger)':'var(--success)'; box.textContent=message;
}
function preferenceSeverityFloor(severities) {
  const order=['low','medium','high','critical'];
  const selected=order.filter(x=>(severities||[]).includes(x));
  return selected.length?selected[0]:'medium';
}
function fillPreferenceStates() {
  const select=document.getElementById('pref-state'); if(!select||select.options.length>1) return;
  MEXICO_STATES.forEach(state=>{ const option=document.createElement('option'); option.value=state; option.textContent=state; select.appendChild(option); });
}
function renderPreferencesForm() {
  fillPreferenceStates();
  const p=userPreferences;
  document.getElementById('pref-road').checked=p.categories.includes('road');
  document.getElementById('pref-security').checked=p.categories.includes('security');
  document.getElementById('pref-blockages').checked=!!p.blockages_only;
  document.getElementById('pref-time').value=String(p.time_window_hours||3);
  document.getElementById('pref-severity').value=preferenceSeverityFloor(p.severities);
  document.getElementById('pref-state').value=p.states?.[0]||'';
  document.getElementById('pref-radius').value=String(p.radius_km||50);
  document.getElementById('pref-start-view').value=getStartMode();
}
function applyUserPreferences() {
  const p=userPreferences;
  nfState.road=p.categories.includes('road'); nfState.security=p.categories.includes('security'); nfState.blockagesOnly=!!p.blockages_only;
  uState=p.states?.[0]||''; uRange=Number(p.time_window_hours)||3;
  const checks=document.querySelectorAll('.pl-filters input[type="checkbox"]:not(:disabled)');
  if(checks[0]) checks[0].checked=nfState.road; if(checks[1]) checks[1].checked=nfState.security;
  const blockage=document.getElementById('nf-blockages'); if(blockage) blockage.checked=nfState.blockagesOnly;
  const state=document.getElementById('lp-state'); if(state) state.value=uState;
  const range=document.getElementById('lp-range'); if(range) range.value=String(uRange);
  mirrorFiltersToControls();
  rebuildU();
}
async function loadUserPreferences() {
  const local=localStorage.getItem('zero_vial_preferences');
  if(local) { try { userPreferences={...userPreferences,...JSON.parse(local)}; } catch(e) {} }
  if(supabaseClient&&zeroVialUser) {
    const {data,error}=await supabaseClient.from('alert_preferences').select('*').eq('user_id',zeroVialUser.id).maybeSingle();
    if(data&&!error) userPreferences={...userPreferences,...data};
  }
  localStorage.setItem('zero_vial_preferences',JSON.stringify(userPreferences));
  applyUserPreferences();
}
function openPreferences() {
  if(!zeroVialUser) { closeModal('auth-modal'); openAuthModal(); return authMessage('Inicia sesión para guardar tus preferencias.',true); }
  closeModal('auth-modal'); renderPreferencesForm();
  document.getElementById('pref-message').style.display='none';
  openModal('preferences-modal');
}
async function saveUserPreferences() {
  const categories=[]; if(document.getElementById('pref-road').checked) categories.push('road'); if(document.getElementById('pref-security').checked) categories.push('security');
  if(!categories.length) return prefMessage('Selecciona al menos un tipo de alerta.',true);
  const floor=document.getElementById('pref-severity').value, order=['low','medium','high','critical'];
  userPreferences={
    ...userPreferences, categories, severities:order.slice(order.indexOf(floor)),
    states:document.getElementById('pref-state').value?[document.getElementById('pref-state').value]:[],
    radius_km:Number(document.getElementById('pref-radius').value)||50,
    time_window_hours:Number(document.getElementById('pref-time').value)||3,
    blockages_only:document.getElementById('pref-blockages').checked, push_enabled:false
  };
  setStartMode(document.getElementById('pref-start-view').value);
  localStorage.setItem('zero_vial_preferences',JSON.stringify(userPreferences));
  applyUserPreferences();
  if(!supabaseClient||!zeroVialUser) return prefMessage('Preferencias guardadas en este dispositivo.');
  const payload={user_id:zeroVialUser.id,categories:userPreferences.categories,severities:userPreferences.severities,states:userPreferences.states,radius_km:userPreferences.radius_km,time_window_hours:userPreferences.time_window_hours,blockages_only:userPreferences.blockages_only,push_enabled:false,updated_at:new Date().toISOString()};
  const {error}=await supabaseClient.from('alert_preferences').upsert(payload,{onConflict:'user_id'});
  if(error) return prefMessage('Se guardaron en el dispositivo, pero Supabase respondió: '+error.message,true);
  prefMessage('Preferencias guardadas y sincronizadas.');
}
// Deep-link compartible: /?alert=<external_id | id>. Se lee una sola vez al cargar.
let ZV_SHARED_ALERT = '';
let ZV_FROM_SHARED_LINK = false; // sigue en true aunque ZV_SHARED_ALERT se limpie al abrir la alerta
try { ZV_SHARED_ALERT = String(new URLSearchParams(window.location.search).get('alert') || '').trim().slice(0, 200); ZV_FROM_SHARED_LINK = !!ZV_SHARED_ALERT; } catch(e) {}
function closeGuestBanner() {
  document.body.classList.add('guest-banner-closed');
  try { sessionStorage.setItem('zero_vial_guest_banner_closed','1'); } catch(e) {}
}
try { if(sessionStorage.getItem('zero_vial_guest_banner_closed')==='1') document.body.classList.add('guest-banner-closed'); } catch(e) {}
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function openSharedAlertFromUrl() {
  const ref=ZV_SHARED_ALERT; if(!ref) return;
  ZV_SHARED_ALERT='';
  try { history.replaceState(null,'',window.location.pathname+window.location.hash); } catch(e) {}
  const match=list=>(list||[]).find(x=>x&&(x.external_id===ref||x.central_id===ref||String(x.id)===ref));
  let a=match(alerts)||match(historicalAlerts);
  if(!a) { try { await ensureHistoricalAlerts(); } catch(e) {} a=match(historicalAlerts); }
  if(!a&&supabaseClient) {
    try {
      let q=supabaseClient.from('alerts').select(CENTRAL_ALERT_FIELDS);
      q=UUID_RE.test(ref)?q.or(`external_id.eq.${ref},id.eq.${ref}`):q.eq('external_id',ref);
      const {data}=await q.limit(1);
      if(Array.isArray(data)&&data[0]) { a=centralAlertToUi(data[0],0); historicalAlerts=[...historicalAlerts,a]; }
    } catch(e) {}
  }
  if(!a) return;
  // Si el filtro de tiempo por defecto ocultaría el pin de la alerta compartida, se amplía.
  const ageH=(Date.now()-new Date(a.time).getTime())/3600000;
  if(uRange>0&&isFinite(ageH)&&ageH>uRange&&!isScheduledActive(a)) setRange(ageH<=24?24:0);
  if(hasAlertPoint(a)) showCenterAlertOnMap(a.id);
  else setAppView('ahora');
  openAlertDetail(a.id);
}
async function autoBoot() {
  // Se evalúa antes de que Supabase limpie la URL.
  const recoveryFlow=/type=recovery/.test(window.location.hash+window.location.search);
  const oauthPending=!!oauthReturnError();
  await applyServerConfig();
  const landing=document.getElementById('landing');
  const alreadyIn=!!zeroVialUser||sessionStorage.getItem('steele_entered')==='1';
  if(recoveryFlow||oauthPending) { if(!alreadyIn&&landing) landing.style.display='flex'; }
  else if(!alreadyIn) { try { await enterAsGuest(); } catch(e) { if(landing) landing.style.display='flex'; } }
  await openSharedAlertFromUrl();
}
const onboardingSteps=[
  {icon:'house',title:'Empieza por Ahora',copy:'Revisa el estado del país, las alertas más relevantes y la confianza de cada ubicación. El mapa queda a un toque.'},
  {icon:'triangle-exclamation',title:'Revisa las alertas',copy:'Abre cada alerta para ver su fuente, antigüedad y nivel de precisión de la ubicación.'},
  {icon:'filter',title:'Ajusta los filtros',copy:'Elige estado, periodo, categoría o sólo bloqueos para concentrarte en lo que necesitas.'},
  {icon:'sliders',title:'Personaliza después',copy:'Guarda tus preferencias al iniciar sesión para recuperarlas en cualquier dispositivo.'}
];
let onboardingStep=0;
function currentOnboardingSteps() {
  if(getStartMode() !== 'analysis') return onboardingSteps;
  const steps=onboardingSteps.slice();
  steps[0]={icon:'map-location-dot',title:'Empieza por el mapa',copy:'Revisa las alertas sobre el territorio y usa el radar para comparar periodos, estados y tipos de incidencia.'};
  return steps;
}
function startModeStorageKey() {
  return zeroVialUser?.id ? `zero_vial_start_mode_${zeroVialUser.id}` : 'zero_vial_start_mode';
}
function getStartMode() {
  return localStorage.getItem(startModeStorageKey()) === 'analysis' ? 'analysis' : 'traveler';
}
function setStartMode(value) {
  localStorage.setItem(startModeStorageKey(), value === 'analysis' ? 'analysis' : 'traveler');
}
function continueAfterAuthentication() {
  try { Object.keys(localStorage).filter(k=>k.startsWith('zero_vial_audience')).forEach(k=>localStorage.removeItem(k)); } catch(e) {}
  if(zeroVialUser?.id && !localStorage.getItem(startModeStorageKey())) {
    const guestMode=localStorage.getItem('zero_vial_start_mode');
    if(guestMode) localStorage.setItem(startModeStorageKey(), guestMode);
  }
  const landing=document.getElementById('landing'); if(landing) landing.style.display='none';
  enterPlatform('user');
}
function renderOnboarding() {
  const steps=currentOnboardingSteps();
  const step=steps[onboardingStep];
  document.getElementById('onboarding-icon').innerHTML=`<i class="fa-solid fa-${step.icon}"></i>`;
  document.getElementById('onboarding-title').textContent=step.title;
  document.getElementById('onboarding-copy').textContent=step.copy;
  document.getElementById('onboarding-progress').innerHTML=steps.map((_,i)=>`<span class="${i<=onboardingStep?'active':''}"></span>`).join('');
  document.getElementById('onboarding-back').style.visibility=onboardingStep?'visible':'hidden';
  document.getElementById('onboarding-next').textContent=onboardingStep===steps.length-1?'Terminar':'Siguiente';
}
function maybeStartOnboarding() {
  if(ZV_FROM_SHARED_LINK) return; // no tapar una alerta compartida
  if(localStorage.getItem('zero_vial_onboarding_done')) return;
  onboardingStep=0; renderOnboarding(); document.getElementById('onboarding')?.classList.add('open');
}
function moveOnboarding(direction) {
  const steps=currentOnboardingSteps();
  if(direction>0&&onboardingStep===steps.length-1) return finishOnboarding();
  onboardingStep=Math.max(0,Math.min(steps.length-1,onboardingStep+direction)); renderOnboarding();
}
function finishOnboarding() {
  localStorage.setItem('zero_vial_onboarding_done','1'); document.getElementById('onboarding')?.classList.remove('open');
}
function enterPlatform(mode='user') {
  const operator = mode === 'operator' && ['operator','admin'].includes(zeroVialRole);
  const l = document.getElementById('landing'); if(l) l.style.display = 'none';
  sessionStorage.setItem('steele_entered', '1');
  localStorage.setItem('nv_mode', operator ? 'operator' : 'user');
  document.body.classList.toggle('user-mode', !operator);
  document.body.classList.toggle('operator-mode', operator);
  const startMode = getStartMode();
  if(operator) setAppView('map');
  else {
    setAppView(startMode === 'analysis' ? 'map' : 'ahora');
    if(startMode === 'analysis') { document.body.classList.remove('right-rail'); switchPR('ris'); }
  }
  map.invalidateSize();
  if(!operator) { uxResponsive(); rebuildU(); }
  setTimeout(maybeStartOnboarding,350);
  requestNotifPerm();
  if(!feedInterval&&!centralWorkerHealthy) { if(!document.getElementById('modelSelect').value) detectModels(); startHybridSystem(); }
  else if(centralWorkerHealthy) setLiveStatus(true);
}
function setLiveStatus(on) { if(on&&centralWorkerLastSuccess) return updateCentralStatus(); const el=document.getElementById('ub-status'); if(!el) return; el.innerHTML = on ? '<span class="dot-live"></span> Monitoreo activo' : '<i class="fa-solid fa-pause"></i> Monitoreo detenido'; el.classList.toggle('off', !on); }
function toggleOperator() {
  if(!['operator','admin'].includes(zeroVialRole)) {
    document.body.classList.add('user-mode'); document.body.classList.remove('operator-mode');
    setAppView('ahora');
    return trafficMessage('El Centro de Operaciones requiere una cuenta autorizada.');
  }
  const isUser = document.body.classList.toggle('user-mode');
  document.body.classList.toggle('operator-mode', !isUser);
  localStorage.setItem('nv_mode', isUser ? 'user' : 'operator');
  setAppView(isUser ? 'ahora' : 'map');
  map.invalidateSize();
  if(isUser) { uxResponsive(); rebuildU(); }
  else { try { loadLocationCorrections(); } catch(e) {} }
}

// === RELOJ + HOY NO CIRCULA ===
function pad2(n) { return (n < 10 ? '0' : '') + n; }
let lastHncDay = -1;
const HNC_WEEK = [
  ['Lunes', 'Amarillo', '5 y 6', '#F4D03F'],
  ['Martes', 'Rosa', '7 y 8', '#E91E63'],
  ['Miércoles', 'Rojo', '3 y 4', '#D32F2F'],
  ['Jueves', 'Verde', '1 y 2', '#2E7D32'],
  ['Viernes', 'Azul', '9 y 0', '#1976D2']
];
const HNC_DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
function hncToday() {
  const d = new Date().getDay();
  if(d >= 1 && d <= 5) return { state: 'restricted', row: HNC_WEEK[d - 1] };
  if(d === 6) return { state: 'digito', row: null };
  return { state: 'free', row: null };
}
function renderHoyNoCircula() {
  const el = document.getElementById('circula'), msg = document.getElementById('circula-msg'), dot = document.getElementById('circula-dot');
  if(!el || !msg) return;
  const h = hncToday();
  if(h.state === 'restricted') {
    if(dot) dot.style.background = h.row[3];
    msg.innerHTML = 'Hoy no circula: engomado ' + h.row[1] + ' (placas ' + h.row[2] + ')';
    el.className = 'no';
  } else if(h.state === 'digito') {
    if(dot) dot.style.background = '#6B7280';
    msg.textContent = 'Sábado: verifica tu dígito';
    el.className = 'no';
  } else {
    if(dot) dot.style.background = '#10B981';
    msg.textContent = 'Sin restricción hoy';
    el.className = 'ok';
  }
}
function renderHncWeek() {
  const box = document.getElementById('hnc-week'); if(!box) return;
  const d = new Date().getDay();
  let html = '';
  HNC_WEEK.forEach((r, i) => {
    html += `<div class="hnc-row ${(d - 1) === i ? 'today' : ''}"><span class="w-ico-dot" style="background:${r[3]};"></span><span class="d">${r[0]}</span><span class="g">engomado ${r[1]}</span><span class="p">placas ${r[2]}</span></div>`;
  });
  html += `<div class="hnc-row off ${d === 0 || d === 6 ? 'today' : ''}"><span class="w-ico-dot" style="background:#6B7280;"></span><span class="d">Sáb y dom</span><span class="g">no aplica</span><span class="p">hologramas</span></div>`;
  box.innerHTML = html;
}
function openHncModal() {
  const h = hncToday();
  const main = document.getElementById('hnc-main');
  if(h.state === 'restricted') {
    const r = h.row;
    main.innerHTML = `Hoy <b>${r[0]}</b> no circulan los vehículos con engomado <b>${r[1]}</b>, terminación de placas <b>${r[2]}</b> y <b>hologramas 1 y 2</b>.`;
  } else if(h.state === 'digito') {
    main.innerHTML = `Sábado: verifica tu dígito. La restricción por holograma 1 y 2 <b>no aplica los fines de semana</b>; revisa los programas especiales.`;
  } else {
    main.innerHTML = `Domingo: <b>sin restricción</b>. La restricción por holograma 1 y 2 solo aplica en días hábiles.`;
  }
  document.getElementById('hnc-day').textContent = HNC_DIAS[new Date().getDay()] + ' ' + new Date().toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });
  renderHncWeek();
  openModal('hnc-modal');
}
function closeHncModal() { closeModal('hnc-modal'); }
function hncNextStart() {
  const n = new Date();
  for(let i = 0; i < 8; i++) {
    const d = new Date(n); d.setDate(n.getDate() + i);
    const dow = d.getDay();
    if(dow >= 1 && dow <= 5) { const s = new Date(d); s.setHours(5, 0, 0, 0); if(s.getTime() > n.getTime()) return s; }
  }
  return null;
}
function hncWindowEnd() {
  const n = new Date(); const dow = n.getDay();
  if(dow < 1 || dow > 5) return null;
  const st = new Date(n); st.setHours(5, 0, 0, 0);
  const en = new Date(n); en.setHours(22, 0, 0, 0);
  if(n.getTime() < st.getTime() || n.getTime() >= en.getTime()) return null;
  return en;
}
function fmtDur(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  return Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
}
function fmtShort(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(m / 60); const mm = m % 60;
  return (h > 0 ? h + 'h ' : '') + mm + 'm';
}
let hncLastRemind = '';
function hncRemind(msg) {
  playAlertTone();
  const t = document.createElement('div');
  t.className = 'toast-important';
  t.setAttribute('role', 'alert');
  t.setAttribute('aria-live', 'assertive');
  t.setAttribute('aria-atomic', 'true');
  t.setAttribute('tabindex', '0');
  t.setAttribute('aria-label', `Hoy No Circula: ${msg}. Abrir detalles`);
  t.innerHTML = `<b>🚗 HOY NO CIRCULA</b><div style="font-size:12px;">${msg}</div>`;
  t.onclick = () => { t.remove(); openHncModal(); };
  t.onkeydown = event => activateWithKeyboard(event, () => { t.remove(); openHncModal(); });
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 15000);
  try {
    zvNotify('🚗 Hoy No Circula', { body: msg, tag:'zv-hnc' });
  } catch(e) {}
}
function hncTick() {
  const now = new Date();
  const end = hncWindowEnd();
  const badge = document.getElementById('circula-count');
  const timer = document.getElementById('hnc-timer');
  const bar = document.getElementById('hnc-bar-fill');
  let badgeTxt = '';
  if(end) {
    if(timer) timer.innerHTML = '🕘 La restricción termina en <b>' + fmtDur(end.getTime() - now.getTime()) + '</b> (22:00 h)';
    if(bar) bar.style.width = (((now.getTime() - new Date(end).setHours(5, 0, 0, 0)) / (17 * 3600 * 1000)) * 100).toFixed(1) + '%';
    badgeTxt = ' · ' + fmtShort(end.getTime() - now.getTime());
  } else {
    const nxt = hncNextStart();
    if(timer) timer.innerHTML = nxt ? '🕔 Próxima restricción: <b>' + fmtDur(nxt.getTime() - now.getTime()) + '</b> en <b>' + (nxt.getDay() === now.getDay() ? 'hoy' : HNC_DIAS[nxt.getDay()]) + '</b> (05:00 h)' : '';
    if(bar) bar.style.width = '0';
    if(nxt && (nxt.getTime() - now.getTime()) / 3600000 < 10) badgeTxt = ' · inicia ' + fmtShort(nxt.getTime() - now.getTime());
  }
  if(badge) badge.textContent = badgeTxt;
  const dow = now.getDay();
  if(dow >= 1 && dow <= 5) {
    const m = now.getHours() * 60 + now.getMinutes();
    const ds = 5 * 60 - m; const de = 22 * 60 - m;
    if(ds > 0 && ds <= 5) { const k = 's:' + ds; if(hncLastRemind !== k) { hncLastRemind = k; hncRemind('La restricción Hoy No Circula inicia en ' + ds + ' min (05:00 h).'); } }
    else if(de > 0 && de <= 5) { const k = 'e:' + de; if(hncLastRemind !== k) { hncLastRemind = k; hncRemind('La restricción Hoy No Circula termina en ' + de + ' min (22:00 h).'); } }
    else hncLastRemind = '';
  } else hncLastRemind = '';
}
function tickClock() {
  const t = new Date();
  const hh = document.getElementById('ub-time'), dd = document.getElementById('ub-date');
  if(hh) hh.textContent = pad2(t.getHours()) + ':' + pad2(t.getMinutes()) + ':' + pad2(t.getSeconds());
  if(dd) dd.textContent = t.toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric', month: 'short' });
  const day = t.getDay();
  if(day !== lastHncDay) { lastHncDay = day; renderHoyNoCircula(); }
}
setInterval(tickClock, 1000); tickClock();

// === REPORTES (hasta 90 días) ===
let reportRangeHours = 2160;
function reportRangeLabel(hours=reportRangeHours) {
  if(hours>=2160) return 'Últimos 90 días';
  if(hours>=720) return 'Últimos 30 días';
  if(hours>=168) return 'Últimos 7 días';
  if(hours>=24) return 'Últimas 24 horas';
  return `Últimas ${hours} horas`;
}
function setReportRange(value) {
  reportRangeHours=Number(value)||2160;
  ['rep-range','rep-range-u'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=String(reportRangeHours); });
  const chip=document.getElementById('rep-period-chip'); if(chip) chip.textContent='📄 '+reportRangeLabel();
  const modal=document.getElementById('report-modal');
  if(modal&&modal.style.display==='flex') reportCard();
}
function reportAlerts() {
  const source=reportSourceAlerts();
  const cutoff=reportRangeHours?Date.now()-reportRangeHours*3600000:0;
  return source.filter(a => {
    if(!a||!a.title) return false;
    const time=new Date(a.time).getTime();
    if(cutoff&&(!Number.isFinite(time)||time<cutoff)) return false;
    if(uType!=='all'&&a.category!==uType) return false;
    if(a.category==='security'&&!nfState.security) return false;
    if(a.category==='road'&&!nfState.road) return false;
    if(nfState.blockagesOnly&&!isBlockageAlert(a)) return false;
    if(userPreferences?.severities?.length&&!userPreferences.severities.includes(alertSeverity(a))) return false;
    if(uState&&!((a.state||'').toLowerCase().includes(uState.toLowerCase())||(a.location||'').toLowerCase().includes(uState.toLowerCase()))) return false;
    return true;
  });
}
async function reportCard() {
  await ensureHistoricalAlerts();
  const data = reportAlerts();
  document.getElementById('rep-road').textContent = data.filter(a => a.category === 'road').length;
  document.getElementById('rep-sec').textContent = data.filter(a => a.category === 'security').length;
  document.getElementById('rep-imp').textContent = data.filter(a => a.importante).length;
  document.getElementById('rep-stop').textContent = data.filter(a => a.category === 'road' && a.trafico === 'detenido').length;
  const chip=document.getElementById('rep-period-chip'); if(chip) chip.textContent='📄 '+reportRangeLabel();
  const list = document.getElementById('rep-list');
  list.innerHTML = '';
  [...data].sort((a,b) => new Date(b.time) - new Date(a.time)).slice(0, 15).forEach(a => list.appendChild(makeAlertCard(a)));
  document.getElementById('report-modal').style.display = 'flex';
}
function closeReport() { document.getElementById('report-modal').style.display = 'none'; }
document.getElementById('report-modal') && document.getElementById('report-modal').addEventListener('click', e => { if(e.target === e.currentTarget) closeReport(); });
async function downloadReportCSV() {
  await ensureHistoricalAlerts();
  const rows = [['hora','categoria','trafico','importante','titulo','ubicacion','estado','municipio','lat','lon']];
  [...reportAlerts()].sort((a,b) => new Date(b.time) - new Date(a.time)).forEach(a => rows.push([
    csvCell(formatAlertTime(a.time)), a.category, a.trafico || '', a.importante ? 'Si' : 'No',
    csvCell(a.title), csvCell(a.location), csvCell(a.state || ''), csvCell(a.municipality || ''), a.lat, a.lon
  ]));
  const csv = '\ufeff' + rows.map(r => r.join(',')).join('\n');
  saveBlob(csv, 'text/csv', 'zero-vial-reporte-' + new Date().toISOString().slice(0,10) + '.csv');
}
async function downloadReportHTML() {
  await ensureHistoricalAlerts();
  const data = reportAlerts();
  const hoy = new Date().toLocaleString('es-MX', { dateStyle: 'full' });
  const roads = data.filter(a => a.category === 'road').length;
  const secs = data.filter(a => a.category === 'security').length;
  const imps = data.filter(a => a.importante).length;
  const stops = data.filter(a => a.category === 'road' && a.trafico === 'detenido').length;
  const rows = [...data].sort((a,b) => new Date(b.time) - new Date(a.time)).map(a =>
    `<tr><td>${escapeHtml(formatAlertTime(a.time))}</td><td>${a.category === 'security' ? 'Seguridad' : 'Vial'}</td><td>${escapeHtml(a.trafico || '-')}</td><td>${a.importante ? '⚠' : '—'}</td><td>${escapeHtml(a.title || '')}</td><td>${escapeHtml(a.location || '')}</td><td>${escapeHtml(a.state || '')}</td><td>${escapeHtml(a.municipality || '')}</td></tr>`
  ).join('');
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Zero Vial · Reporte</title><style>
    body{font-family:Segoe UI,Arial,sans-serif;margin:28px;color:#222}
    h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;font-weight:400;color:#666;margin:0 0 18px}
    .stats{display:flex;gap:12px;margin-bottom:18px;flex-wrap:wrap}
    .card{background:#f5f7fa;border:1px solid #dde3ea;border-radius:10px;padding:10px 16px}
    .card b{display:block;font-size:20px}
    .card span{font-size:11px;color:#777;text-transform:uppercase}
    table{border-collapse:collapse;width:100%;font-size:12px}
    th,td{border:1px solid #d5dbe3;padding:6px 8px;text-align:left}
    th{background:#eef1f5}@media print{body{margin:8mm}}
    </style></head><body>
    <h1>ZERO VIAL</h1><h2>${escapeHtml(reportRangeLabel())} · Reporte generado: ${escapeHtml(hoy)}</h2>
    <div class="stats">
      <div class="card"><b>${roads}</b><span>Viales</span></div>
      <div class="card"><b>${secs}</b><span>Seguridad</span></div>
      <div class="card"><b>${imps}</b><span>Importantes</span></div>
      <div class="card"><b>${stops}</b><span>Tráfico detenido</span></div>
    </div>
    <table><tr><th>Hora</th><th>Categoría</th><th>Tráfico</th><th>Imp.</th><th>Título</th><th>Ubicación</th><th>Estado</th><th>Municipio</th></tr>${rows}
    </table></body></html>`;
  saveBlob(html, 'text/html', 'zero-vial-reporte-' + new Date().toISOString().slice(0,10) + '.html');
}
function saveBlob(content, type, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 100);
}


// === Ficha de reportes de seguridad por municipio (reportes de medios, no estadística oficial) ===
const CRIME_LABELS={robo_vehiculo:'Robo de vehículo',robo_transporte:'Robo a transporte',robo_carretera:'Robo en carretera',asalto:'Asalto',extorsion:'Extorsión',secuestro:'Secuestro',balacera:'Balacera',homicidio:'Homicidio',bloqueo:'Bloqueo',otro:'Otros'};
let riskOptionsLoaded=false;
async function loadRiskOptions(){
  if(riskOptionsLoaded||!supabaseClient) return; riskOptionsLoaded=true;
  try{
    const since=new Date(Date.now()-90*864e5).toISOString();
    const {data}=await supabaseClient.from('alerts').select('state,municipality').eq('category','security').gte('event_at',since).not('municipality','is',null).limit(3000);
    const st=new Set(), mu=new Set();
    (data||[]).forEach(r=>{ if(r.state) st.add(r.state); if(r.municipality) mu.add(r.municipality); });
    document.getElementById('risk-states').innerHTML=[...st].sort().map(s=>`<option value="${escapeHtml(s)}">`).join('');
    document.getElementById('risk-munis').innerHTML=[...mu].sort().map(s=>`<option value="${escapeHtml(s)}">`).join('');
  }catch(e){ riskOptionsLoaded=false; }
}
async function runRiskCard(){
  const box=document.getElementById('risk-result');
  const state=document.getElementById('risk-state').value.trim(), muni=document.getElementById('risk-muni').value.trim();
  const days=Number(document.getElementById('risk-days').value)||30;
  if(!state||!muni){ box.innerHTML='<div class="risk-note">Escribe el estado y el municipio.</div>'; return; }
  if(!supabaseClient){ box.innerHTML='<div class="risk-note">Sin conexión con la base de datos.</div>'; return; }
  box.innerHTML='<div class="risk-note">Consultando…</div>';
  const {data,error}=await supabaseClient.rpc('municipality_risk',{p_state:state,p_municipality:muni,p_days:days});
  if(error){ box.innerHTML='<div class="risk-note">No se pudo consultar. ¿Ya se ejecutó crime-type-municipality-risk.sql en Supabase?</div>'; return; }
  const rows=(data||[]).filter(r=>Number(r.recent)>0||Number(r.previous)>0);
  if(!rows.length){ box.innerHTML=`<div class="risk-note">Sin reportes de seguridad en medios para ${escapeHtml(muni)} en los últimos ${days} días. Eso no garantiza que no haya incidentes.</div>`; return; }
  const max=Math.max(...rows.map(r=>Number(r.recent)),1);
  const total=rows.reduce((s,r)=>s+Number(r.recent),0), prevTotal=rows.reduce((s,r)=>s+Number(r.previous),0);
  const hasPrev=prevTotal>0;
  const trend=(r,p)=>{ r=Number(r); p=Number(p); return r>p?`<span class="risk-up">▲ ${p?'+'+Math.round((r-p)/p*100)+'%':'nuevo'}</span>`:r<p?`<span class="risk-down">▼ ${Math.round((p-r)/p*100)}%</span>`:'<span class="risk-eq">＝</span>'; };
  box.innerHTML=`<div class="risk-row"><b>${escapeHtml(muni)}, ${escapeHtml(state)}</b><span></span><span class="risk-n">${total} reportes ${trend(total,prevTotal)}</span></div>`+
    rows.filter(r=>Number(r.recent)>0).map(r=>`<div class="risk-row"><span>${escapeHtml(CRIME_LABELS[r.crime_type]||'Otros')}</span><div class="risk-bar"><i style="width:${Math.max(6,Number(r.recent)/max*100)}%"></i></div><span class="risk-n">${r.recent} ${trend(r.recent,r.previous)}</span></div>`).join('')+
    `<div class="risk-note">${hasPrev?`Últimos ${days} días frente a los ${days} anteriores.`:`Aún no hay historial previo para comparar tendencias: se mostrarán cuando se acumulen más datos.`} Basado en noticias publicadas; no sustituye estadísticas oficiales.</div>`;
}


// === Panorama por estado (security_context: noticias de medios, NO alertas) ===
const CTX_LABELS=Object.assign({},CRIME_LABELS,{accion_policiaca:'Acción policiaca',narcotrafico:'Narcotráfico',lesiones:'Lesiones'});
let ctxStatesLoaded=false;
const ctxTitle=t=>String(t||'').toLowerCase().replace(/(^|\s)(\S)/g,(m,a,b)=>a+b.toUpperCase()).replace(/\b(De|Del|La|Las|Los)\b/g,x=>x.toLowerCase());
async function ctxInit(){
  const sel=document.getElementById('ctx-state'); if(!sel||ctxStatesLoaded||!supabaseClient) return;
  const {data,error}=await supabaseClient.rpc('context_states');
  if(error||!data||!data.length){ sel.innerHTML='<option value="">Sin datos todavía</option>'; return; }
  ctxStatesLoaded=true;
  sel.innerHTML='<option value="">Elige un estado…</option>'+data.slice().sort((a,b)=>b.total-a.total).map(r=>`<option value="${escapeHtml(r.estado)}">${escapeHtml(ctxTitle(r.estado))} (${r.total})</option>`).join('');
}
async function ctxLoad(){
  const box=document.getElementById('ctx-result'), wrap=document.getElementById('ctx-chart-wrap');
  const state=document.getElementById('ctx-state').value, days=Number(document.getElementById('ctx-days').value)||90;
  if(!state){ box.innerHTML=''; wrap.style.display='none'; return; }
  box.innerHTML='<div class="risk-note">Consultando…</div>';
  const [ov,mo]=await Promise.all([
    supabaseClient.rpc('context_state_overview',{p_state:state,p_days:days}),
    supabaseClient.rpc('context_monthly',{p_state:state,p_months:12})
  ]);
  if(ov.error){ box.innerHTML='<div class="risk-note">No se pudo consultar. ¿Ya se ejecutó security-context.sql?</div>'; return; }
  const rows=(ov.data||[]).filter(r=>Number(r.total)>0||Number(r.previos)>0);
  const total=rows.reduce((s,r)=>s+Number(r.total),0), prev=rows.reduce((s,r)=>s+Number(r.previos),0);
  if(!total){ box.innerHTML=`<div class="risk-note">Sin reportes en ${escapeHtml(ctxTitle(state))} en los últimos ${days} días. Eso no garantiza que no haya incidentes.</div>`; wrap.style.display='none'; return; }
  const types={}; rows.forEach(r=>Object.entries(r.tipos||{}).forEach(([k,v])=>types[k]=(types[k]||0)+Number(v)));
  const topType=Object.entries(types).sort((a,b)=>b[1]-a[1])[0];
  const norm=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const sname=norm(state);
  const known=rows.filter(r=>r.municipio&&r.municipio!=='DESCONOCIDO'&&norm(r.municipio)!==sname&&norm(r.municipio)!=='estado de mexico');
  const noMuni=total-known.reduce((s,r)=>s+Number(r.total),0);
  const hasPrev=prev>0;
  const trend=(r,p)=>{ if(!hasPrev) return ''; r=Number(r); p=Number(p); return r>p?`<span class="risk-up">▲ ${p?'+'+Math.round((r-p)/p*100)+'%':'nuevo'}</span>`:r<p?`<span class="risk-down">▼ ${Math.round((p-r)/p*100)}%</span>`:'<span class="risk-eq">＝</span>'; };
  const topM=known.filter(r=>Number(r.total)>0).slice(0,12), max=Math.max(...topM.map(r=>Number(r.total)),1);
  const typeRows=Object.entries(types).sort((a,b)=>b[1]-a[1]), tmax=typeRows[0]?typeRows[0][1]:1;
  box.innerHTML=
   `<div class="ctx-kpis"><div class="ctx-kpi"><b>${total}</b><span>reportes ${trend(total,prev)||''}</span></div>`+
   `<div class="ctx-kpi"><b>${known.length}</b><span>municipios con reportes</span></div>`+
   `<div class="ctx-kpi"><b>${topType?escapeHtml(CTX_LABELS[topType[0]]||'Otros'):'—'}</b><span>tipo más frecuente</span></div></div>`+
   `<div class="ctx-sub">Municipios con más reportes</div>`+
   topM.map(r=>{ const n=Number(r.total), cls=n>=max*0.75?'hot':n>=max*0.4?'warm':'';
     const tags=Object.entries(r.tipos||{}).sort((a,b)=>b[1]-a[1]).slice(0,2).map(([k,v])=>`${CTX_LABELS[k]||'Otros'} ${v}`).join(' · ');
     return `<div class="risk-row"><span title="${escapeHtml(tags)}">${escapeHtml(ctxTitle(r.municipio))}<div class="ctx-tags">${escapeHtml(tags)}</div></span><div class="risk-bar"><i class="${cls}" style="width:${Math.max(6,n/max*100)}%"></i></div><span class="risk-n">${n} ${trend(r.total,r.previos)}</span></div>`; }).join('')+
   (noMuni>0?`<div class="risk-note">${noMuni} reportes no precisan municipio.</div>`:'')+
   `<div class="ctx-sub">Por tipo</div>`+
   typeRows.map(([k,v])=>`<div class="risk-row"><span>${escapeHtml(CTX_LABELS[k]||'Otros')}</span><div class="risk-bar"><i style="width:${Math.max(6,v/tmax*100)}%"></i></div><span class="risk-n">${v}</span></div>`).join('')+
   `<div class="risk-note">${hasPrev?`Últimos ${days} días frente a los ${days} anteriores.`:`Aún no hay historial previo para comparar tendencias: se mostrarán cuando se acumulen más datos.`} Un municipio con pocos reportes no es necesariamente más seguro: puede tener menos cobertura de prensa. Reportes en medios, no estadística oficial.</div>`;
  ctxChart(mo.data||[]);
}
function ctxChart(data){
  const wrap=document.getElementById('ctx-chart-wrap'), cv=document.getElementById('ctx-chart');
  if(!window.Chart||!cv||!data.length){ wrap.style.display='none'; return; }
  const months=[...new Set(data.map(r=>r.mes))].sort();
  const per=months.map(m=>data.filter(r=>r.mes===m).reduce((s,r)=>s+Number(r.total),0));
  wrap.style.display='block';
  const dark=document.body.classList.contains('dark-mode'), tc=dark?'#a0a0a0':'#5f6368';
  if(chartInstances['ctx-chart']) chartInstances['ctx-chart'].destroy();
  chartInstances['ctx-chart']=new Chart(cv,{type:'bar',data:{labels:months.map(m=>{const d=new Date(m+'T12:00:00');return d.toLocaleDateString('es-MX',{month:'short',year:'2-digit'});}),datasets:[{label:'Reportes por mes',data:per,backgroundColor:'rgba(244,67,54,.55)',borderRadius:4}]},options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},title:{display:true,text:'Reportes por mes (últimos 12 meses)',color:tc,font:{size:11}}},scales:{y:{beginAtZero:true,ticks:{precision:0,color:tc}},x:{ticks:{color:tc,font:{size:10}},grid:{display:false}}}}});
}


// Aviso beta + invitación a instalar la app (se oculta si ya está instalada o si se cierra; reaparece en 7 días)
(function(){
  const KEY='zv_app_banner_until';
  const standalone=()=>{ try{ return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone===true; }catch(e){ return false; } };
  function snoozed(){ try{ return Number(localStorage.getItem(KEY)||0)>Date.now(); }catch(e){ return false; } }
  window.appBannerClose=function(){ try{ localStorage.setItem(KEY,String(Date.now()+7*864e5)); }catch(e){} const b=document.getElementById('app-banner'); if(b) b.hidden=true; };
  window.appBannerInstall=function(){ if(window.Fusion&&Fusion.installApp) Fusion.installApp(); };
  document.addEventListener('DOMContentLoaded',()=>{ const b=document.getElementById('app-banner'); if(b&&!standalone()&&!snoozed()) b.hidden=false; });
})();


// Instagram de Zero Vial: pon aquí la dirección completa de la cuenta (vacío = oculta todos los enlaces).
const ZV_INSTAGRAM_URL = 'https://www.instagram.com/zero.vial/';
(function(){
  function apply(){
    if(!/^https:\/\/(www\.)?instagram\.com\//.test(ZV_INSTAGRAM_URL)) return;
    document.querySelectorAll('[data-ig]').forEach(a=>{ a.href=ZV_INSTAGRAM_URL; a.hidden=false; });
    document.querySelectorAll('[data-ig-card]').forEach(c=>c.hidden=false);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',apply); else apply();
})();

// === NOTIFICACIÓN DE ALERTAS IMPORTANTES ===
function saveSound() { localStorage.setItem('nv_sound', document.getElementById('soundToggle').checked ? 'on' : 'off'); }
// Android/Chrome exige que la notificación la muestre el service worker (new Notification falla en móvil)
// y que el permiso se pida tras un toque del usuario, no al cargar la página.
function zvNotify(title, opts) {
  opts = Object.assign({ icon:'/favicon-256.png', badge:'/favicon-256.png', vibrate:[200,100,200], lang:'es-MX' }, opts || {});
  try {
    if(!('Notification' in window) || Notification.permission !== 'granted') return Promise.resolve(false);
    if('serviceWorker' in navigator) {
      return navigator.serviceWorker.getRegistration().then(reg => {
        if(reg && reg.showNotification) return reg.showNotification(title, opts).then(() => true);
        new Notification(title, opts); return true;
      }).catch(() => { try { new Notification(title, opts); return true; } catch(e) { return false; } });
    }
    new Notification(title, opts); return Promise.resolve(true);
  } catch(e) { return Promise.resolve(false); }
}
window.zvNotify = zvNotify;
function requestNotifPerm() {
  try {
    if(!('Notification' in window) || Notification.permission !== 'default') return;
    const ask = () => { document.removeEventListener('pointerdown', ask, true); try { Notification.requestPermission(); } catch(e) {} };
    document.addEventListener('pointerdown', ask, { once:true, capture:true });
  } catch(e) {}
}
// === Web Push real (avisos con la app cerrada) ===
window.zvPush = (function(){
  const KEY='zv_push_opts';
  const b64=s=>{ const p='='.repeat((4-s.length%4)%4); const r=atob((s+p).replace(/-/g,'+').replace(/_/g,'/')); return Uint8Array.from(r,c=>c.charCodeAt(0)); };
  const supported=()=>('serviceWorker' in navigator)&&('PushManager' in window)&&('Notification' in window);
  async function reg(){ return (await navigator.serviceWorker.getRegistration()) || navigator.serviceWorker.ready; }
  async function current(){ if(!supported()) return null; try{ const r=await reg(); return r ? await r.pushManager.getSubscription() : null; }catch(e){ return null; } }
  async function subscribe(opts){
    if(!supported()) throw new Error('Este navegador no admite avisos push (en iPhone hay que instalar la app).');
    if(!supabaseClient) throw new Error('Sin conexión con el servidor.');
    const perm=Notification.permission==='granted' ? 'granted' : await Notification.requestPermission();
    if(perm!=='granted') throw new Error('El permiso de notificaciones está bloqueado.');
    const {data:key,error}=await supabaseClient.rpc('push_public_key');
    if(error||!key) throw new Error('Los avisos push aún no están activados en el servidor.');
    const r=await reg();
    let sub=await r.pushManager.getSubscription();
    if(!sub) sub=await r.pushManager.subscribe({ userVisibleOnly:true, applicationServerKey:b64(key) });
    const j=sub.toJSON();
    const states=(opts&&opts.states||[]).map(s=>String(s).trim()).filter(Boolean);
    const sev=opts&&opts.minSeverity==='high' ? 'high' : 'critical';
    const {error:e2}=await supabaseClient.rpc('push_subscribe',{ p_endpoint:j.endpoint, p_p256dh:j.keys.p256dh, p_auth:j.keys.auth, p_states:states, p_min_severity:sev });
    if(e2) throw new Error('No se pudo guardar la suscripción.');
    try{ localStorage.setItem(KEY,JSON.stringify({states,minSeverity:sev})); }catch(e){}
    return true;
  }
  async function unsubscribe(){
    const sub=await current(); if(!sub) return;
    try{ if(supabaseClient) await supabaseClient.rpc('push_unsubscribe',{ p_endpoint:sub.endpoint }); }catch(e){}
    await sub.unsubscribe();
    try{ localStorage.removeItem(KEY); }catch(e){}
  }
  function saved(){ try{ return JSON.parse(localStorage.getItem(KEY)||'null'); }catch(e){ return null; } }
  return { supported, current, subscribe, unsubscribe, saved };
})();
if('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', ev => {
  if(!ev.data || ev.data.type !== 'open-alert') return;
  try {
    let id=ev.data.id;
    if(ev.data.externalId) {
      const found=[...(alerts||[]),...(historicalAlerts||[])].find(x=>x&&(x.external_id===ev.data.externalId||x.central_id===ev.data.externalId));
      if(found) id=found.id;
    }
    if(id!=null) openAlertDetail(id);
  } catch(e) {}
});
function playAlertTone() {
  if(localStorage.getItem('nv_sound') === 'off') return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if(!Ctx) return;
    const ctx = new Ctx();
    [880, 880, 1174].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.type = 'sine'; o.frequency.value = f;
      const t = ctx.currentTime + i * 0.3;
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      o.start(t); o.stop(t + 0.28);
    });
  } catch(e) {}
}
function showImportantToast(a) {
  const t = document.createElement('div');
  t.className = 'toast-important';
  t.setAttribute('role', 'alert');
  t.setAttribute('aria-live', 'assertive');
  t.setAttribute('aria-atomic', 'true');
  t.setAttribute('tabindex', '0');
  t.setAttribute('aria-label', `Alerta importante: ${a.title || 'Incidente'}; ${a.location || 'ubicación aproximada'}. Abrir detalle`);
  t.innerHTML = `<b>🚨 Alerta importante</b><div>${escapeHtml(a.title)}</div><div style="font-size:11px;opacity:.8">${escapeHtml(a.location)}</div>`;
  t.onclick = () => { t.remove(); openAlertDetail(a.id); };
  t.onkeydown = event => activateWithKeyboard(event, () => { t.remove(); openAlertDetail(a.id); });
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 9000);
}
function notifyImportant(a) {
  if(!isFreshForNotification(a)) return;
  playAlertTone();
  showImportantToast(a);
  try {
    zvNotify('🚨 ZERO VIAL — Alerta importante', { body: (a.title || '') + ' · ' + (a.location || ''), tag:'zv-' + a.id, data:{ alertId:a.id } });
  } catch(e) {}
  const prev = document.title;
  document.title = '🚨 ' + (a.title || 'Alerta');
  setTimeout(() => { document.title = prev; }, 8000);
}
function isFreshForNotification(a) {
  const published=new Date(a?.time||a?.published_at||0).getTime();
  const age=Date.now()-published;
  return Number.isFinite(published)&&age>=-5*60*1000&&age<=MAX_NOTIFICATION_AGE_MS;
}
function refreshAlertAges() {
  markers.clearLayers(); alertAreaLayer.clearLayers(); alerts.forEach(a => addMarkerToMap(a)); updateLists();
}
async function generateRiskReport() { const box = document.getElementById('aiReport'); if(!activeRoute) { box.innerText = "Traza ruta."; return; } box.innerText = "Analizando..."; box.classList.add('typing'); const nearInfo = routeNearAlerts.map(a => `- [a ${a.distKm.toFixed(1)} km de la ruta] ${a.category}: ${a.title} (${a.location})`).join('\n'); const incidents = nearInfo || (alerts.map(a => `- ${a.category}: ${a.title} (${a.location})`).join('\n')) || "Sin incidentes recientes."; const riskPoints = criticalPoints.map(p => `- ZONA ROJA: ${p.title} (${p.desc})`).join('\n'); const prompt = `Analiza ruta ${document.getElementById('rm-origin')?.value || 'origen'} a ${document.getElementById('rm-dest')?.value || 'destino'}. Alertas Vivas: ${incidents}. Puntos Criticos: ${riskPoints}. Da veredicto seguridad.`; const report = await consultGroq(prompt, (document.getElementById('reportModelSelect') || {}).value || 'openai/gpt-oss-120b'); box.classList.remove('typing'); box.innerText = report || "Error."; }

/* =========================================
   ZERO VIAL v23 UI · FILTROS, MODALES Y RUTAS
   ========================================= */
function toggleLeft() { document.body.classList.toggle('left-rail'); map.invalidateSize(); }
function toggleRight() { document.body.classList.toggle('right-rail'); map.invalidateSize(); }
function uxResponsive() {
  if(!document.body.classList.contains('user-mode')) return;
  const w = window.innerWidth;
  if(w < 1280) document.body.classList.add('right-rail'); else document.body.classList.remove('right-rail');
  if(w < 980) document.body.classList.add('left-rail'); else document.body.classList.remove('left-rail');
  map.invalidateSize();
}
window.addEventListener('resize', () => { if(document.body.classList.contains('user-mode')) uxResponsive(); });

/* =========================================
   PANORAMA + HONESTIDAD DE UBICACIÓN
   ========================================= */
// Tres niveles: pin exacto / área aproximada / sin ubicación.
// Las alertas de ciudad (municipio, zona, corredor) dejan de fingir un pin.
function locationTier(a) {
  if(!a || !hasAlertPoint(a)) return 'none';
  const areaPrecisions = ['municipality_approximate','area_security','road_approximate','corridor_reference','state','unlocated','zone','municipality','road','reference'];
  const lp = String(a.location_precision || '').toLowerCase();
  // Si el worker ya nos dio un nivel de precisión, ese manda.
  if(lp) return areaPrecisions.includes(lp) ? 'area' : 'exact';
  const p = String(a.precision || '').toLowerCase();
  return ['municipio','tramo','carretera','zona','estado'].includes(p) ? 'area' : 'exact';
}
function isNavigableAlert(a) { return locationTier(a) === 'exact'; }

/* Panorama: filtros por tipo, orden y alertas sin ubicación útil.
   Las alertas que solo traen estado (sin municipio, vía, km ni punto) no
   aportan al viajero: se ocultan por defecto y nunca se dibujan en el mapa. */
let panoType = 'all';
let panoSort = 'relevance';
let panoShowUnlocated = true;
const PANO_TYPES = [
  { key:'all', label:'Todas', icon:'fa-layer-group' },
  { key:'road', label:'Viales', icon:'fa-road' },
  { key:'security', label:'Seguridad', icon:'fa-shield-halved' },
  { key:'important', label:'Importantes', icon:'fa-triangle-exclamation' },
  { key:'accident', label:'Accidentes', icon:'fa-car-burst' },
  { key:'blockage', label:'Bloqueos', icon:'fa-road-barrier' },
  { key:'weather', label:'Clima', icon:'fa-cloud-showers-heavy' }
];
function panoUsefulLocation(a) {
  if(!a) return false;
  const tier = locationTier(a);
  if(tier === 'exact') return true;
  const state = String(a.state || '').trim();
  const municipality = String(a.municipality || '').trim();
  if(municipality) {
    const nMunicipality = normAcc(municipality);
    const nState = normAcc(state);
    if(!nState || nMunicipality !== nState) return true;
  }
  if(tier === 'area' && hasAlertPoint(a) && String(a.location_precision || '').toLowerCase() !== 'unlocated') return true;
  const location = String(a.location || '').trim();
  if(!location) return false;
  if(/^(sin ubicaci[oó]n|ubicaci[oó]n (aproximada|no disponible|desconocida)|m[eé]xico|nacional)$/i.test(location)) return false;
  const nLoc = normAcc(location), nState = normAcc(state);
  if(nState && (nLoc === nState || nLoc === normAcc(state + ' mexico') || nLoc === normAcc('mexico ' + state))) return false;
  return true;
}
// Seguridad importante: hechos graves de fuente oficial o medio reconocido (el worker les asigna prioridad alta o crítica).
const GRAVE_SEC_RE=/ataque|balacera|asesin|muert|muere|mueren|mataron|matan|emboscada|secuestr|ejecut|enfrentamiento|armados|disparos|balean|baleado|abatid|explosi|narcobloqueo|quema de veh|sin vida|privados de la libertad|levant(ó|o|aron)/i;
function isImportantSecurity(a) {
  if(!a || a.category !== 'security' || !['high','critical'].includes(alertSeverity(a))) return false;
  return GRAVE_SEC_RE.test(`${a.title||''} ${a.detail||''}`);
}
/* Ticker: bloqueos y marchas vigentes (últimas 4 h) o anunciadas */
const ZV_TICKER_MS=90*60*1000; // sin actualización en 90 min = probablemente terminado
let zvTickerItems=[], zvTickerIdx=0, zvTickerTimer=null;
function isMarchAlert(a){ return /marcha|manifestantes|manifestaci[oó]n|concentraci[oó]n de|movilizaci[oó]n/i.test(`${a?.title||''} ${a?.detail||''}`); }
function updateTicker(){
  const box=document.getElementById('zv-ticker'); if(!box) return;
  const now=Date.now();
  zvTickerItems=(alerts||[]).filter(a=>{
    if(!a||!a.title||a.ignored) return false;
    const t=new Date(a.time).getTime(); if(!Number.isFinite(t)||now-t>ZV_TICKER_MS||t-now>12*3600*1000) return false;
    if(['restored','flowing'].includes(String(a.traffic_status||'').toLowerCase())) return false;
    if(!(isBlockageAlert(a)||isMarchAlert(a))) return false;
    if(uState&&!((a.state||'').toLowerCase().includes(uState.toLowerCase()))) return false;
    return true;
  }).sort((x,y)=>new Date(y.time)-new Date(x.time)).slice(0,12);
  box.hidden=!zvTickerItems.length;
  if(!zvTickerItems.length){ clearInterval(zvTickerTimer); zvTickerTimer=null; return; }
  zvTickerIdx=zvTickerIdx%zvTickerItems.length; drawTicker();
  if(!zvTickerTimer) zvTickerTimer=setInterval(()=>{ if(box.matches(':hover')||document.hidden) return; zvTickerIdx=(zvTickerIdx+1)%zvTickerItems.length; drawTicker(); },5000);
}
function drawTicker(){
  const a=zvTickerItems[zvTickerIdx]; const txt=document.getElementById('zv-ticker-text'); if(!a||!txt) return;
  const fmt=m=>m<1?'ahora':m<60?`${m} min`:`${Math.floor(m/60)} h${m%60?` ${m%60} min`:''}`;
  const now=Date.now(), last=new Date(a.time).getTime();
  const first=Math.min(last, new Date(a.detected_at||a.time).getTime()||last);
  const sinceUpd=Math.max(0,Math.round((now-last)/60000)), active=Math.max(0,Math.round((now-first)/60000));
  const note=active-sinceUpd>=10 ? `activo desde hace ${fmt(active)} · actualizado hace ${fmt(sinceUpd)}` : (sinceUpd<1?'ahora':`hace ${fmt(sinceUpd)}`);
  txt.textContent=`${a.title} · ${note}`;
  txt.dataset.id=a.id;
  const c=document.getElementById('zv-ticker-count'); if(c) c.textContent=`${zvTickerIdx+1}/${zvTickerItems.length}`;
}
setInterval(()=>{ try{ updateTicker(); }catch(e){} },60000);
function tickerOpen(){ const id=document.getElementById('zv-ticker-text')?.dataset.id; if(id) openAlertDetail(id); }
function panoMatchesType(a) {
  if(panoType === 'all') return true;
  if(panoType === 'important') return isImportantSecurity(a);
  if(panoType === 'road') return a.category === 'road';
  if(panoType === 'security') return a.category === 'security';
  if(panoType === 'accident') return roadIncidentType(a) === 'Accidente';
  if(panoType === 'blockage') return isBlockageAlert(a);
  if(panoType === 'weather') return roadIncidentType(a) === 'Clima / Vía';
  return true;
}
function matchesFiltersExceptType(a) {
  const t = panoType; panoType = 'all';
  try { return matchesFilters(a); } finally { panoType = t; }
}
function panoTypeCounts(list) {
  const counts = { all:list.length, road:0, security:0, important:0, accident:0, blockage:0, weather:0 };
  list.forEach(a => {
    if(a.category === 'road') counts.road++;
    if(a.category === 'security') counts.security++;
    if(isImportantSecurity(a)) counts.important++;
    if(roadIncidentType(a) === 'Accidente') counts.accident++;
    if(isBlockageAlert(a)) counts.blockage++;
    if(roadIncidentType(a) === 'Clima / Vía') counts.weather++;
  });
  return counts;
}
function setPanoType(type) {
  panoType = PANO_TYPES.some(t => t.key === type) ? type : 'all';
  renderPanorama();
  try { renderAlertCenter(); } catch(e) {}
}
function setPanoSort(value) {
  panoSort = value === 'recent' ? 'recent' : 'relevance';
  renderPanorama();
  try { renderAlertCenter(); } catch(e) {}
}
function togglePanoUnlocated() {
  panoShowUnlocated = !panoShowUnlocated;
  renderPanorama();
}

let appView = 'ahora';
let nowAlertsTimer = null;
function scheduleNowAlerts(delay = 0) {
  clearTimeout(nowAlertsTimer);
  nowAlertsTimer = setTimeout(() => {
    if(appView === 'ahora' && typeof renderAlertCenter === 'function') {
      try { Promise.resolve(renderAlertCenter()).catch(() => {}); } catch(e) {}
    }
  }, delay);
}
function setAppView(view) {
  appView = view === 'map' ? 'map' : (view === 'zonas' ? 'zonas' : 'ahora');
  const isAhora = appView === 'ahora';
  const isZonas = appView === 'zonas';
  document.body.classList.toggle('view-ahora', isAhora);
  document.body.classList.toggle('view-zonas', isZonas);
  document.body.classList.toggle('view-map', appView === 'map');
  document.querySelectorAll('[data-app-view]').forEach(el => el.classList.toggle('active', el.dataset.appView === appView));
  if(isAhora) {
    try { updateAhoraHiddenNote(); } catch(e) {}
    renderPanorama();
    scheduleNowAlerts(0);
  } else if(isZonas) {
    ctxInit();
  } else {
    setTimeout(() => { try { map.invalidateSize(); } catch(e) {} }, 60);
  }
}
function showAhoraView() { setAppView('ahora'); }
function showZonasView() { setAppView('zonas'); }
function showPanoramaView() { showAhoraView(); }
function openLegacyRadar() {
  showMapView();
  document.body.classList.remove('right-rail');
  switchPR('ris');
}
function showMapView() { setAppView('map'); clearAlertFocus(); }

function panoRiskScore(a) {
  let score = 0;
  if(a.importante) score += 60;
  if(a.category === 'security') score += 30;
  if(isBlockageAlert(a)) score += 25;
  if(a.trafico === 'detenido') score += 15;
  const tier = locationTier(a);
  if(tier === 'exact') score += 10;
  if(tier === 'none') score -= 20;
  if(isAlertExpired(a)) score -= 35;
  const ageHours = (Date.now() - new Date(a.time).getTime()) / 3600000;
  if(Number.isFinite(ageHours)) score += Math.max(0, 24 - ageHours) * 0.6;
  return score;
}
function panoCountBy(list, keyFn) {
  const out = {};
  list.forEach(a => { const key = keyFn(a) || 'Sin dato'; out[key] = (out[key] || 0) + 1; });
  return out;
}
function panoRankHTML(counts, emptyText) {
  const rows = Object.entries(counts).sort((a,b) => b[1] - a[1]).slice(0,5);
  if(!rows.length) return `<p>${escapeHtml(emptyText)}</p>`;
  const max = rows[0][1] || 1;
  return `<div class="pano-rank">${rows.map(([name,count]) => `<div class="pano-rank-row"><span>${escapeHtml(name)}</span><b>${count}</b><div class="pano-rank-bar"><i style="width:${Math.max(6,Math.round(count/max*100))}%"></i></div></div>`).join('')}</div>`;
}
function panoEmptyHTML(text) {
  return `<div class="pano-empty"><i class="fa-solid fa-satellite-dish"></i>${escapeHtml(text)}</div>`;
}
function panoFillList(id, items, emptyText) {
  const box = document.getElementById(id); if(!box) return;
  box.innerHTML = '';
  if(!items.length) { box.innerHTML = panoEmptyHTML(emptyText); return; }
  items.forEach(a => box.appendChild(makeAlertCard(a)));
}
function renderPanorama() {
  const host = document.getElementById('ahora-view'); if(!host) return;
  try{ updateTicker(); }catch(e){}
  const allAlerts = (alerts || []).filter(a => a && a.title && !a.ignored);
  const locatedAlerts = allAlerts.filter(panoUsefulLocation);
  const unlocatedCount = allAlerts.length - locatedAlerts.length;
  const list = panoShowUnlocated ? allAlerts : locatedAlerts;
  const filtered = list.filter(panoMatchesType);
  const ordered = [...filtered].sort((a,b) => {
    const timeA = new Date(a.time).getTime() || 0;
    const timeB = new Date(b.time).getTime() || 0;
    if(panoSort === 'recent') return timeB - timeA;
    const risk = panoRiskScore(b) - panoRiskScore(a);
    if(risk) return risk;
    return timeB - timeA;
  });
  const total = list.length;
  const road = list.filter(a => a.category === 'road').length;
  const security = list.filter(a => a.category === 'security').length;
  const blockages = list.filter(isBlockageAlert).length;
  const lastHour = list.filter(a => {
    const t = new Date(a.time).getTime();
    return Number.isFinite(t) && Date.now() - t <= 3600 * 1000;
  }).length;
  const exact = list.filter(a => locationTier(a) === 'exact').length;
  const area = list.filter(a => locationTier(a) === 'area').length;
  const areaOnMap = list.filter(a => locationTier(a) === 'area' && a.location_precision !== 'area_security').length;
  const heatOnly = area - areaOnMap;
  const none = list.filter(a => locationTier(a) === 'none').length;

  const counts = panoTypeCounts((alerts || []).filter(a => a && a.title && !a.ignored && matchesFiltersExceptType(a)));
  const chipsBox = document.getElementById('pano-type-filters');
  if(chipsBox) chipsBox.innerHTML = PANO_TYPES.map(t => `<button type="button" class="pano-chip${panoType === t.key ? ' active' : ''}" data-pano-type="${t.key}" aria-pressed="${panoType === t.key}" onclick="setPanoType('${t.key}')">${glyphHTML(t.icon)}${t.label} <b>${counts[t.key] || 0}</b></button>`).join('');
  const unlocatedBtn = document.getElementById('pano-unlocated-btn');
  if(unlocatedBtn) {
    unlocatedBtn.hidden = !unlocatedCount;
    unlocatedBtn.classList.toggle('active', panoShowUnlocated);
    unlocatedBtn.innerHTML = panoShowUnlocated
      ? `<i class="fa-solid fa-eye" aria-hidden="true"></i> Ocultar ${unlocatedCount} sin ubicación`
      : `<i class="fa-solid fa-eye-slash" aria-hidden="true"></i> ${unlocatedCount} sin ubicación`;
    unlocatedBtn.title = panoShowUnlocated ? 'Ocultar las alertas sin ubicación útil' : 'Mostrar las alertas sin ubicación útil';
  }
  const sortSel = document.getElementById('pano-sort');
  if(sortSel && sortSel.value !== panoSort) sortSel.value = panoSort;

  const kpis = [
    { value: total, label: 'Alertas activas', color: '#38BDF8', icon: 'fa-triangle-exclamation' },
    { value: road, label: 'Viales', color: '#F97316', icon: 'fa-road' },
    { value: security, label: 'Seguridad', color: '#EF4444', icon: 'fa-shield-halved' },
    { value: blockages, label: 'Bloqueos', color: '#E11D48', icon: 'fa-road-barrier' },
    { value: lastHour, label: 'Última hora', color: '#10B981', icon: 'fa-bolt' }
  ];
  const kpiBox = document.getElementById('pano-kpis');
  if(kpiBox) kpiBox.innerHTML = kpis.map(k => `<div class="pano-kpi" style="--k:${k.color}"><i class="fa-solid ${k.icon}"></i><b>${k.value}</b><span>${k.label}</span></div>`).join('');

  const sub = document.getElementById('pano-sub');
  if(sub) {
    const syncDate = centralWorkerLastSuccess ? new Date(centralWorkerLastSuccess) : null;
    const syncAge = syncDate && Number.isFinite(syncDate.getTime()) ? Math.max(0, Math.round((Date.now() - syncDate.getTime()) / 60000)) : null;
    const syncTxt = syncAge === null ? 'Datos de las fuentes conectadas.' : `Última sincronización ${syncAge < 1 ? 'hace menos de un minuto' : `hace ${syncAge} min`}.`;
    const hiddenTxt = unlocatedCount
      ? (panoShowUnlocated
          ? ` · Incluye <b>${unlocatedCount}</b> alerta${unlocatedCount === 1 ? '' : 's'} sin ubicación.`
          : ` · <b>${unlocatedCount}</b> alerta${unlocatedCount === 1 ? '' : 's'} sin ubicación útil ${unlocatedCount === 1 ? 'oculta' : 'ocultas'}.`)
      : '';
    sub.innerHTML = total
      ? `<b>${total}</b> alertas activas · <b>${exact}</b> con pin exacto y <b>${area}</b> en zona aproximada. ${syncTxt}${hiddenTxt}`
      : `Todavía no hay alertas cargadas. ${syncTxt}`;
  }
  const mostRecent = [...list].sort((a,b) => (new Date(b.time).getTime() || 0) - (new Date(a.time).getTime() || 0))[0];
  const highlights = ordered.slice(0,4);

  const updated = document.getElementById('pano-updated');
  if(updated) updated.textContent = mostRecent ? `Actualizado ${formatRelativeAlertTime(mostRecent.time).toLowerCase()}` : 'Sin datos';

  const emptyText = !allAlerts.length
    ? 'Todavía no hay alertas cargadas.'
    : (!list.length ? 'Las alertas disponibles no tienen una ubicación útil. Usa el botón para verlas.' : 'No hay alertas de este tipo en este momento.');
  panoFillList('pano-highlights', highlights, emptyText);

  const route = document.getElementById('pano-route');
  if(route) {
    if(activeRoute && activeRoute.summary) {
      const km = (activeRoute.summary.totalDistance / 1000).toFixed(1);
      const min = Math.round(activeRoute.summary.totalTime / 60);
      route.innerHTML = `<p>Ruta activa con <b>${routeNearAlerts.length}</b> alerta(s) cerca del trayecto.</p>
        <div class="pano-route-stats"><div><b>${km} km</b><span>Distancia</span></div><div><b>${min} min</b><span>Tiempo estimado</span></div></div>
        <button class="pano-btn" type="button" onclick="showMapView()"><i class="fa-solid fa-map-location-dot"></i> Ver ruta en el mapa</button>
        <button class="pano-btn" type="button" onclick="openRouteModal()"><i class="fa-solid fa-route"></i> Ajustar ruta</button>`;
    } else {
      route.innerHTML = `<p>Compara el trayecto con las alertas activas antes de salir. La ruta se dibuja en el mapa, no aquí.</p>
        <button class="pano-btn primary" type="button" onclick="openRouteModal()"><i class="fa-solid fa-route"></i> Planear ruta segura</button>`;
    }
  }

  const gps = document.getElementById('pano-gps');
  if(gps) {
    if(myPosition) {
      const within50 = list.filter(a => { const d = alertDistanceKm(a); return d !== null && d <= 50; }).length;
      gps.innerHTML = `<p>GPS activo. <b>${within50}</b> alerta(s) a menos de 50 km de ti.</p>
        <button class="pano-btn" type="button" onclick="toggleGpsTracking()"><i class="fa-solid fa-location-crosshairs"></i> Actualizar ubicación</button>`;
    } else {
      gps.innerHTML = `<p>Activa tu ubicación para ordenar alertas por cercanía y calcular distancias.</p>
        <button class="pano-btn" type="button" onclick="toggleGpsTracking()"><i class="fa-solid fa-location-crosshairs"></i> Activar mi ubicación</button>`;
    }
  }

  const radar = document.getElementById('pano-radar');
  if(radar) radar.innerHTML = panoRankHTML(panoCountBy(list, a => a.state || 'Sin estado'), 'Sin datos por estado.');

  const locationBox = document.getElementById('pano-location');
  if(locationBox) {
    const pct = n => total ? Math.round(n / total * 100) : 0;
    locationBox.innerHTML = `<div class="pano-loc-bar"><i style="width:${pct(exact)}%;background:#10B981"></i><i style="width:${pct(area)}%;background:#F59E0B"></i><i style="width:${pct(none)}%;background:#64748B"></i></div>
      <div class="pano-loc-legend"><div><i style="background:#10B981"></i>Pin exacto <b>${exact}</b></div><div><i style="background:#F59E0B"></i>Zona aproximada <b>${area}</b></div><div><i style="background:#64748B"></i>Sin ubicación <b>${none}</b></div></div>
      <div class="pano-note"><i class="fa-solid fa-circle-info"></i><span>El mapa solo dibuja un pin cuando la ubicación es exacta. Las zonas aproximadas se muestran como área y no habilitan navegación.</span></div>`;
  }

  const mapBox = document.getElementById('pano-map');
  if(mapBox) {
    mapBox.innerHTML = total
      ? `<p><b>${exact}</b> pin(es) exacto(s) y <b>${areaOnMap}</b> área(s) aproximada(s)${heatOnly ? `; <b>${heatOnly}</b> solo en el mapa de calor` : ''}. Sin pines para alertas que solo tienen una zona aproximada.</p>
        <button class="pano-btn" type="button" onclick="showMapView()"><i class="fa-solid fa-map-location-dot"></i> Abrir mapa completo</button>`
      : `<p>Cuando lleguen alertas verás aquí cuántas tienen un pin exacto y cuántas solo una zona aproximada.</p>
        <button class="pano-btn" type="button" onclick="showMapView()"><i class="fa-solid fa-map-location-dot"></i> Abrir mapa</button>`;
  }
}
async function refreshPanorama(btn) {
  if(btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Actualizando'; }
  try {
    if(typeof refreshCentralWorkerHealth === 'function') {
      try { await refreshCentralWorkerHealth(); } catch(e) {}
    }
    if(typeof loadCentralAlerts === 'function') await loadCentralAlerts();
    else rebuildU();
  } catch(e) {
    rebuildU();
  } finally {
    if(btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-rotate"></i> Actualizar'; }
    renderPanorama();
    if(appView === 'ahora') scheduleNowAlerts(0);
  }
}

let radiusOff = false; // el usuario pidió ver todo el país en esta sesión
const nfState = { road:true, security:true, blockagesOnly:false, redZone:false, roadRisk:false };
let uType = 'all'; let uState = ''; let uRange = 3; let uSort = 'recent'; let uSeverity = 'all';
// Un solo conjunto de filtros para "Ahora" y el panel del mapa: ambos usan matchesFilters()
// y estos controles se reflejan entre sí, así que con los mismos filtros muestran las mismas alertas.
function setSel(id, v, label) {
  const el = document.getElementById(id); if(!el) return;
  v = String(v ?? '');
  if(![...el.options].some(o => o.value === v)) { if(v === '') return; el.add(new Option(label || v, v)); }
  el.value = v;
}
function mirrorFiltersToControls() {
  const rl = n => n === 0 ? 'Toda la jornada' : n >= 48 ? `Últimos ${Math.round(n/24)} días` : `Últimas ${n} horas`;
  setSel('lp-state', uState); setSel('acn-state', uState);
  setSel('lp-range', uRange, rl(uRange)); setSel('acn-time', uRange, rl(uRange));
  setSel('acn-severity', uSeverity);
  const q = (document.getElementById('feed-search') || document.getElementById('acn-search') || {}).value || '';
  const a = document.getElementById('acn-search'), f = document.getElementById('feed-search');
  if(a && a.value !== q) a.value = q; if(f && f.value !== q) f.value = q;
}
function ahoraFilterChanged() {
  uSeverity = document.getElementById('acn-severity')?.value || 'all';
  uState = document.getElementById('acn-state')?.value || '';
  uRange = Number(document.getElementById('acn-time')?.value) || 0;
  const f = document.getElementById('feed-search'); if(f) f.value = document.getElementById('acn-search')?.value || '';
  mirrorFiltersToControls(); rebuildU();
}
function mapSearchChanged() { mirrorFiltersToControls(); rebuildU(); }
function clearAhoraExtras() { panoType = 'all'; uSeverity = 'all'; mirrorFiltersToControls(); rebuildU(); }
function setNF(kind, on) { nfState[kind] = !!on; panoType = 'all'; rebuildU(); }
function isBlockageAlert(a) {
  const status=String(a?.traffic_status||'').toLowerCase();
  if(['blocked','closed'].includes(status)) return true;
  if(['flowing','restored','slow','partial'].includes(status)) return false;
  const text = `${a?.title || ''} ${a?.detail || ''}`.toLowerCase();
  if(/tr[aá]nsito fluido|tr[aá]fico fluido|circulaci[oó]n normal|v[ií]a libre|se restablec|reabiert/.test(text)) return false;
  return /bloqueo|cierre|cerrad[ao]|sin paso|manifestantes|manifestaci[oó]n|protesta|toma de caseta|interrupci[oó]n/.test(text);
}

// Avisa cuando una preferencia de la cuenta esconde alertas sin que se note en los selectores.
function updateAhoraHiddenNote(){
  const box=document.getElementById('ahora-hidden-note'); if(!box) return;
  const bits=[];
  if(nfState.blockagesOnly) bits.push('«Solo bloqueos»');
  if(!nfState.road) bits.push('sin alertas viales');
  if(!nfState.security) bits.push('sin alertas de seguridad');
  if(myPosition && !radiusOff && userPreferences?.radius_km>0) bits.push('radio de '+userPreferences.radius_km+' km desde tu ubicación');
  if(!bits.length){ box.hidden=true; box.innerHTML=''; return; }
  box.hidden=false;
  box.innerHTML='<span><i class="fa-solid fa-filter"></i> Tienes activo: <b>'+bits.join(', ')+'</b>. Por eso ves menos alertas.</span><button type="button" class="pano-btn primary" onclick="clearHiddenAccountFilters()">Mostrar todo</button>';
}
function clearHiddenAccountFilters(){
  radiusOff=true; nfState.blockagesOnly=false; nfState.road=true; nfState.security=true;
  userPreferences={...userPreferences,blockages_only:false,categories:['road','security']};
  try{ localStorage.setItem('zero_vial_preferences',JSON.stringify(userPreferences)); }catch(e){}
  const set=(id,v)=>{ const el=document.getElementById(id); if(el) el.checked=v; };
  set('pref-blockages',false); set('pref-road',true); set('pref-security',true); set('nf-blockages',false);
  if(supabaseClient&&zeroVialUser){ supabaseClient.from('alert_preferences').update({blockages_only:false,categories:['road','security']}).eq('user_id',zeroVialUser.id).then(()=>{},()=>{}); }
  rebuildU();
}
function setBlockagesOnly(on) {
  nfState.blockagesOnly=!!on; panoType = 'all';
  rebuildU();
  trafficMessage(on ? 'Mostrando únicamente bloqueos y cierres.' : 'Filtro exclusivo de bloqueos desactivado.');
}
function setState(v) { uState = v; mirrorFiltersToControls(); rebuildU(); }
function setRange(v) { uRange = +v || 0; mirrorFiltersToControls(); rebuildU(); }
function setFeedSort(v) {
  uSort = v || 'recent';
  if(uSort === 'near' && !myPosition) trafficMessage('Activa el GPS para ordenar las alertas por cercanía.');
  rebuildU();
}
function sortVisibleAlerts(list) {
  const risk = a => (a.importante ? 100 : 0) + (a.category === 'security' ? 30 : 10) + (a.trafico === 'detenido' ? 20 : 0);
  const precision = a => ({punto:5,kilometro:4,zona:3,tramo:2,municipio:1,estado:0}[a.precision] ?? 0);
  return [...list].sort((a,b) => {
    if(uSort === 'near' && myPosition) return (alertDistanceKm(a) ?? Infinity) - (alertDistanceKm(b) ?? Infinity);
    if(uSort === 'risk') return risk(b) - risk(a) || new Date(b.time) - new Date(a.time);
    if(uSort === 'precision') return precision(b) - precision(a) || new Date(b.time) - new Date(a.time);
    return new Date(b.time) - new Date(a.time);
  });
}
function resetUserFilters() {
  uType='all'; uState=''; uRange=3; uSort='recent'; uSeverity='all'; panoType='all';
  nfState.road=true; nfState.security=true; nfState.blockagesOnly=false; nfState.redZone=false; nfState.roadRisk=false;
  document.querySelectorAll('.pl-filters input[type="checkbox"]:not(:disabled)').forEach(el => { el.checked=true; });
  const blockages=document.getElementById('nf-blockages'); if(blockages) blockages.checked=false;
  const values={ 'lp-state':'', 'lp-range':'3', 'feed-search':'', 'feed-sort':'recent' };
  Object.entries(values).forEach(([id,value]) => { const el=document.getElementById(id); if(el) el.value=value; });
  mirrorFiltersToControls(); rebuildU();
  trafficMessage('Filtros restablecidos.');
}
function matchesFilters(a) {
  if(uType !== 'all' && a.category !== uType) return false;
  if(!panoMatchesType(a)) return false;
  if(uSeverity !== 'all' && alertSeverity(a) !== uSeverity) return false;
  if(a.category === 'security' && !nfState.security) return false;
  if(a.category === 'road' && !nfState.road) return false;
  if(nfState.blockagesOnly && !isBlockageAlert(a)) return false;
  if(userPreferences?.severities?.length && !userPreferences.severities.includes(alertSeverity(a))) return false;
  if(uState && !((a.state || '').toLowerCase().includes(uState.toLowerCase()) || (a.location || '').toLowerCase().includes(uState.toLowerCase()))) return false;
  if(uRange > 0 && !isScheduledActive(a) && (Date.now() - new Date(a.time).getTime()) > uRange * 3600 * 1000) return false;
  if(myPosition && !radiusOff && userPreferences?.radius_km > 0) {
    const distance=alertDistanceKm(a);
    if(distance!==null && distance>Number(userPreferences.radius_km)) return false;
  }
  const qs = document.getElementById('feed-search');
  const q = (qs && qs.value || '').toLowerCase();
  if(q && !((a.title || '').toLowerCase().includes(q) || (a.location || '').toLowerCase().includes(q) || (a.state || '').toLowerCase().includes(q))) return false;
  return true;
}
function refreshCounters() {
  const requestedAlerts = alerts.filter(matchesFilters);
  const road = requestedAlerts.filter(a => a.category === 'road').length;
  const sec = requestedAlerts.filter(a => a.category === 'security').length;
  const imp = requestedAlerts.filter(a => a.importante).length;
  // El contador de bloqueos debe respetar los mismos filtros activos
  // (estado, periodo, categorías, severidad, radio y búsqueda), pero sin
  // depender del propio switch "Solo bloqueos".
  const blockages = alerts.filter(a => {
    const blockagesOnly = nfState.blockagesOnly;
    nfState.blockagesOnly = false;
    const matches = matchesFilters(a);
    nfState.blockagesOnly = blockagesOnly;
    return matches && isBlockageAlert(a);
  }).length;
  const redZones = criticalPoints.filter(p => riskPointType(p) === 'red_zone').length;
  const roadRisks = criticalPoints.filter(p => riskPointType(p) === 'road_risk').length;
  const set = (id, v) => { const el = document.getElementById(id); if(!el) return; el.textContent = v; };
  set('pc-total', road + sec); set('pc-road', road); set('pc-sec', sec); set('pc-imp', imp);
  set('nc-road', road); set('nc-sec', sec); set('nc-blockages', blockages); set('nc-imp', redZones); set('nc-risk', roadRisks);
}
function rebuildU() {
  try { updateAhoraHiddenNote(); } catch(e) {}
  const fl = document.getElementById('feed-list');
  const fe = document.getElementById('feed-empty');
  const em = document.getElementById('feed-empty-msg');
  const vis = alerts.filter(matchesFilters);
  if(!map.hasLayer(alertAreaLayer)) map.addLayer(alertAreaLayer);
  if(!map.hasLayer(markers)) map.addLayer(markers);
  markers.clearLayers();
  alertAreaLayer.clearLayers();
  vis.forEach(a => addMarkerToMap(a));
  renderRiskPoints(uState);
  if(nfState.redZone || nfState.roadRisk) { if(!map.hasLayer(staticLayer)) map.addLayer(staticLayer); }
  else if(map.hasLayer(staticLayer)) map.removeLayer(staticLayer);
  if(fl) {
    let note = document.getElementById('feed-active-filter');
    if(!note) { note = document.createElement('div'); note.id = 'feed-active-filter'; note.style.cssText = 'display:none;margin:0 0 8px;padding:6px 9px;border-radius:9px;font-size:11px;background:rgba(251,191,36,.12);border:1px solid rgba(251,191,36,.3);color:#FBBF24'; fl.parentNode.insertBefore(note, fl); }
    const bits = [];
    if(panoType !== 'all') bits.push((PANO_TYPES.find(t => t.key === panoType) || {}).label || panoType);
    if(uSeverity !== 'all') bits.push('prioridad ' + ({critical:'crítica',high:'alta',medium:'media'}[uSeverity] || uSeverity));
    note.style.display = bits.length ? 'block' : 'none';
    note.innerHTML = bits.length ? 'Filtro de Ahora activo: <b>' + bits.join(' · ') + '</b> · <a href="#" onclick="clearAhoraExtras();return false" style="color:inherit;text-decoration:underline">quitar</a>' : '';
  }
  if(fl) { fl.innerHTML = ''; sortVisibleAlerts(vis).forEach(a => fl.appendChild(makeAlertCard(a))); }
  if(fe) fe.style.display = vis.length ? 'none' : 'block';
  {
    // Si no hay alertas en absoluto, "Restablecer filtros" no ayuda: se ofrece reintentar la sincronización.
    const rr=document.querySelector('#feed-empty .empty-reset:not(#feed-retry)'), rb=document.getElementById('feed-retry');
    const noData=!alerts.length;
    if(rr) rr.style.display = noData ? 'none' : '';
    if(rb) rb.style.display = noData ? '' : 'none';
  }
  if(em) {
    const syncAge=centralWorkerLastSuccess ? Math.max(0,Math.round((Date.now()-new Date(centralWorkerLastSuccess).getTime())/60000)) : null;
    const syncCopy=syncAge===null?'':' Última sincronización: '+(syncAge<1?'hace menos de un minuto':`hace ${syncAge} min`)+'.';
    em.textContent = vis.length ? '' : (alerts.length ? 'No hay alertas que coincidan con tus filtros. Amplía el periodo o selecciona Todo México.' : centralWorkerHealthy ? 'Sin incidencias disponibles en este momento.'+syncCopy : centralWorkerState==='running' ? 'Las fuentes se están sincronizando. Intenta nuevamente en unos momentos.' : 'No fue posible confirmar la sincronización. La información puede estar desactualizada.');
  }
  refreshCounters();
  if(document.body.classList.contains('user-mode')) {
    renderPanorama();
    if(appView === 'ahora') scheduleNowAlerts(0);
  }
}

async function retryFeed(btn) {
  if(btn) { btn.disabled=true; btn.classList.add('is-busy'); }
  try { await refreshCentralWorkerHealth(); await loadCentralAlerts(); }
  catch(e) { try{ log('No se pudo reintentar la sincronización','err'); }catch(_){} }
  finally { if(btn) { btn.disabled=false; btn.classList.remove('is-busy'); } }
}

function alertSeverity(a) {
  if(a && a.scheduled) return scheduledHasRoadImpact(a) && ['high','critical'].includes(a.severity_level) ? 'high' : 'medium';
  if(a.importante || (isBlockageAlert(a) && a.trafico === 'detenido')) return 'critical';
  if(a.category === 'security' || isBlockageAlert(a) || a.trafico === 'detenido') return 'high';
  return 'medium';
}
function locationQuality(a) {
  if(!hasAlertPoint(a)) return {label:'Ubicación pendiente de verificar',cls:'low'};
  if(locationTier(a) === 'area') return {label:'Zona aproximada · sin pin exacto',cls:'low'};
  const score=Number(a.location_confidence)||0;
  if(score >= .82 && ['punto','carretera','kilometro'].includes(a.precision)) return {label:'Precisión alta',cls:''};
  if(score >= .58 && a.precision !== 'estado') return {label:'Precisión media',cls:''};
  return {label:'Ubicación aproximada',cls:'low'};
}
function buildAlertCenterStates(source=alerts) {
  const sel=document.getElementById('acn-state'); if(!sel) return;
  const states=[...new Set(source.map(a=>a.state).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
  sel.innerHTML='<option value="">Todo México</option>'+states.map(s=>`<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join('');
  setSel('acn-state',uState);
}
function renderDiagnostics() {
  const box=document.getElementById('diag-grid'); if(!box) return;
  const s=centralWorkerStats||{};
  const values=Object.keys(s).length?[
    ['Recibidas',s.received??0],['Analizadas',s.analyzed??0],['Insertadas',s.inserted??0],
    ['Sin ubicación',s.no_location??0],['Éxito ubicación',(s.location_success_rate_pct??0)+'%'],['Retraso fuente',(s.avg_source_delay_min??0)+' min']
  ]:[
    ['Recibidas',diagnostics.received],['Antiguas descartadas',diagnostics.old],['Ruido descartado',diagnostics.noise],
    ['Consultas IA',diagnostics.ia],['Alertas aceptadas',diagnostics.accepted],['Sin ubicación',diagnostics.noLocation]
  ];
  box.innerHTML=values.map(([label,value])=>`<div class="diag-card"><b>${value}</b><span>${label}</span></div>`).join('');
}
function alertCenterRanking(targetId, entries, emptyLabel) {
  const box=document.getElementById(targetId); if(!box) return;
  const rows=entries.sort((a,b)=>b[1]-a[1]).slice(0,5);
  if(!rows.length){ box.innerHTML=`<div class="acn-empty" style="padding:16px">${escapeHtml(emptyLabel)}</div>`; return; }
  const max=Math.max(...rows.map(x=>x[1]),1);
  box.innerHTML=rows.map(([label,value])=>`<div class="acn-rank-row"><span class="acn-rank-label" title="${escapeHtml(label)}">${escapeHtml(label)}</span><b>${value}</b><span class="acn-rank-bar"><i style="width:${Math.max(6,value/max*100)}%"></i></span></div>`).join('');
}
function renderAlertCenterAnalytics(visible,hours) {
  const caption=document.getElementById('acn-analysis-caption');
  const days=Math.round(hours/24);
  const windowText=hours>=24?`${days} día${days===1?'':'s'}`:hours===1?'hora':`${hours} horas`;
  if(caption) caption.textContent=`${visible.length} alerta${visible.length===1?'':'s'} · ${windowText} · datos del filtro actual`;
  const countBy=(items,keyFn)=>items.reduce((out,item)=>{ const key=keyFn(item)||'Sin identificar'; out[key]=(out[key]||0)+1; return out; },{});
  const states=countBy(visible,a=>a.state||'Sin estado');
  const sources=countBy(visible,a=>alertSourceLabel(a).replace(/^Fuente:\s*/i,'')||'Sin identificar');
  alertCenterRanking('acn-state-ranking',Object.entries(states),'No hay estados para mostrar.');
  alertCenterRanking('acn-source-ranking',Object.entries(sources),'No hay fuentes para mostrar.');
  if(typeof Chart==='undefined') return;
  ['acn-trend-chart','acn-category-chart','acn-quality-chart'].forEach(id=>{ if(chartInstances[id]){ chartInstances[id].destroy(); delete chartInstances[id]; } });
  const dark=document.body.classList.contains('dark-mode'), text=dark?'#CBD5E1':'#667085', grid=dark?'rgba(148,163,184,.12)':'rgba(71,84,103,.10)';
  const end=Date.now(), bins=hours<=1?6:hours<=24?8:12, binMs=hours*3600000/bins;
  const trend=Array.from({length:bins},()=>0);
  visible.forEach(a=>{ const age=end-new Date(a.time).getTime(), index=bins-1-Math.floor(age/binMs); if(index>=0&&index<bins) trend[index]++; });
  const labels=trend.map((_,i)=>{ const date=new Date(end-(bins-1-i)*binMs); return hours>=24?date.toLocaleDateString('es-MX',{day:'2-digit',month:'short'}):date.toLocaleTimeString('es-MX',{hour:'2-digit',minute:'2-digit'}); });
  const common={responsive:true,maintainAspectRatio:false,animation:{duration:250},plugins:{legend:{labels:{color:text,font:{size:10},boxWidth:10}}}};
  const trendCanvas=document.getElementById('acn-trend-chart');
  if(trendCanvas) chartInstances['acn-trend-chart']=new Chart(trendCanvas,{type:'line',data:{labels,datasets:[{label:'Alertas',data:trend,borderColor:'#1570EF',backgroundColor:'rgba(21,112,239,.13)',fill:true,tension:.35,pointRadius:2}]},options:{...common,plugins:{legend:{display:false}},scales:{x:{ticks:{color:text,font:{size:9}},grid:{display:false}},y:{beginAtZero:true,ticks:{color:text,precision:0},grid:{color:grid}}}}});
  const categoryCanvas=document.getElementById('acn-category-chart');
  const categories=[visible.filter(a=>a.category==='road'&&!isBlockageAlert(a)).length,visible.filter(a=>a.category==='security').length,visible.filter(isBlockageAlert).length];
  if(categoryCanvas) chartInstances['acn-category-chart']=new Chart(categoryCanvas,{type:'doughnut',data:{labels:['Viales','Seguridad','Bloqueos'],datasets:[{data:categories,backgroundColor:['#1570EF','#EF4444','#F59E0B'],borderWidth:0}]},options:{...common,cutout:'62%',plugins:{legend:{position:'bottom',labels:{color:text,font:{size:9},boxWidth:9}}}}});
  const qualityCanvas=document.getElementById('acn-quality-chart');
  const quality=[visible.filter(a=>alertSeverity(a)==='critical').length,visible.filter(a=>alertSeverity(a)==='high').length,visible.filter(a=>alertSeverity(a)==='medium').length,visible.filter(a=>(Number(a.location_confidence)||0)<.58).length];
  if(qualityCanvas) chartInstances['acn-quality-chart']=new Chart(qualityCanvas,{type:'bar',data:{labels:['Crítica','Alta','Media','Ubic. aprox.'],datasets:[{data:quality,backgroundColor:['#EF4444','#F97316','#F59E0B','#38BDF8'],borderRadius:5}]},options:{...common,indexAxis:'y',plugins:{legend:{display:false}},scales:{x:{beginAtZero:true,ticks:{color:text,precision:0},grid:{color:grid}},y:{ticks:{color:text,font:{size:9}},grid:{display:false}}}}});
}
function toggleAlertCenterAnalytics(button) {
  const section=button?.closest('.acn-analytics'); if(!section) return;
  const open=section.classList.toggle('open');
  button.setAttribute('aria-expanded',String(open));
  const label=button.querySelector('span'); if(label) label.textContent=open?'Ocultar gráficas':'Mostrar gráficas';
  if(open) requestAnimationFrame(()=>Object.values(chartInstances).forEach(chart=>chart?.resize?.()));
}
function alertDetailDisplay(a) {
  const title=String(a?.title || '').trim();
  let detail=String(a?.detail || '').trim();
  if (!detail) return 'Sin descripción adicional.';
  const normalize=value=>normAcc(String(value || '')).replace(/[.!?:;]+$/g,'').trim();
  const t=normalize(title), d=normalize(detail);
  if (t && d.startsWith(t)) detail=detail.slice(title.length).replace(/^[\s\-–—:;,.]+/,'').trim();
  if (!detail || normalize(detail)===t) return 'Sin descripción adicional.';
  return detail;
}

let acnRenderSeq=0;
async function renderAlertCenter() {
  const list=document.getElementById('acn-list'); if(!list) return;
  const seq=++acnRenderSeq;
  const hours=uRange;
  let source=alerts;
  if(hours>24){ try { source=await ensureHistoricalAlerts(); } catch(e) { source=alerts; } }
  if(seq !== acnRenderSeq) return;
  buildAlertCenterStates(source); renderDiagnostics();
  const visible=source.filter(matchesFilters  ).sort((a,b)=>{
    const tb=new Date(b.time).getTime()||0, ta=new Date(a.time).getTime()||0;
    if(panoSort==='recent') return tb-ta;
    return (panoRiskScore(b)-panoRiskScore(a)) || (tb-ta);
  });
  const nowMeta=document.getElementById('ahora-alerts-meta');
  if(nowMeta) nowMeta.textContent = visible.length ? `${visible.length} alerta${visible.length===1?'':'s'} para estos filtros` : '0 resultados';
  renderAlertCenterAnalytics(visible,hours);
  if(!visible.length){list.innerHTML='<div class="acn-empty"><i class="fa-solid fa-inbox"></i><p>No hay alertas para estos filtros.</p></div>';return;}
  const MAX_ACN=200, shown=visible.slice(0,MAX_ACN);
  const more=visible.length>MAX_ACN?`<div class="acn-empty" style="padding:12px">Mostrando las ${MAX_ACN} más recientes de ${visible.length}. Acota el periodo o los filtros para ver el resto.</div>`:'';
  const sevMeta={critical:['Prioridad crítica','#EF4444'],high:['Prioridad alta','#F97316'],medium:['Prioridad media','#F59E0B']};
  list.innerHTML=more+shown.map(a=>{
    const level=alertSeverity(a),meta=sevMeta[level],loc=locationQuality(a),distance=alertDistanceKm(a);
    const locTitle=hasAlertPoint(a) ? loc.label+(estimatedRadiusMeters(a)?' ('+Math.round((Number(a.location_confidence)||0)*100)+'%) · radio '+estimatedRadiusLabel(a):'') : loc.label;
    return `<article class="acn-card" style="--sev:${meta[1]}" aria-label="${meta[0]}: ${escapeHtml(a.title || 'Incidente')}">
      <div class="acn-card-top">${isImportantSecurity(a)?'<span class="acn-badge acn-imp"><i class="fa-solid fa-triangle-exclamation"></i> Importante</span>':''}${a.km?`<span class="acn-badge" style="--sev:#1570EF">km ${a.km}</span>`:''}<time><i class="fa-regular fa-clock"></i> ${reportedTimeLabel(a.time)}</time></div>
      <h3>${escapeHtml(a.title || 'Incidente')}</h3><p>${escapeHtml(alertDetailDisplay(a))}</p>
      <div class="acn-card-foot" title="${escapeHtml(locTitle)}"><i class="fa-solid fa-location-dot" style="color:#EF4444"></i><span>${escapeHtml(a.location||'Ubicación aproximada')}</span>${locationTier(a)==='exact'?'':`<em class="acn-approx" title="${escapeHtml(precisionLabel(a))}">${locationTier(a)==='area'?'Ubicación aproximada':'Sin ubicación exacta'}</em>`}${distance==null?'':`<b>· ${distance<10?distance.toFixed(1):Math.round(distance)} km${locationTier(a)==='area'?' aprox.':''}</b>`}<span class="source">${escapeHtml(alertSourceLabel(a))}</span>${hasAlertPoint(a) ? `<button class="acn-map" onclick="showCenterAlertOnMap(${a.id})" title="${locationTier(a)==='area'?'Ver zona':'Ver en mapa'}" aria-label="${locationTier(a)==='area'?'Ver zona':'Ver en mapa'}"><i class="fa-solid fa-location-arrow"></i></button>` : ''}</div>
    </article>`;
  }).join('');
}
function openAlertCenter(){
  showAhoraView();
  scheduleNowAlerts(0);
  const block=document.getElementById('ahora-alerts-block');
  if(block) setTimeout(() => { try { block.scrollIntoView({behavior:'smooth',block:'start'}); } catch(e) {} }, 90);
}
function closeAlertCenter(){}
function showCenterAlertOnMap(id){
  const a=findAlertById(id); if(!hasAlertPoint(a))return;
  closeAlertCenter(); showMapView(); showAlertFocus(a);
  // El mapa estaba oculto (display:none) en la vista "Ahora", así que Leaflet
  // todavía tiene el tamaño de contenedor viejo. Si centramos antes de que
  // invalidateSize() recalcule ese tamaño, el mapa se queda donde estaba.
  // Esperamos un frame, invalidamos el tamaño y recién entonces volamos al punto.
  requestAnimationFrame(() => {
    map.invalidateSize();
    flyToAlert(a,14);
  });
}
function openModal(id) { const m = document.getElementById(id); if(m) m.classList.add('open'); }
function closeModal(id) { const m = document.getElementById(id); if(m) m.classList.remove('open'); }
document.querySelectorAll('.u-modal').forEach(m => m.addEventListener('click', ev => {
  if(ev.target === m) {
    m.classList.remove('open');
  }
}));

// === REPORTAR INCIDENTE (ASISTENTE DE 4 PASOS) ===
const ENTRY_STEP_NAMES = ['Tipo de incidente', 'Ubicación', 'Gravedad, carril y acción', 'Confirmar'];
const ENTRY_SUBTYPES = {
  road: ['Accidente', 'Choque múltiple', 'Vehículo averiado', 'Bloqueo / cierre', 'Obras / mantenimiento', 'Tráfico intenso', 'Bache', 'Clima / vía (niebla, lluvia, derrumbe)', 'Otro'],
  security: ['Asalto / robo', 'Ataque armado', 'Bloqueo / manifestación', 'Operativo policial', 'Vehículo sospechoso', 'Otro']
};
const ENTRY_SEVERITY_LABELS = { info: 'Informativa', precaucion: 'Precaución', importante: 'Importante (alto riesgo)' };
const ENTRY_TRAFFIC_LABELS = { fluido: 'Flujo normal', moderado: 'Moderado / reducción de carriles', detenido: 'Detenido / bloqueo total' };
let entryStep = 1;
let entryTitleAuto = true;
let entryPublishing = false;

function entryEl(id) { return document.getElementById(id); }

function buildEntryStates() {
  const sel = entryEl('ent-state'); if(!sel) return;
  sel.innerHTML = '<option value="">— Sin estado —</option>';
  MEXICO_STATES.forEach(s => { const o = document.createElement('option'); o.value = s; o.textContent = s; sel.appendChild(o); });
}

function fillEntrySubtypes(cat) {
  const sel = entryEl('fz-g-sub'); if(!sel) return;
  const list = ENTRY_SUBTYPES[cat] || ENTRY_SUBTYPES.road;
  sel.innerHTML = '';
  list.forEach(value => {
    const o = document.createElement('option');
    o.value = value; o.textContent = value; sel.appendChild(o);
  });
}

function suggestEntryTitle(force) {
  const title = entryEl('ent-title'); if(!title) return;
  if(!force && !entryTitleAuto) return;
  if(force && !entryTitleAuto && title.value.trim()) return;
  const sub = (entryEl('fz-g-sub') || {}).value || '';
  const loc = ((entryEl('ent-loc') || {}).value || '').trim();
  if(!sub) return;
  title.value = sub + (loc ? ' en ' + loc : '');
  entryTitleAuto = true;
}

function setEntryCat(cat) {
  cat = cat === 'security' ? 'security' : 'road';
  const select = entryEl('ent-cat');
  const prevCat = select ? select.value : '';
  if(select) select.value = cat;
  document.querySelectorAll('#entry-modal .ent-seg-btn').forEach(btn => {
    const on = btn.dataset.cat === cat;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const modal = entryEl('entry-modal'); if(modal) modal.classList.toggle('ent-security', cat === 'security');
  if(cat === 'security') {
    const lane = entryEl('fz-g-lane'); if(lane) lane.value = 'No aplica';
    const traffic = entryEl('ent-trafico');
    if(traffic) { traffic.value = ''; delete traffic.dataset.fzAuto; }
  }
  const subtype = entryEl('fz-g-sub');
  if(prevCat !== cat || !subtype || !subtype.options.length) fillEntrySubtypes(cat);
  suggestEntryTitle();
}

function setEntrySeverity(value) {
  if(!ENTRY_SEVERITY_LABELS[value]) value = 'precaucion';
  const input = entryEl('fz-g-sev'); if(input) input.value = value;
  document.querySelectorAll('#entry-modal .ent-sev-btn').forEach(btn => {
    const on = btn.dataset.sev === value;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const imp = entryEl('ent-imp'); if(imp) imp.checked = value === 'importante';
}

function syncEntryDetail() {
  if(window.Fusion && Fusion.guided && typeof Fusion.guided.composeDetail === 'function') {
    try { Fusion.guided.composeDetail(); } catch(e) {}
  }
}

function clearEntryError() {
  const box = entryEl('ent-error'); if(!box) return;
  box.classList.remove('show');
  const text = box.querySelector('span'); if(text) text.textContent = '';
}

function showEntryError(message) {
  const box = entryEl('ent-error'); if(!box) return;
  const text = box.querySelector('span'); if(text) text.textContent = message;
  box.classList.add('show');
  const card = document.querySelector('#entry-modal .u-modal-card');
  if(card) card.scrollTop = 0;
}

function entryShowStep(step) {
  entryStep = Math.max(1, Math.min(4, Number(step) || 1));
  document.querySelectorAll('#entry-modal .ent-step').forEach(section => {
    const on = Number(section.dataset.step) === entryStep;
    section.classList.toggle('active', on);
    section.setAttribute('aria-hidden', on ? 'false' : 'true');
  });
  document.querySelectorAll('#entry-modal .ent-progress-seg').forEach((seg, index) => {
    seg.classList.toggle('done', index < entryStep - 1);
    seg.classList.toggle('active', index === entryStep - 1);
  });
  const count = entryEl('ent-step-count'); if(count) count.textContent = `Paso ${entryStep} de 4`;
  const name = entryEl('ent-step-name'); if(name) name.textContent = ENTRY_STEP_NAMES[entryStep - 1];
  const back = entryEl('ent-back');
  if(back) {
    back.disabled = false;
    back.innerHTML = entryStep === 1 ? 'Cancelar' : '<i class="fa-solid fa-arrow-left"></i> Atrás';
  }
  const next = entryEl('ent-next');
  if(next) {
    next.disabled = false;
    next.innerHTML = entryStep === 4 ? '<i class="fa-solid fa-paper-plane"></i> Publicar alerta' : 'Continuar <i class="fa-solid fa-arrow-right"></i>';
  }
  clearEntryError();
  const card = document.querySelector('#entry-modal .u-modal-card');
  if(card) card.scrollTop = 0;
}

function focusEntryStep() {
  const section = document.querySelector('#entry-modal .ent-step.active');
  if(!section) return;
  const target = section.querySelector('input:not([type="hidden"]):not(.ent-hidden), select:not(.ent-hidden), textarea');
  if(target) target.focus();
}

function entryValidateStep(step) {
  if(step === 1) {
    const sub = entryEl('fz-g-sub');
    if(!sub || !sub.value) { showEntryError('Selecciona el tipo de incidente para continuar.'); return false; }
    suggestEntryTitle();
    return true;
  }
  if(step === 2) {
    const loc = ((entryEl('ent-loc') || {}).value || '').trim();
    if(!loc) { showEntryError('Escribe una ubicación para continuar.'); return false; }
    suggestEntryTitle();
    return true;
  }
  if(step === 3) {
    syncEntryDetail();
    const detail = ((entryEl('ent-detail') || {}).value || '').trim();
    if(detail.length < 15) { showEntryError('Agrega una descripción breve o selecciona carril/acción para generar el detalle.'); return false; }
    return true;
  }
  return true;
}

function renderEntrySummary() {
  const summary = entryEl('ent-summary'); if(!summary) return;
  syncEntryDetail();
  if(!((entryEl('ent-title') || {}).value || '').trim()) { entryTitleAuto = true; suggestEntryTitle(true); }
  const cat = (entryEl('ent-cat') || {}).value || 'road';
  const sub = (entryEl('fz-g-sub') || {}).value || 'Sin especificar';
  const title = ((entryEl('ent-title') || {}).value || '').trim() || '—';
  const loc = ((entryEl('ent-loc') || {}).value || '').trim();
  const state = (entryEl('ent-state') || {}).value || '';
  const sev = (entryEl('fz-g-sev') || {}).value || 'precaucion';
  const lane = (entryEl('fz-g-lane') || {}).value || 'No aplica';
  const action = (entryEl('fz-g-act') || {}).value || 'No aplica';
  const traffic = (entryEl('ent-trafico') || {}).value || '';
  const detail = ((entryEl('ent-detail') || {}).value || '').trim() || '—';
  const rows = [
    ['Tipo', `${cat === 'security' ? 'Seguridad' : 'Vial'} · ${sub}`],
    ['Título', title],
    ['Ubicación', [loc, state].filter(Boolean).join(' · ') || '—'],
    ['Gravedad', ENTRY_SEVERITY_LABELS[sev] || sev],
    ['Carril', cat === 'security' ? 'No aplica' : lane],
    ['Acción', action],
    ['Tráfico', cat === 'security' ? 'No aplica' : (ENTRY_TRAFFIC_LABELS[traffic] || 'Sin dato')],
    ['Detalle', detail]
  ];
  summary.innerHTML = rows.map(row => `<div class="ent-summary-row"><span>${escapeHtml(row[0])}</span><b>${escapeHtml(row[1])}</b></div>`).join('');
}

async function entryPublish() {
  if(entryPublishing) return;
  clearEntryError();
  syncEntryDetail();
  if(!((entryEl('ent-title') || {}).value || '').trim()) { entryTitleAuto = true; suggestEntryTitle(true); }
  const title = ((entryEl('ent-title') || {}).value || '').trim();
  const loc = ((entryEl('ent-loc') || {}).value || '').trim();
  const detail = ((entryEl('ent-detail') || {}).value || '').trim();
  if(title.length < 8) { entryShowStep(1); showEntryError('El título debe tener al menos 8 caracteres.'); return; }
  if(!loc) { entryShowStep(2); showEntryError('Escribe una ubicación para continuar.'); return; }
  if(detail.length < 15) { entryShowStep(3); showEntryError('Agrega una descripción breve o selecciona carril/acción para generar el detalle.'); return; }
  const btn = entryEl('ent-next');
  const back = entryEl('ent-back');
  entryPublishing = true;
  if(btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Publicando...'; }
  if(back) back.disabled = true;
  try {
    const ok = await submitEntryAlert();
    if(ok === false && btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Publicar alerta';
      if(back) back.disabled = false;
    }
  } catch(e) {
    showEntryError('No se pudo publicar la alerta. Intenta de nuevo.');
    if(btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Publicar alerta'; }
    if(back) back.disabled = false;
  } finally {
    entryPublishing = false;
  }
}

async function entryNext() {
  if(entryPublishing) return;
  if(entryStep < 4) {
    if(!entryValidateStep(entryStep)) return;
    entryShowStep(entryStep + 1);
    if(entryStep === 4) renderEntrySummary();
    else focusEntryStep();
    return;
  }
  await entryPublish();
}

function entryBack() {
  if(entryPublishing) return;
  if(entryStep === 1) { closeEntryModal(); return; }
  entryShowStep(entryStep - 1);
  focusEntryStep();
}

function bindEntryWizard() {
  const title = entryEl('ent-title');
  if(title && !title.__entBound) {
    title.__entBound = true;
    title.addEventListener('input', () => { entryTitleAuto = false; });
  }
  const loc = entryEl('ent-loc');
  if(loc && !loc.__entBound) {
    loc.__entBound = true;
    loc.addEventListener('input', () => { if(entryTitleAuto) suggestEntryTitle(); });
  }
  const sub = entryEl('fz-g-sub');
  if(sub && !sub.__entBound) {
    sub.__entBound = true;
    sub.addEventListener('change', () => { if(entryTitleAuto) suggestEntryTitle(); });
  }
  const traffic = entryEl('ent-trafico');
  if(traffic && !traffic.__entBound) {
    traffic.__entBound = true;
    traffic.addEventListener('change', () => { traffic.dataset.fzAuto = 'manual'; });
  }
}

function openEntryModal() {
  buildEntryStates();
  bindEntryWizard();
  const cur = (entryEl('lp-state') || {}).value;
  const es = entryEl('ent-state'); if(cur && es) es.value = cur;
  ['ent-title', 'ent-loc', 'ent-detail'].forEach(id => { const e = entryEl(id); if(e) e.value = ''; });
  const imp = entryEl('ent-imp'); if(imp) imp.checked = false;
  const lane = entryEl('fz-g-lane'); if(lane) lane.value = 'No aplica';
  const action = entryEl('fz-g-act'); if(action) action.value = 'No aplica';
  const traffic = entryEl('ent-trafico');
  if(traffic) { traffic.value = ''; delete traffic.dataset.fzAuto; }
  entryTitleAuto = true;
  entryPublishing = false;
  setEntryCat('road');
  setEntrySeverity('precaucion');
  entryShowStep(1);
  openModal('entry-modal');
  setTimeout(() => { const t = entryEl('ent-title'); if(t) t.focus(); }, 60);
}

function closeEntryModal() { closeModal('entry-modal'); }

async function submitEntryAlert() {
  const title = (entryEl('ent-title').value || '').trim();
  const cat = entryEl('ent-cat').value;
  const lugar = (entryEl('ent-loc').value || '').trim();
  if(!title || !lugar) { showEntryError('Completa título, categoría y ubicación.'); log('Completa título, categoría y ubicación.', 'warn'); return false; }
  const estado = entryEl('ent-state').value;
  const trafico = entryEl('ent-trafico').value || null;
  const detalle = (entryEl('ent-detail').value || '').replace(/\s+/g, ' ').trim().slice(0, 280);
  if(title.length < 8 || detalle.length < 15) { showEntryError('Agrega un título claro y una descripción de al menos 15 caracteres.'); log('Agrega un título claro y una descripción de al menos 15 caracteres.', 'warn'); return false; }
  const importante = entryEl('ent-imp').checked;
  const g = await geocodeBest(lugar, { expectedState: estado, snapToRoad: cat === 'road' });
  if(!g) { showEntryError('No se localizó la ubicación. Prueba con una ciudad, carretera o punto de referencia.'); log('📍 No se localizó la ubicación.', 'err'); return false; }
  if(!isInMexico(g.lat, g.lon)) { showEntryError('La ubicación está fuera de México.'); log('🚫 Ubicación fuera de México.', 'warn'); return false; }
  const isOperator = document.body.classList.contains('operator-mode');
  const manualPrecision = g.roadSnapped ? 'carretera' : (g.approximate || g.locationType === 'city_fallback' ? 'zona' : 'punto');
  const obj = { id: Date.now(), lat: g.lat, lon: g.lon, category: cat, title, location: lugar, state: estado, precision: manualPrecision, location_confidence: g.confidence || 0.5, location_provider: g.provider || 'local', road_snapped: !!g.roadSnapped, time: new Date(), trafico: cat === 'road' ? trafico : null, detail: detalle, importante, source_type: isOperator ? 'operator' : 'community', source_name: isOperator ? 'Zero Vial' : 'Comunidad', verification_status: isOperator ? 'verified' : 'unverified', confirmations: 0, liked: false };
  alerts.push(obj); addMarkerToMap(obj); updateLists(); persistAlerts();
  log(`✅ ALERTA MANUAL [${cat}]: ${title} @ ${g.lat.toFixed(4)}, ${g.lon.toFixed(4)}`, 'success');
  closeEntryModal();
  if(importante) notifyImportant(obj);
  return true;
}

// === DIRECTORIO DE EMERGENCIAS ===
let dirCat = 'todos';
function openDirModal() { fillDirChips(); renderDirGrid(); openModal('dir-modal'); }
function fillDirChips() {
  const wrap = document.getElementById('dir-chips'); if(!wrap) return;
  const cats = [];
  directoryData.forEach(g => { if(g.category && cats.indexOf(g.category) === -1) cats.push(g.category); });
  let html = '<button class="dir-chip' + (dirCat === 'todos' ? ' active' : '') + '" data-cat="todos" onclick="setDirCat(\'todos\')">Todos</button>';
  cats.forEach(c => { html += '<button class="dir-chip' + (dirCat === c ? ' active' : '') + '" data-cat="' + c.replace(/"/g, '&quot;') + '" onclick="setDirCat(this.dataset.cat)">' + c.replace(/[^\wáéíóúñü ]/gi, '').trim() + '</button>'; });
  wrap.innerHTML = html;
}
function setDirCat(cat) { dirCat = cat; renderDirGrid(); }
function renderDirGrid() {
  const g = document.getElementById('dir-grid'); if(!g) return;
  const chips = document.querySelectorAll('#dir-chips .dir-chip');
  chips.forEach(c => c.classList.toggle('active', c.dataset.cat === dirCat));
  g.innerHTML = '';
  const groups = dirCat === 'todos' ? directoryData : directoryData.filter(x => x.category === dirCat);
  groups.forEach(grp => grp.contacts.forEach(c => {
    const catLabel = grp.category.replace(/[^\wáéíóúñü ]/gi, '').trim();
    const free = ['911', '088', '089', '078'].indexOf(c.phone) !== -1;
    const digits = String(c.phone).replace(/\D/g, '');
    const card = document.createElement('div'); card.className = 'dir-card';
    card.innerHTML = `<div class="dir-card-top"><span>${catLabel}</span><span class="dir-free"><i class="fa-solid fa-phone-volume"></i> ${free ? 'Gratuito' : 'Directo'}</span></div>
      <div class="dir-name">${c.name}</div>
      <div class="dir-num${digits.length > 4 ? ' small' : ''}">${digits}</div>
      <div class="dir-btns"><button class="dir-call" onclick="dirCall('${c.phone}')"><i class="fa-solid fa-phone"></i> Marcar</button><button class="dir-copy" onclick="dirCopy('${c.phone}')"><i class="fa-solid fa-copy"></i> Copiar</button></div>`;
    g.appendChild(card);
  }));
}
function dirCall(p) { window.location.href = 'tel:' + String(p).replace(/\D/g, ''); }
function dirCopy(p) { navigator.clipboard.writeText(String(p)); }

// === CLIMA VIAL EN TRAMOS CARRETEROS ===
const WEATHER_TRAMOS = [
  { badge: 'MEX-57D', conc: 'Red Federal (CAPUFE)', name: 'Autopista México–Querétaro', tramo: 'Tepotzotlán km 43 → Palmillas km 148', state: 'México / Querétaro', lat: 19.71, lon: -99.23 },
  { badge: 'MEX-45D', conc: 'Red Federal (CAPUFE)', name: 'Autopista Querétaro–Celaya', tramo: 'Querétaro km 0 → Celaya km 52', state: 'Querétaro / Guanajuato', lat: 20.53, lon: -100.42 },
  { badge: 'MEX-57D', conc: 'Red Federal (CAPUFE)', name: 'Autopista Querétaro–S.L.P.', tramo: 'Palmillas km 148 → San Luis Potosí', state: 'Querétaro / SLP', lat: 21.47, lon: -100.42 },
  { badge: 'MEX-150D', conc: 'Red Federal (CAPUFE)', name: 'Autopista México–Puebla', tramo: 'San Martín km 91 → Puebla km 125', state: 'Puebla', lat: 19.27, lon: -98.35 },
  { badge: 'MEX-150D', conc: 'Red Federal (CAPUFE)', name: 'Autopista Puebla–Orizaba', tramo: 'Esperanza km 217 → Cumbres de Maltrata km 231', state: 'Puebla / Veracruz', lat: 18.92, lon: -97.35 },
  { badge: 'MEX-95D', conc: 'Red Federal (CAPUFE)', name: 'Autopista Cuernavaca–Acapulco', tramo: 'Alpuyeca km 115 → La Venta km 365', state: 'Morelos / Guerrero', lat: 17.55, lon: -99.50 },
  { badge: 'MEX-85D', conc: 'Red Federal (CAPUFE)', name: 'Autopista Monterrey–Nuevo Laredo', tramo: 'Apodaca km 32 → Nuevo Laredo km 221', state: 'Nuevo León', lat: 26.42, lon: -99.72 },
  { badge: 'MEX-40D', conc: 'Concesión privada (CAMS · ROADIS)', name: 'Autopista Saltillo–Monterrey', tramo: 'Ojo Caliente km 35 → Monterrey km 103', state: 'Coahuila / NL', lat: 25.62, lon: -100.87 },
  { badge: 'MEX-40D', conc: 'Red Federal (CAPUFE)', name: 'Autopista Mazatlán–Durango', tramo: 'Mazatlán km 0 → Puente Baluarte km 157', state: 'Sinaloa / Durango', lat: 23.75, lon: -105.75 },
  { badge: 'MEX-1D', conc: 'Red Federal (CAPUFE)', name: 'Autopista Tijuana–Ensenada', tramo: 'Tijuana km 0 → Ensenada km 95', state: 'Baja California', lat: 31.97, lon: -116.73 }
];
let wmFilter = 'all'; let weatherMarker = null; let wmLoading = false;
function weatherStateOf(w) {
  const c = w && w.code != null ? w.code : 0; const p = (w && w.precip) || 0;
  if(c >= 95) return { key: 'sev', label: 'TORMENTA ELÉCTRICA · EVITA EL TRAMO', cls: 'w-sev', icon: '⛈️' };
  if(c >= 71 && c <= 77) return { key: 'sev', label: 'NEVADA · ALTA PRECAUCIÓN', cls: 'w-sev', icon: '🌨️' };
  if(c === 45 || c === 48 || (w && w.vis != null && w.vis > 0 && w.vis < 1.2)) return { key: 'alert', label: 'NIEBLA DENSA · PRECAUCIÓN', cls: 'w-alert', icon: '🌫️' };
  if(p >= 5 || c >= 61) return { key: 'alert', label: 'LLUVIA FUERTE · TRAMO EN RIESGO', cls: 'w-alert', icon: '🌧️' };
  if(c >= 55 || (p > 0 && p < 5) || [51, 52, 56, 57, 80, 81].includes(c)) return { key: 'wet', label: 'PAVIMENTO MOJADO', cls: 'w-wet', icon: '☔' };
  return { key: 'dry', label: 'VÍA SECA · ÓPTIMA', cls: 'w-dry', icon: '☀️' };
}
function openWeatherModal() { openModal('weather-modal'); loadWeatherCards(); weatherAutoWatch(); }
function closeWeatherModal() { closeModal('weather-modal'); }
let weatherAutoWatched = false;
function weatherAutoWatch() {
  if(weatherAutoWatched) return; weatherAutoWatched = true;
  setInterval(() => { if(document.getElementById('weather-modal').classList.contains('open')) loadWeatherCards(); }, 15 * 60 * 1000);
}
function weatherRefresh() { loadWeatherCards(true); }
async function loadWeatherCards(force) {
  if(wmLoading) return; wmLoading = true;
  if(force) weatherCache = {};
  const grid = document.getElementById('w-grid');
  grid.innerHTML = '<div class="wm-loading"><i class="fa-solid fa-spinner fa-spin"></i> Consultando condiciones de los tramos...</div>';
  const rows = await Promise.all(WEATHER_TRAMOS.map(t => fetchWeather(t.lat, t.lon).then(w => ({ t, w }))));
  const ok = rows.every(r => r.w);
  if(!ok) {
    grid.innerHTML = '<div class="wm-noresults"><i class="fa-solid fa-circle-exclamation"></i> No se pudo consultar el clima. <button class="w-pill" onclick="loadWeatherCards(true)" style="margin-left:8px;">Reintentar</button></div>';
    wmLoading = false; return;
  }
  grid.innerHTML = '';
  grid.appendChild(renderWeatherGrid(rows));
  refreshWPills();
  wmLoading = false;
}
function renderWeatherGrid(rows) {
  const frag = document.createDocumentFragment();
  const groups = [];
  rows.forEach(({ t, w }, i) => {
    let g = groups.find(x => x.conc === t.conc);
    if(!g) { g = { conc: t.conc, items: [] }; groups.push(g); }
    g.items.push({ t, w, i });
  });
  groups.forEach(grp => {
    const h = document.createElement('div');
    h.className = 'w-group';
    h.innerHTML = `<span class="wg-name"><i class="fa-solid fa-route"></i> ${grp.conc}</span><span class="wg-meta">${grp.items.length} tramo(s)</span><span class="wg-line"></span>`;
    frag.appendChild(h);
    grp.items.forEach(it => frag.appendChild(weatherCard(it.t, it.w, it.i)));
  });
  return frag;
}
function weatherCard(t, w, i) {
  const st = weatherStateOf(w);
  const card = document.createElement('div');
  card.className = 'w-card'; card.dataset.k = st.key; card.dataset.s = (t.badge + ' ' + t.name + ' ' + t.tramo + ' ' + t.state + ' ' + t.conc).toLowerCase();
  card.innerHTML = `
    <div class="w-top">
      <div>
        <div class="w-badge">${t.badge} · ${t.state}</div>
        <div class="w-name">${t.name}</div>
        <div class="w-tramo">${t.tramo}</div>
      </div>
      <div class="w-temp"><span class="w-ico">${st.icon}</span> ${w.temp}°C</div>
    </div>
    <div class="w-status ${st.cls}">${st.label}</div>
    <div class="w-metrics">
      <div class="w-m"><i class="fa-solid fa-wind"></i><div><span>Viento</span><b>${w.wind} km/h</b></div></div>
      <div class="w-m"><i class="fa-solid fa-droplet"></i><div><span>Humedad</span><b>${w.hum}%</b></div></div>
      <div class="w-m"><i class="fa-solid fa-eye"></i><div><span>Visibilidad</span><b>${w.vis > 0 ? w.vis + ' km' : '—'}</b></div></div>
    </div>
    <button class="w-btm" onclick="weatherGoMap(${i})"><i class="fa-solid fa-map-location-dot"></i> Ver en Mapa</button>`;
  return card;
}
function refreshWPills() {
  const counts = { dry: 0, wet: 0, alert: 0 };
  document.querySelectorAll('#w-grid .w-card').forEach(c => { if(c.dataset.k === 'sev') counts.alert++; else counts[c.dataset.k]++; });
  const label = { dry: 'Vía seca', wet: 'Pavimento mojado', alert: 'Alerta' };
  ['all', 'dry', 'wet', 'alert'].forEach(k => {
    const el = document.getElementById('w-pill-' + k);
    if(el) el.textContent = k === 'all' ? 'Todos (' + WEATHER_TRAMOS.length + ')' : label[k] + ' (' + counts[k] + ')';
  });
}
function setWFilter(key, el) {
  wmFilter = key;
  document.querySelectorAll('.wm-pills .w-pill').forEach(b => b.classList.remove('active'));
  if(el) el.classList.add('active');
  applyWeatherFilters();
}
function applyWeatherFilters() {
  const q = (document.getElementById('w-search').value || '').toLowerCase();
  document.querySelectorAll('#w-grid .w-card').forEach(c => {
    const matchK = wmFilter === 'all' || c.dataset.k === wmFilter || (wmFilter === 'alert' && c.dataset.k === 'sev');
    c.classList.toggle('hidden', !matchK || (q && !c.dataset.s.includes(q)));
  });
}
function weatherGoMap(i) {
  const t = WEATHER_TRAMOS[i]; if(!t) return;
  const w = weatherCache[t.lat.toFixed(2) + ',' + t.lon.toFixed(2)]; const st = weatherStateOf(w);
  closeWeatherModal();
  map.setView([t.lat, t.lon], 13);
  const html = `<div style="min-width:200px;"><div class="w-badge" style="font-size:10px; color:#9CA3AF; text-transform:uppercase;">${t.badge} · ${t.state}</div><b style="font-size:14px; color:#fff;">${t.name}</b><div style="font-size:12px; color:#9CA3AF;">${t.tramo}</div><div style="margin-top:8px; font-size:22px; font-weight:800; color:#fff;">${st.icon} ${w ? w.temp + '°C' : '—'}</div><div class="w-status ${st.cls}" style="margin-top:6px;">${st.label}</div></div>`;
  if(weatherMarker) map.removeLayer(weatherMarker);
  weatherMarker = L.marker([t.lat, t.lon]).bindPopup(html).addTo(map).openPopup();
}

// === PREDICCIÓN DE RIESGO POR TRAMO (clima + alertas + día/hora) ===
const RISK_RADIUS_KM = 45;
let riskCache = null;
function riskLevelFromScore(s) { return s >= 70 ? { lvl:'CRÍTICO', color:'#d93025' } : s >= 45 ? { lvl:'ALTO', color:'#f97316' } : s >= 20 ? { lvl:'MEDIO', color:'#fbbf24' } : { lvl:'BAJO', color:'#22c55e' }; }
function alertsNearTramo(t) {
  const bound = RISK_RADIUS_KM * 1.25;
  return alerts.filter(a => {
    if(!hasAlertPoint(a)) return false;
    const d = haversineKm(a.lat, a.lon, t.lat, t.lon);
    if(d > bound) return false;
    if(d <= 12) return 3;
    if(d <= 30) return 1.5;
    return 1;
  }).map(a => ({ a, w: a.category === 'security' ? (a.importante ? 3 : 2) : (a.trafico === 'detenido' ? 3 : a.trafico === 'moderado' ? 2 : 1) }));
}
function riskWeatherWeight(w) {
  if(!w) return 15;
  const st = weatherStateOf(w);
  if(st.key === 'sev') return 45;
  if(st.key === 'alert') return 30;
  if(st.key === 'wet') return 15;
  return 0;
}
function riskDateTimePenalty() {
  const d = new Date(); const day = d.getDay(); const h = d.getHours();
  let p = 0;
  if(day === 5 && h >= 14) p += 15;          // viernes regreso
  if(day === 0 && h >= 14) p += 15;          // domingo regreso
  if([6, 5].includes(day)) p += 5;
  // Puentes/fechas altas de circulación 2026
  const s = d.toISOString().slice(5, 10);
  const hotDates = ['03-20','03-21','04-01','04-05','05-01','08-15','09-14','09-15','09-16','11-01','11-19','11-20','12-11','12-12','12-25'];
  if(hotDates.includes(s)) p += 10;
  p += (h >= 6 && h <= 9) ? 8 : (h >= 18 && h <= 21) ? 8 : 0; // horas pico
  return Math.min(p, 25);
}
function computeTramoRisk(t) {
  const wKey = t.lat.toFixed(2) + ',' + t.lon.toFixed(2);
  const w = weatherCache[wKey];
  let score = riskWeatherWeight(w) + riskDateTimePenalty();
  const nears = alertsNearTramo(t);
  let alertScore = 0;
  nears.forEach(n => { alertScore += n.w * 8; });
  score += Math.min(alertScore, 30);
  score = Math.round(Math.min(score, 100));
  const lvl = riskLevelFromScore(score);
  const reasons = [];
  if(w) { const st = weatherStateOf(w); if(st.key !== 'dry') reasons.push(st.label.toLowerCase()); }
  if(nears.length) reasons.push(nears.length + (nears.length === 1 ? ' alerta' : ' alertas') + ' cerca (≤' + RISK_RADIUS_KM + ' km)');
  const dp = riskDateTimePenalty(); if(dp >= 13) reasons.push('horario de alta circulación');
  if(!reasons.length) reasons.push('condiciones estables');
  return { t, score, lvl, reasons: reasons.slice(0, 3), nears };
}
function openRiskPanel() {
  clearTimeout(riskTimer);
  const g = document.getElementById('w-grid'); if(g) g.style.display = 'none';
  const panel = document.getElementById('risk-panel'); if(panel) panel.style.display = 'block';
  const btn = document.getElementById('w-pill-risk'); if(btn) btn.classList.add('active');
  renderRiskPanel();
  document.getElementById('wm-card').scrollTop = 0;
}
function closeRiskPanel() {
  const g = document.getElementById('w-grid'); if(g) g.style.display = '';
  const panel = document.getElementById('risk-panel'); if(panel) panel.style.display = 'none';
  const btn = document.getElementById('w-pill-risk'); if(btn) btn.classList.remove('active');
  applyWeatherFilters();
}
let riskTimer = null;
async function renderRiskPanel() {
  const grid = document.getElementById('risk-grid'); if(!grid) return;
  const load = document.getElementById('risk-loading'); if(load) load.style.display = 'block';
  grid.innerHTML = '';
  document.getElementById('risk-ai-out').innerHTML = '';
  const rows = await Promise.all(WEATHER_TRAMOS.map(t => fetchWeather(t.lat, t.lon).then(w => { if(w) weatherCache[t.lat.toFixed(2) + ',' + t.lon.toFixed(2)] = w; return t; })));
  const ranked = rows.map(t => computeTramoRisk(t)).sort((a, b) => b.score - a.score);
  riskCache = ranked;
  if(load) load.style.display = 'none';
  const frag = document.createDocumentFragment();
  ranked.slice(0, 6).forEach(r => {
    const barColor = r.lvl.color;
    const c = document.createElement('div');
    c.className = 'risk-card';
    c.style.cssText = 'background:#0d1320; border:1px solid #1f2937; border-radius:10px; padding:12px;';
    const nearBadge = r.nears.length ? `<div style="font-size:10px; color:${barColor}; margin-top:4px;">⚠ ${r.nears.length} alerta(s) cerca</div>` : '';
    c.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <div><div class="w-badge" style="font-size:10px;">${r.t.badge} · ${r.t.state}</div>
        <div style="font-size:13px; font-weight:700; color:#fff; margin-top:2px;">${r.t.name}</div></div>
        <div style="text-align:right;"><div style="font-size:20px; font-weight:800; color:${barColor};">${r.score}</div><div style="font-size:9px; color:${barColor}; font-weight:700;">${r.lvl.lvl}</div></div>
      </div>
      <div style="height:6px; background:#1f2937; border-radius:99px; margin:10px 0 6px;"><div style="height:100%; width:${r.score}%; background:${barColor}; border-radius:99px;"></div></div>
      <div style="font-size:11px; color:var(--text-muted); display:flex; gap:4px; flex-wrap:wrap;">${r.reasons.map(x => `<span style="background:#1f2937; padding:2px 6px; border-radius:99px;">${x}</span>`).join('')}</div>
      ${nearBadge}`;
    frag.appendChild(c);
  });
  grid.appendChild(frag);
  clearTimeout(riskTimer);
  riskTimer = setTimeout(() => { if (document.getElementById('risk-panel').style.display === 'block' && !document.getElementById('risk-ai-out').childElementCount) renderRiskPanel(); }, 10 * 60 * 1000);
}
async function riskAI() {
  const out = document.getElementById('risk-ai-out'); if(!out) return;
  const ranked = riskCache || WEATHER_TRAMOS.slice(0, 3).map(t => { const w = weatherCache[t.lat.toFixed(2)+','+t.lon.toFixed(2)]; return computeTramoRisk(t); });
  out.innerHTML = '<div class="wm-loading" style="display:block;"><i class="fa-solid fa-spinner fa-spin"></i> IA analizando riesgos...</div>';
  const top = ranked.slice(0, 3);
  const ctx = top.map(r => `${r.t.name}: riesgo ${r.score}/100 (${r.lvl.lvl}) - ${r.reasons.join(', ')}`).join(' | ');
  const prompt = `Eres analista vial en México. Según estos tramos con su índice de riesgo calculado (0-100), explica en español SECO (máx 3 líneas, tono de alerta responsable) cuál es el tramo de mayor riesgo, por qué, y una recomendación concreta de manejo. Datos: ${ctx}`;
  const r = await consultGroq(prompt);
  if(!r) { out.innerHTML = '<div style="font-size:12px; color:#f87171;">⚠ No se pudo obtener el resumen IA. Intenta de nuevo.</div>'; return; }
  out.innerHTML = `<div style="background:#0d1320; border:1px solid #1f2937; border-left:3px solid var(--ris); border-radius:8px; padding:12px; font-size:12px; color:#d1d5db; line-height:1.5;">${escapeHtml(r).replace(/\n/g, '<br>')}</div>`;
}
function riskGo(i) { weatherGoMap(i); }

// === GENERADOR DE RUTAS (alternativas reales OSRM) ===
const QUICK_ROUTES = [['Ciudad de México', 'Querétaro'], ['Ciudad de México', 'Puebla'], ['Ciudad de México', 'Guadalajara'], ['Monterrey', 'Ciudad de México']];
let routeSel = 0; let routeOptions = [];
let routeOriginCoords = null;
let routeDestinationCoords = null;
const routeAutocompleteTimers = {};

function closeRouteSuggestions(inputId) {
  const input=document.getElementById(inputId), box=document.getElementById(`${inputId}-suggestions`);
  if(box) { box.classList.remove('open'); box.innerHTML=''; }
  if(input) input.setAttribute('aria-expanded','false');
}
function setRoutePoint(inputId, item) {
  const input=document.getElementById(inputId);
  if(input) input.value=item.formatted_address || '';
  const point={lat:Number(item.lat),lon:Number(item.lon)};
  if(inputId==='rm-origin') routeOriginCoords=point; else routeDestinationCoords=point;
  closeRouteSuggestions(inputId);
}
async function showRouteSuggestions(inputId) {
  const input=document.getElementById(inputId), box=document.getElementById(`${inputId}-suggestions`);
  if(!input || !box) return;
  const value=input.value.trim();
  if(value.length<3) { closeRouteSuggestions(inputId); return; }
  box.innerHTML='<div class="geo-empty"><i class="fa-solid fa-spinner fa-spin"></i> Buscando en México…</div>';
  box.classList.add('open'); input.setAttribute('aria-expanded','true');
  try {
    const data=await requestGeocoder({mode:'autocomplete',q:value});
    const results=Array.isArray(data.results)?data.results:[];
    if(input.value.trim()!==value) return;
    box.innerHTML='';
    if(!results.length) { box.innerHTML='<div class="geo-empty">Sin coincidencias. Agrega municipio o estado.</div>'; return; }
    results.forEach(item=>{
      const button=document.createElement('button');
      button.type='button'; button.className='geo-option'; button.setAttribute('role','option');
      button.textContent=item.formatted_address || 'Ubicación';
      button.onclick=()=>setRoutePoint(inputId,item);
      box.appendChild(button);
    });
  } catch(e) {
    box.innerHTML='<div class="geo-empty">No pudimos cargar sugerencias. Aún puedes buscar la ruta.</div>';
  }
}
function bindRouteAutocomplete(inputId) {
  const input=document.getElementById(inputId); if(!input || input.dataset.geoBound) return;
  input.dataset.geoBound='1';
  input.addEventListener('input',()=>{
    if(inputId==='rm-origin') routeOriginCoords=null; else routeDestinationCoords=null;
    clearTimeout(routeAutocompleteTimers[inputId]);
    routeAutocompleteTimers[inputId]=setTimeout(()=>showRouteSuggestions(inputId),500);
  });
  input.addEventListener('keydown',event=>{
    if(event.key==='Escape') closeRouteSuggestions(inputId);
    if(event.key==='ArrowDown') { const first=document.querySelector(`#${inputId}-suggestions .geo-option`); if(first){event.preventDefault();first.focus();} }
  });
  input.addEventListener('blur',()=>setTimeout(()=>closeRouteSuggestions(inputId),180));
}
function openRouteModal() { openRouteModalPreview(); }
function openRouteModalPreview() {
  const cards = document.getElementById('route-cards');
  if(cards && !routeOptions.length) cards.innerHTML = '<div style="color:#6B7280; font-size:12px;">Escribe origen y destino, después pulsa <b>Buscar rutas</b>.</div>';
  const ra = document.getElementById('routeModalAlerts');
  if(ra && !activeRoute) ra.innerHTML = '<div style="font-size:12px; color:var(--text-muted);">Las alertas aparecerán al seleccionar una ruta.</div>';
  document.querySelectorAll('.rm-qbtn').forEach(b => b.classList.remove('active'));
  bindRouteAutocomplete('rm-origin'); bindRouteAutocomplete('rm-dest');
  openModal('route-modal');
}
function setQuick(i, el) {
  document.querySelectorAll('.rm-qbtn').forEach(b => b.classList.remove('active'));
  if(el) el.classList.add('active');
  const [o, d] = QUICK_ROUTES[i] || [];
  const oi = document.getElementById('rm-origin'), di = document.getElementById('rm-dest');
  routeOriginCoords = null; routeDestinationCoords = null;
  if(oi) oi.value = o; if(di) di.value = d;
  calcUserRoute();
}
async function calcUserRoute() {
  const o = (document.getElementById('rm-origin').value || '').trim();
  const d = (document.getElementById('rm-dest').value || '').trim();
  const cards = document.getElementById('route-cards');
  if(!o || !d || !cards) return;
  cards.innerHTML = '<div style="color:#9CA3AF; font-size:12px;"><i class="fa-solid fa-spinner fa-spin"></i> Calculando alternativas reales...</div>';
  try {
    const res = await Promise.all([
      routeOriginCoords ? Promise.resolve(routeOriginCoords) : geocodeRoutePoint(o),
      routeDestinationCoords ? Promise.resolve(routeDestinationCoords) : geocodeRoutePoint(d)
    ]);
    routeOriginCoords={lat:Number(res[0].lat),lon:Number(res[0].lon)};
    routeDestinationCoords={lat:Number(res[1].lat),lon:Number(res[1].lon)};
    const or = routeOriginCoords.lon + ',' + routeOriginCoords.lat;
    const dr = routeDestinationCoords.lon + ',' + routeDestinationCoords.lat;
    const lr = await fetch(`${LINKS.osrm}/driving/${or};${dr}?alternatives=3&overview=full&geometries=geojson&steps=false`).then(r => r.json());
    if(!lr.routes || !lr.routes.length) { cards.innerHTML = '<div style="color:#EF4444; font-size:12px;">Sin ruta disponible para ese origen/destino.</div>'; return; }
    routeOptions = lr.routes.map((rr, idx) => ({
      idx,
      distance: rr.distance,
      duration: rr.duration,
      coord: (rr.geometry.coordinates || []).map(p => ({ lat: p[1], lng: p[0] })),
      label: idx === 0 ? 'Vía principal' : (idx === 1 ? 'Alternativa 1' : 'Alternativa 2')
    }));
    routeSel = 0;
    renderRouteCards();
    cards.insertAdjacentHTML('afterbegin', '<div style="color:#9CA3AF;font-size:11px;margin-bottom:8px;">Selecciona una opción y pulsa <b>Ver en el mapa</b>.</div>');
  } catch(e) { cards.innerHTML = '<div style="color:#EF4444; font-size:12px;">Error al consultar el servidor de rutas.</div>'; }
}
function routeRiskSummary(coords) {
  let alertsNear = 0, important = 0, redZones = 0, roadRisks = 0;
  recentRouteAlerts().forEach(a => { const dist=distToPolylineKm(a.lat,a.lon,coords); if(dist!==null && dist<=ROUTE_BUFFER_KM){ alertsNear++; if(a.importante) important++; } });
  criticalPoints.forEach(p => { const dist=distToPolylineKm(p.lat,p.lon,coords); if(dist!==null && dist<=ROUTE_BUFFER_KM){ if(riskPointType(p)==='red_zone') redZones++; else roadRisks++; } });
  const score = alertsNear * 2 + important * 4 + redZones * 5 + roadRisks * 3;
  const level = score >= 18 ? 'Crítico' : score >= 10 ? 'Alto' : score >= 4 ? 'Medio' : 'Bajo';
  const color = score >= 18 ? '#DC2626' : score >= 10 ? '#F97316' : score >= 4 ? '#F59E0B' : '#10B981';
  return { alertsNear, important, redZones, roadRisks, level, color };
}
function renderRouteCards() {
  const cards = document.getElementById('route-cards'); if(!cards) return;
  const o = (document.getElementById('rm-origin').value || '').trim();
  const d = (document.getElementById('rm-dest').value || '').trim();
  cards.innerHTML = '';
  routeOptions.forEach((r, i) => {
    const km = r.distance / 1000, min = Math.round(r.duration / 60);
    const risk = routeRiskSummary(r.coord);
    const card = document.createElement('div');
    card.className = 'rm-card' + (i === routeSel ? ' selected' : '');
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-pressed', i === routeSel ? 'true' : 'false');
    card.setAttribute('aria-label', `Seleccionar ${r.label}, ${km.toFixed(1)} kilómetros, ${min} minutos, riesgo ${risk.level}`);
    card.onclick = () => { routeSel = i; renderRouteCards(); };
    card.onkeydown = event => activateWithKeyboard(event, () => { routeSel = i; renderRouteCards(); });
    card.innerHTML = `<div class="rm-badges"><span class="rm-tag">${r.label}</span><span class="rm-tag sec" style="color:${risk.color};border-color:${risk.color}"><i class="fa-solid fa-triangle-exclamation"></i> Riesgo ${risk.level}</span></div>
      <div class="rm-name">${escapeHtml(o)} → ${escapeHtml(d)}</div>
      <div class="rm-divider"></div>
      <div class="rm-cols">
        <div class="rm-col"><b>${km.toFixed(1)} km</b><span>Distancia</span></div>
        <div class="rm-col"><b>${min} min</b><span>Tiempo est.</span></div>
        <div class="rm-col"><b>${risk.alertsNear + risk.redZones + risk.roadRisks}</b><span>Riesgos cerca</span></div>
      </div><div class="alert-source"><i class="fa-solid fa-shield-halved"></i> ${risk.redZones} zona(s) roja(s) · ${risk.roadRisks} riesgo(s) vial(es) · ${risk.alertsNear} alerta(s)</div>`;
    cards.appendChild(card);
  });
}
function nearAlertsForRoute(coords) {
  const list = [];
  recentRouteAlerts().forEach(a => { const dist = distToPolylineKm(a.lat, a.lon, coords); if(dist !== null && dist <= ROUTE_BUFFER_KM) list.push({ title: a.title, location: a.location, categoria: a.category, km: dist }); });
  list.sort((x, y) => x.km - y.km);
  return list;
}
function copyItinerary() {
  const r = routeOptions[routeSel]; if(!r) return;
  const o = (document.getElementById('rm-origin').value || '').trim();
  const d = (document.getElementById('rm-dest').value || '').trim();
  const km = (r.distance / 1000).toFixed(1), min = Math.round(r.duration / 60);
  const risk = routeRiskSummary(r.coord);
  const near = nearAlertsForRoute(r.coord);
  const txt = `🧭 ZERO VIAL · RUTA\n${r.label}\n${o} → ${d}\n📏 ${km} km · ⏱ ${min} min\n⚠ Riesgo ${risk.level}: ${risk.redZones} zona(s) roja(s), ${risk.roadRisks} riesgo(s) vial(es), ${risk.alertsNear} alerta(s)\n` + (near.length ? '\n⚠ Cerca de la ruta:\n' + near.map(n => `· ${n.categoria === 'security' ? '🛡' : '🚗'} ${n.title} (${n.location}, a ${n.km.toFixed(1)} km)`).join('\n') : '\n✅ Sin alertas activas cerca de la ruta.');
  navigator.clipboard.writeText(txt);
  log('🧭 Itinerario copiado al portapapeles.', 'success');
}
function traceRouteOnMap() {
  const r = routeOptions[routeSel]; if(!r) return;
  routeLineLayer.clearLayers();
  const poly = L.polyline(r.coord, { color: '#2563EB', weight: 5, opacity: .85 }).addTo(routeLineLayer);
  map.fitBounds(poly.getBounds(), { padding: [70, 70] });
  activeRoute = { summary: { totalDistance: r.distance, totalTime: r.duration }, coordinates: r.coord };
  updateRouteAlerts(r.coord);
  log(`🧭 Ruta trazada: ${(r.distance / 1000).toFixed(1)} km · ${Math.round(r.duration / 60)} min.`, 'success');
}
function showSelectedRoute() {
  if(!routeOptions.length) {
    const cards = document.getElementById('route-cards');
    if(cards) cards.innerHTML = '<div style="color:#F59E0B;font-size:12px;">Primero escribe origen y destino y pulsa <b>Buscar rutas</b>.</div>';
    return;
  }
  traceRouteOnMap();
  closeModal('route-modal');
}
function clearUserRoute() {
  routeLineLayer.clearLayers();
  activeRoute = null; routeOptions = []; routeSel = 0; routeNearAlerts = []; routeOriginCoords = null; routeDestinationCoords = null;
  const oi = document.getElementById('rm-origin'), di = document.getElementById('rm-dest');
  if(oi) oi.value = ''; if(di) di.value = '';
  const cards = document.getElementById('route-cards');
  if(cards) cards.innerHTML = '<div style="color:#6B7280;font-size:12px;">Escribe origen y destino, después pulsa <b>Buscar rutas</b>.</div>';
  const ra = document.getElementById('routeModalAlerts');
  if(ra) ra.innerHTML = '<div style="font-size:12px;color:var(--text-muted);">Las alertas aparecerán al seleccionar una ruta.</div>';
  document.querySelectorAll('.rm-qbtn').forEach(b => b.classList.remove('active'));
  map.setView([23.6345, -102.5528], 5);
  log('🧹 Ruta eliminada del mapa.', 'info');
}
function swapRouteEndpoints() {
  const oi=document.getElementById('rm-origin'), di=document.getElementById('rm-dest'); if(!oi || !di) return;
  const tmp=oi.value; oi.value=di.value; di.value=tmp;
  const tmpCoords=routeOriginCoords; routeOriginCoords=routeDestinationCoords; routeDestinationCoords=tmpCoords; routeOptions=[];
  const cards=document.getElementById('route-cards'); if(cards) cards.innerHTML='<div style="color:#6B7280;font-size:12px;">Pulsa <b>Buscar rutas</b> para calcular el trayecto invertido.</div>';
}
function useCurrentLocationForRoute() {
  const btn=document.getElementById('rm-use-location'), input=document.getElementById('rm-origin');
  if(!navigator.geolocation) { if(input) input.value='Ubicación no disponible'; return; }
  if(btn) { btn.disabled=true; btn.innerHTML='<i class="fa-solid fa-spinner fa-spin"></i> Ubicando…'; }
  navigator.geolocation.getCurrentPosition(async pos => {
    routeOriginCoords={lat:pos.coords.latitude,lon:pos.coords.longitude};
    let label='Mi ubicación actual';
    try { label=await reverseGeocodePoint(routeOriginCoords.lat,routeOriginCoords.lon); } catch(e) {}
    if(input) input.value=label;
    if(btn) { btn.disabled=false; btn.innerHTML='<i class="fa-solid fa-location-crosshairs"></i> Ubicación aplicada'; }
  }, () => { if(btn) { btn.disabled=false; btn.innerHTML='<i class="fa-solid fa-location-crosshairs"></i> Reintentar ubicación'; } }, {enableHighAccuracy:true,timeout:10000,maximumAge:60000});
}
let gpsWatchId = null; let myPosition = null;
function setGpsUi(state, detail='') {
  const panel=document.getElementById('gps-panel-button');
  const label=document.getElementById('gps-state');
  const sub=document.getElementById('gps-detail');
  if(panel) {
    panel.classList.toggle('searching', state === 'searching');
    panel.classList.toggle('active', state === 'active');
    panel.classList.toggle('error', state === 'error');
    panel.setAttribute('aria-pressed', state === 'active' ? 'true' : 'false');
  }
  const copy = {
    idle:['Ubicación desactivada','Actívala para ver alertas cercanas'],
    searching:['Buscando tu ubicación','Acepta el permiso del navegador'],
    active:['Ubicación activa',detail || 'Ordenando alertas por cercanía'],
    error:['No pudimos ubicarte',detail || 'Revisa el permiso de ubicación']
  }[state] || ['Ubicación desactivada','Actívala para ver alertas cercanas'];
  if(label) label.textContent=copy[0];
  if(sub) sub.textContent=copy[1];
}
function toggleGpsTracking() { if(gpsWatchId !== null) stopGps(); else gpsTrack(); }
function gpsTrack() {
  if(!map) return;
  if(!navigator.geolocation) { setGpsUi('error','Tu navegador no ofrece geolocalización'); return; }
  setGpsUi('searching');
  const got = (pos) => {
    myPosition = { lat: pos.coords.latitude, lon: pos.coords.longitude };
    const gpsBtn=document.getElementById('gps-toggle'); if(gpsBtn){ gpsBtn.classList.add('active'); gpsBtn.setAttribute('aria-pressed','true'); gpsBtn.dataset.label='GPS activo'; }
    const accuracy=Math.round(pos.coords.accuracy || 0);
    setGpsUi('active', accuracy ? `Precisión aproximada: ${accuracy} m` : 'Alertas cercanas disponibles');
    const stopBtn = `<button onclick="stopGps()" style="margin:4px 0 0 4px; padding:5px 10px; border:none; border-radius:6px; background:#1E293B; color:#9CA3AF; cursor:pointer; font-size:11px;"><i class="fa-solid fa-xmark"></i> Detener</button>`;
    map.openPopup(`<b style="color:#2563EB"><i class="fa-solid fa-location-crosshairs"></i> Tu ubicación</b><br><button onclick="map.closePopup();traceFromHere()" style="margin-top:8px; width:100%; padding:7px 10px; border:1px solid #2563EB; border-radius:6px; background:rgba(37,99,235,.12); color:#60A5FA; cursor:pointer; font-size:12px; font-weight:700;"><i class="fa-solid fa-route"></i> Planear ruta desde aquí</button>${stopBtn}`, [myPosition.lat, myPosition.lon]);
    map.setView([myPosition.lat, myPosition.lon], 14);
    rebuildU();
  };
  if(gpsWatchId !== null) { if(myPosition) got({ coords: { latitude: myPosition.lat, longitude: myPosition.lon, accuracy:0 } }); return; }
  const failed = err => {
    const msg = err?.code === 1 ? 'Permiso de ubicación denegado' : err?.code === 3 ? 'La ubicación tardó demasiado' : 'Ubicación no disponible';
    setGpsUi('error', msg);
    if(gpsWatchId !== null) { navigator.geolocation.clearWatch(gpsWatchId); gpsWatchId=null; }
  };
  gpsWatchId = navigator.geolocation.watchPosition(got, failed, { enableHighAccuracy: true, maximumAge: 3000, timeout:15000 });
}
function stopGps() {
  if(gpsWatchId !== null) { navigator.geolocation.clearWatch(gpsWatchId); gpsWatchId = null; }
  const gpsBtn=document.getElementById('gps-toggle'); if(gpsBtn){ gpsBtn.classList.remove('active'); gpsBtn.setAttribute('aria-pressed','false'); gpsBtn.dataset.label='Mi ubicación'; }
  setGpsUi('idle');
  rebuildU();
}
async function traceFromHere() {
  if(!myPosition) return;
  map.closePopup();
  routeOriginCoords = { lat:myPosition.lat, lon:myPosition.lon };
  let origin = myPosition.lat.toFixed(4) + ', ' + myPosition.lon.toFixed(4);
  try {
    origin = await reverseGeocodePoint(myPosition.lat,myPosition.lon);
  } catch(e) {}
  const inp = document.getElementById('rm-origin'); if(inp) inp.value = origin;
  openRouteModal();
}
function switchPR(name) {
  document.querySelectorAll('#panel-right .pr-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
  document.querySelectorAll('#panel-right .pr-sec').forEach(s => s.classList.toggle('active', s.dataset.sec === name));
  if(name === 'ris') refreshRisAuto();
}
function confirmClearAlerts() {
  if(!alerts.length) return;
  if(!confirm('¿Borrar ' + alerts.length + ' alertas del mapa y del feed?')) return;
  alerts = [];
  markers.clearLayers();
  alertAreaLayer.clearLayers();
  routeNearAlerts = [];
  updateLists();
  persistAlerts();
  log('🧹 Alertas limpiadas.', 'info');
}

function enhanceAccessibility() {
  document.querySelectorAll('button[title]:not([aria-label])').forEach(button => {
    const visibleText = (button.textContent || '').replace(/\s+/g, ' ').trim();
    if(!visibleText) button.setAttribute('aria-label', button.getAttribute('title'));
  });
  document.querySelectorAll('button i, [role="button"] i').forEach(icon => icon.setAttribute('aria-hidden', 'true'));
  document.querySelectorAll('select[title]:not([aria-label])').forEach(select => select.setAttribute('aria-label', select.getAttribute('title')));
  document.querySelectorAll('.m-x:not([aria-label]), .am-x:not([aria-label])').forEach(button => button.setAttribute('aria-label', 'Cerrar ventana'));
  document.querySelectorAll('.pr-tab[onclick], .nav-item[onclick]').forEach(control => {
    control.setAttribute('role', control.classList.contains('pr-tab') ? 'tab' : 'button');
    control.setAttribute('tabindex', '0');
    control.addEventListener('keydown', event => activateWithKeyboard(event, () => control.click()));
  });
}
enhanceAccessibility();
setLandingAuthMode('login');
