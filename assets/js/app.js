// ── Constantes ───────────────────────────────────────────────────────────────
const WALK_RADII = [
    { min: 5,  metros: 400,  color: '#27ae60', opacity: 0.18 },
    { min: 10, metros: 800,  color: '#3498db', opacity: 0.14 },
    { min: 15, metros: 1200, color: '#f39c12', opacity: 0.12 },
    { min: 20, metros: 1600, color: '#e74c3c', opacity: 0.10 },
    { min: 30, metros: 2400, color: '#8e44ad', opacity: 0.08 },
];

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

// ── Capas de mapa ────────────────────────────────────────────────────────────
const osmLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '© <a href="https://openstreetmap.org">OpenStreetMap</a>', maxZoom: 19
});
// CARTO ahora exige API key (cada tesela dice "API KEY REQUIRED"); los mapas
// base Canvas de Esri no. Cada uno es base + rótulos; Esri sirve hasta el zoom 16.
const ESRI_CANVAS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas';
const mapaEsri = (estilo) => L.layerGroup([
    L.tileLayer(`${ESRI_CANVAS}/World_${estilo}_Base/MapServer/tile/{z}/{y}/{x}`,
        { attribution: '© Esri, HERE, Garmin, © OpenStreetMap', maxZoom: 19, maxNativeZoom: 16 }),
    L.tileLayer(`${ESRI_CANVAS}/World_${estilo}_Reference/MapServer/tile/{z}/{y}/{x}`,
        { maxZoom: 19, maxNativeZoom: 16 })
]);
const mapaClaro = mapaEsri('Light_Gray');
const satellite = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: '© Esri', maxZoom: 19
});
const mapaOscuro = mapaEsri('Dark_Gray');

const baseLayers = {
    '🗺 OpenStreetMap': osmLayer,
    '☀️ Mapa claro':    mapaClaro,
    '🛰 Satélite':       satellite,
    '🌙 Mapa oscuro':    mapaOscuro
};

// ── Estado ────────────────────────────────────────────────────────────────────
let alojamientos  = [];
let supermercados = [];
let lavanderias   = [];
let estaciones    = [];  // terminal buses + tren + metro
let cuarteles     = [];  // carabineros + policía
let scores        = {};
let walkCircles   = [];
let alojMarkers   = {};
let poiMarkersGroup = null;
let selectedId    = null;

let pesos   = { precio: 4, desayuno: 3, lavanderia: 2, super: 3, transporte: 3, seguridad: 2 };
let filtros = { maxPrecio: 60000, soloDesayuno: false, tipo: '' };

// ── Mapa ──────────────────────────────────────────────────────────────────────
const map = L.map('map', { zoomControl: true, layers: [osmLayer] })
    .setView([-33.0458, -71.6197], 14);

L.control.layers(baseLayers, null, { position: 'topright', collapsed: true }).addTo(map);

poiMarkersGroup = L.layerGroup().addTo(map);

// ── Utilidades ────────────────────────────────────────────────────────────────
function haversine(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat/2)**2 +
              Math.cos(lat1 * Math.PI/180) * Math.cos(lat2 * Math.PI/180) * Math.sin(dLng/2)**2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

function distMin(aloj, pois) {
    if (!pois.length) return Infinity;
    return Math.min(...pois.map(p => haversine(aloj.lat, aloj.lng, p.lat, p.lng)));
}

function formatPrecio(n) {
    if (!n) return '—';
    return '$' + Math.round(n).toLocaleString('es-CL');
}

function formatDist(m) {
    if (m === Infinity || m == null) return '—';
    if (m < 1000) return Math.round(m) + ' m';
    return (m / 1000).toFixed(1) + ' km';
}

function scoreColor(s) {
    if (s >= 75) return '#27ae60';
    if (s >= 55) return '#f39c12';
    return '#e74c3c';
}

function bookingSearchUrl(aloj) {
    const q = encodeURIComponent(`${aloj.nombre} ${aloj.ciudad}`);
    return `https://www.booking.com/search.html?ss=${q}`;
}

function airbnbSearchUrl(aloj) {
    const q = encodeURIComponent(aloj.ciudad + ', Chile');
    return `https://www.airbnb.com/s/${q}/homes`;
}

function gmapsUrl(lat, lng) {
    return `https://www.google.com/maps?q=${lat},${lng}`;
}

// ── Algoritmo multicriterio ───────────────────────────────────────────────────
function calcularScores(lista) {
    const precios = lista.map(a => a.precio_noche);
    const minP = Math.min(...precios);
    const maxP = Math.max(...precios);
    const MAX_DIST = 2400;

    lista.forEach(aloj => {
        const sPrecio    = maxP === minP ? 100 : ((maxP - aloj.precio_noche) / (maxP - minP)) * 100;
        const sDesayuno  = aloj.desayuno ? 100 : 0;

        const dLav   = distMin(aloj, lavanderias);
        const sLav   = dLav === Infinity ? 0 : Math.max(0, (1 - dLav / MAX_DIST) * 100);

        const dSup   = distMin(aloj, supermercados);
        const sSuper = dSup === Infinity ? 0 : Math.max(0, (1 - dSup / MAX_DIST) * 100);

        const dTrans  = distMin(aloj, estaciones);
        const sTrans  = dTrans === Infinity ? 0 : Math.max(0, (1 - dTrans / MAX_DIST) * 100);

        const dSeg    = distMin(aloj, cuarteles);
        const sSeg    = dSeg === Infinity ? 0 : Math.max(0, (1 - dSeg / MAX_DIST) * 100);

        const totalPesos = pesos.precio + pesos.desayuno + pesos.lavanderia +
                           pesos.super + pesos.transporte + pesos.seguridad;

        const score = totalPesos === 0 ? 0 : (
            sPrecio   * pesos.precio     +
            sDesayuno * pesos.desayuno   +
            sLav      * pesos.lavanderia +
            sSuper    * pesos.super      +
            sTrans    * pesos.transporte +
            sSeg      * pesos.seguridad
        ) / totalPesos;

        scores[aloj.id] = {
            total:    Math.round(score),
            distLav:  dLav,
            distSup:  dSup,
            distTrans: dTrans,
            distSeg:  dSeg
        };
    });
}

// ── Fetch Overpass API ────────────────────────────────────────────────────────
async function fetchPOIs() {
    const b    = map.getBounds();
    const bbox = `${b.getSouth()},${b.getWest()},${b.getNorth()},${b.getEast()}`;

    const query = `[out:json][timeout:30];
(
  node["shop"="supermarket"](${bbox});
  way["shop"="supermarket"](${bbox});
  node["shop"="laundry"](${bbox});
  node["amenity"="laundry"](${bbox});
  way["shop"="laundry"](${bbox});
  way["amenity"="laundry"](${bbox});
  node["amenity"="bus_station"](${bbox});
  way["amenity"="bus_station"](${bbox});
  node["railway"="station"](${bbox});
  way["railway"="station"](${bbox});
  node["railway"="halt"](${bbox});
  node["station"="subway"](${bbox});
  node["amenity"="police"](${bbox});
  way["amenity"="police"](${bbox});
);
out body center;`;

    setPoiStatus('loading', 'Buscando servicios en el área...');

    try {
        const res  = await fetch(OVERPASS_URL, { method: 'POST', body: query });
        const data = await res.json();

        supermercados = [];
        lavanderias   = [];
        estaciones    = [];
        cuarteles     = [];

        data.elements.forEach(el => {
            const lat = el.lat ?? el.center?.lat;
            const lng = el.lon ?? el.center?.lon;
            if (!lat || !lng) return;
            const t = el.tags || {};
            const nombre = t.name || '';

            if (t.shop === 'supermarket') {
                supermercados.push({ lat, lng, nombre: nombre || 'Supermercado' });
            } else if (t.shop === 'laundry' || t.amenity === 'laundry') {
                lavanderias.push({ lat, lng, nombre: nombre || 'Lavandería' });
            } else if (t.amenity === 'bus_station') {
                estaciones.push({ lat, lng, tipo: 'bus', nombre: nombre || 'Terminal de buses' });
            } else if (t.railway === 'station' || t.railway === 'halt' || t.station === 'subway') {
                const tipo = t.station === 'subway' ? 'metro' : 'tren';
                estaciones.push({ lat, lng, tipo, nombre: nombre || 'Estación' });
            } else if (t.amenity === 'police') {
                cuarteles.push({ lat, lng, nombre: nombre || 'Carabineros / Policía' });
            }
        });

        setPoiStatus('ok',
            `${supermercados.length} supermercados · ${lavanderias.length} lavanderías · ` +
            `${estaciones.length} estaciones · ${cuarteles.length} cuarteles`
        );

        renderPOIMarkers();
        calcularScores(alojamientos);
        renderResultados();
        renderMarkers();

    } catch (err) {
        console.error('Error Overpass:', err);
        setPoiStatus('error', 'No se pudieron cargar servicios (sin conexión?)');
        calcularScores(alojamientos);
        renderResultados();
        renderMarkers();
    }
}

function setPoiStatus(type, text) {
    document.querySelector('.poi-dot').className = 'poi-dot ' + type;
    document.getElementById('poiStatusText').textContent = text;
}

// ── Marcadores POI ────────────────────────────────────────────────────────────
function emojiIcon(emoji, size = 20) {
    return L.divIcon({
        className: '',
        html: `<div style="font-size:${size}px;line-height:1;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.35))">${emoji}</div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2]
    });
}

function renderPOIMarkers() {
    poiMarkersGroup.clearLayers();

    supermercados.forEach(s =>
        L.marker([s.lat, s.lng], { icon: emojiIcon('🛒') })
         .bindTooltip(s.nombre, { direction: 'top', offset: [0, -6] })
         .addTo(poiMarkersGroup)
    );
    lavanderias.forEach(l =>
        L.marker([l.lat, l.lng], { icon: emojiIcon('👕') })
         .bindTooltip(l.nombre, { direction: 'top', offset: [0, -6] })
         .addTo(poiMarkersGroup)
    );
    estaciones.forEach(e => {
        const ico = e.tipo === 'metro' ? '🚇' : e.tipo === 'tren' ? '🚉' : '🚌';
        L.marker([e.lat, e.lng], { icon: emojiIcon(ico, 20) })
         .bindTooltip(e.nombre, { direction: 'top', offset: [0, -6] })
         .addTo(poiMarkersGroup);
    });
    cuarteles.forEach(c =>
        L.marker([c.lat, c.lng], { icon: emojiIcon('🚔', 20) })
         .bindTooltip(c.nombre, { direction: 'top', offset: [0, -6] })
         .addTo(poiMarkersGroup)
    );
}

// ── Marcadores alojamiento ────────────────────────────────────────────────────
function renderMarkers() {
    Object.values(alojMarkers).forEach(m => map.removeLayer(m));
    alojMarkers = {};

    alojamientosFiltrados().forEach(aloj => {
        const sc = scores[aloj.id] ?? { total: 0 };
        const color = scoreColor(sc.total);
        const sel   = aloj.id === selectedId;

        const icon = L.divIcon({
            className: '',
            html: `<div class="aloj-marker${sel ? ' selected' : ''}" style="background:${color};">${sc.total}</div>`,
            iconSize: [38, 38], iconAnchor: [19, 19], popupAnchor: [0, -22]
        });

        const marker = L.marker([aloj.lat, aloj.lng], { icon })
            .addTo(map)
            .bindPopup(buildPopup(aloj, sc), { maxWidth: 300 });

        marker.on('click', () => selectAloj(aloj.id));
        alojMarkers[aloj.id] = marker;
    });
}

function buildPopup(aloj, sc) {
    const color   = scoreColor(sc.total);
    const gmUrl   = gmapsUrl(aloj.lat, aloj.lng);
    const bkUrl   = bookingSearchUrl(aloj);
    const abUrl   = airbnbSearchUrl(aloj);
    const precios = aloj.precios || {};

    // Encontrar plataforma más barata
    const opciones = [
        { key: 'directo', label: 'Precio referencia', val: aloj.precio_noche },
        { key: 'booking', label: 'Booking.com', val: precios.booking },
        { key: 'airbnb',  label: 'Airbnb',      val: precios.airbnb  },
    ].filter(o => o.val);

    const minVal  = Math.min(...opciones.map(o => o.val));
    const minKey  = opciones.find(o => o.val === minVal)?.key;

    const filas = opciones.map(o => {
        const esMejor = o.key === minKey;
        const link = o.key === 'booking'
            ? `<a href="${bkUrl}" target="_blank" class="pc-link">Ver →</a>`
            : o.key === 'airbnb'
            ? `<a href="${abUrl}" target="_blank" class="pc-link">Ver →</a>`
            : '';
        return `<div class="pc-row${esMejor ? ' pc-best' : ''}">
            <span class="pc-label">${o.label}${esMejor ? ' ✓' : ''}</span>
            <div class="pc-right">
                <span class="pc-price">${formatPrecio(o.val)}</span>
                ${link}
            </div>
        </div>`;
    }).join('');

    return `<div class="popup-aloj">
        <h4>${aloj.nombre}</h4>
        <div class="popup-score" style="background:${color}">Puntaje ${sc.total}/100</div>
        <p style="margin:6px 0;font-size:12px;color:#666">${aloj.tipo} · ${aloj.habitacion}</p>
        <p style="margin:4px 0;font-size:12px">🍳 Desayuno: <b>${aloj.desayuno ? 'Incluido' : 'No incluye'}</b></p>
        <div class="popup-distances">
            <span>🛒 ${formatDist(sc.distSup)}</span>
            <span>👕 ${formatDist(sc.distLav)}</span>
            <span>🚌 ${formatDist(sc.distTrans)}</span>
            <span>🚔 ${formatDist(sc.distSeg)}</span>
        </div>
        <div class="price-compare">${filas}</div>
        <a href="${gmUrl}" target="_blank" class="gmaps-link">📍 Ver en Google Maps</a>
    </div>`;
}

// ── Resultados sidebar ────────────────────────────────────────────────────────
function renderResultados() {
    const lista = alojamientosFiltrados()
        .map(a => ({
            ...a,
            sc: scores[a.id] ?? { total: 0, distLav: Infinity, distSup: Infinity, distTrans: Infinity, distSeg: Infinity }
        }))
        .sort((a, b) => b.sc.total - a.sc.total);

    document.getElementById('resultsCount').textContent = lista.length;
    const container = document.getElementById('resultsList');
    container.innerHTML = '';

    if (!lista.length) {
        container.innerHTML = '<div class="no-results">Sin resultados con estos filtros</div>';
        return;
    }

    lista.forEach((aloj, i) => {
        const sc     = aloj.sc;
        const color  = scoreColor(sc.total);
        const isActive = aloj.id === selectedId;
        const precios = aloj.precios || {};
        const bkUrl  = bookingSearchUrl(aloj);
        const abUrl  = airbnbSearchUrl(aloj);
        const gmUrl  = gmapsUrl(aloj.lat, aloj.lng);

        // Plataforma más barata
        const vals = [
            { k: 'Directo', v: aloj.precio_noche },
            { k: 'Booking', v: precios.booking },
            { k: 'Airbnb',  v: precios.airbnb  },
        ].filter(o => o.v);
        const minVal = Math.min(...vals.map(o => o.v));
        const minKey = vals.find(o => o.v === minVal)?.k;

        const precoRow = vals.map(o =>
            `<span class="card-price-item${o.k === minKey ? ' card-price-best' : ''}">
                ${o.k}: ${formatPrecio(o.v)}
            </span>`
        ).join('');

        const card = document.createElement('div');
        card.className = 'result-card' + (isActive ? ' active' : '');
        card.dataset.id = aloj.id;
        card.innerHTML = `
            <div class="score-badge" style="background:${color}">${sc.total}</div>
            <div class="result-body">
                <div class="result-rank">#${i+1}</div>
                <div class="result-name">${aloj.nombre}</div>
                <div class="result-meta"><span>${aloj.tipo}</span><span>·</span><span>${aloj.habitacion}</span></div>
                <div class="card-prices">${precoRow}</div>
                <div class="result-distances">
                    <span>🛒 ${formatDist(sc.distSup)}</span>
                    <span>👕 ${formatDist(sc.distLav)}</span>
                    <span>🚔 ${formatDist(sc.distSeg)}</span>
                </div>
                <div class="card-links">
                    <a href="${bkUrl}" target="_blank" class="card-link card-link-booking" onclick="event.stopPropagation()">Booking</a>
                    <a href="${abUrl}" target="_blank" class="card-link card-link-airbnb"  onclick="event.stopPropagation()">Airbnb</a>
                    <a href="${gmUrl}" target="_blank" class="card-link card-link-gmaps"   onclick="event.stopPropagation()">📍 Maps</a>
                </div>
            </div>`;

        card.addEventListener('click', () => selectAloj(aloj.id));
        container.appendChild(card);
    });
}

// ── Selección ─────────────────────────────────────────────────────────────────
function selectAloj(id) {
    selectedId = id;
    const aloj = alojamientos.find(a => a.id === id);
    if (!aloj) return;
    map.setView([aloj.lat, aloj.lng], 16);
    showWalkCircles(aloj);
    document.getElementById('walkLegend').classList.add('visible');
    renderMarkers();
    renderResultados();
    if (alojMarkers[id]) alojMarkers[id].openPopup();
}

// ── Anillos de caminata ───────────────────────────────────────────────────────
function showWalkCircles(aloj) {
    walkCircles.forEach(c => map.removeLayer(c));
    walkCircles = [];
    WALK_RADII.slice().reverse().forEach(r => {
        const c = L.circle([aloj.lat, aloj.lng], {
            radius: r.metros, color: r.color, weight: 1.5, opacity: 0.85,
            fillColor: r.color, fillOpacity: r.opacity, dashArray: '5,5', interactive: false
        }).addTo(map);
        walkCircles.push(c);
    });
}

// ── Filtros ───────────────────────────────────────────────────────────────────
function alojamientosFiltrados() {
    return alojamientos.filter(a => {
        if (a.precio_noche > filtros.maxPrecio) return false;
        if (filtros.soloDesayuno && !a.desayuno) return false;
        if (filtros.tipo && a.tipo !== filtros.tipo) return false;
        return true;
    });
}

function updateAll() {
    calcularScores(alojamientos);
    renderMarkers();
    renderResultados();
}

// ── Controles UI ──────────────────────────────────────────────────────────────
document.getElementById('toggleBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('active');
});

document.getElementById('infoToggle').addEventListener('click', () => {
    const panel  = document.getElementById('infoPanel');
    const btn    = document.getElementById('infoToggle');
    const visible = panel.classList.toggle('visible');
    btn.classList.toggle('active', visible);
    btn.textContent = visible ? 'Cerrar' : '¿Cómo?';
});
document.getElementById('closeBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.remove('active');
});

const maxPrecioInput = document.getElementById('maxPrecio');
const maxPrecioVal   = document.getElementById('maxPrecioVal');
maxPrecioInput.addEventListener('input', () => {
    filtros.maxPrecio = +maxPrecioInput.value;
    maxPrecioVal.textContent = formatPrecio(filtros.maxPrecio);
    updateAll();
});

document.getElementById('soloDesayuno').addEventListener('change', e => {
    filtros.soloDesayuno = e.target.checked; updateAll();
});
document.getElementById('tipoFilter').addEventListener('change', e => {
    filtros.tipo = e.target.value; updateAll();
});

[
    { slider: 'w_precio',     val: 'wv_precio',     key: 'precio' },
    { slider: 'w_desayuno',   val: 'wv_desayuno',   key: 'desayuno' },
    { slider: 'w_lavanderia', val: 'wv_lavanderia',  key: 'lavanderia' },
    { slider: 'w_super',      val: 'wv_super',       key: 'super' },
    { slider: 'w_transporte', val: 'wv_transporte',  key: 'transporte' },
    { slider: 'w_seguridad',  val: 'wv_seguridad',   key: 'seguridad' },
].forEach(({ slider, val, key }) => {
    document.getElementById(slider).addEventListener('input', e => {
        pesos[key] = +e.target.value;
        document.getElementById(val).textContent = e.target.value;
        updateAll();
    });
});

map.on('click', e => {
    if (e.originalEvent.target.classList.contains('aloj-marker')) return;
    selectedId = null;
    walkCircles.forEach(c => map.removeLayer(c));
    walkCircles = [];
    document.getElementById('walkLegend').classList.remove('visible');
    renderMarkers();
    renderResultados();
});

// ── Inicio ────────────────────────────────────────────────────────────────────
async function init() {
    const res = await fetch('./data/alojamientos.json');
    alojamientos = await res.json();
    calcularScores(alojamientos);
    renderMarkers();
    renderResultados();
    await fetchPOIs();
}

init();
