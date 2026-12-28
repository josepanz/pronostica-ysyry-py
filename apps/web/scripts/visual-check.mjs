// Verificación visual real con Chromium: sin desborde horizontal, mapa cargado, sin errores de consola.
// Uso: (build con NEXT_PUBLIC_BASE_PATH=/pronostica-ysyry-py) y luego `npm run visual`.
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const out = join(root, 'out');
const shots = join(root, '.visual');
const BASE = '/pronostica-ysyry-py';
const PAGES = ['/', '/mapa/', '/estaciones/', '/estaciones/dmh-2000086218/', '/eventos/1983/', '/pronostico/', '/datos/', '/metodologia/', '/escenarios/', '/me-llega-el-agua/'];
const WIDTHS = [360, 390, 768, 1024, 1440];
const DARK = [['/', 390], ['/', 1440], ['/mapa/', 390], ['/mapa/', 1440], ['/metodologia/', 390], ['/escenarios/', 390], ['/escenarios/', 1440], ['/me-llega-el-agua/', 390], ['/estaciones/dmh-2000086218/', 390], ['/pronostico/', 390], ['/datos/', 390], ['/eventos/1983/', 390]];
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.csv': 'text/csv', '.tif': 'image/tiff', '.txt': 'text/plain' };

if (!existsSync(join(out, 'index.html'))) {
  console.error('No existe out/. Corré primero: NEXT_PUBLIC_BASE_PATH=/pronostica-ysyry-py npm run build');
  process.exit(2);
}
rmSync(shots, { recursive: true, force: true });
mkdirSync(shots, { recursive: true });
// Sirve out/ bajo /pronostica-ysyry-py/ (el basePath del build).
const site = join(shots, 'site');
mkdirSync(site, { recursive: true });
cpSync(out, join(site, 'pronostica-ysyry-py'), { recursive: true });

const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  let file = normalize(join(site, url));
  if (!file.startsWith(site)) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) { res.writeHead(404).end('not found'); return; }
  const body = readFileSync(file);
  const type = MIME[extname(file)] ?? 'application/octet-stream';
  // Soporte de Range como GitHub Pages: geotiff.js lee el DEM por ventanas (206 Partial Content).
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (m && (m[1] || m[2])) {
    const size = body.length;
    let start = m[1] ? Number(m[1]) : size - Number(m[2]);
    let end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start < 0) start = 0;
    if (start >= size || start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }).end(); return; }
    res.writeHead(206, { 'content-type': type, 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 }).end(body.subarray(start, end + 1));
    return;
  }
  res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes' }).end(body);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
// S26: por defecto cada contexto trae «guía ya vista» (si no, taparía los flujos) y, desde los e2e, los bloques «Ver más» abiertos
// (`pronostica:abrir-todo`). Las verificaciones de colapso y de la guía piden un contexto limpio (`fresh` / `collapsed`).
let openAll = false;
const rawNewContext = browser.newContext.bind(browser);
browser.newContext = async (opts = {}) => {
  const { fresh, collapsed, ...o } = opts;
  const c = await rawNewContext(o);
  await c.addInitScript(({ tour, open }) => {
    try {
      if (tour) localStorage.setItem('pronostica:tour', JSON.stringify({ v: 1, seen: { ciudadano: true, escenarios: true } }));
      if (open) sessionStorage.setItem('pronostica:abrir-todo', '1');
    } catch { /* sin almacenamiento */ }
  }, { tour: !fresh, open: openAll && !collapsed });
  return c;
};
const failures = [];
const consoleNotes = [];
const rows = [];
const stats = { buttons: 0, minText: 21, minBoundary: 21 };

// Errores de consola y de red; los 4xx de mismo origen son fallos duros (no hay 404 «inocuos»).
function watch(page, errors, label) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => errors.push(`requestfailed: ${r.url()} (${r.failure()?.errorText})`));
  page.on('response', (r) => {
    if (r.status() < 400) return;
    const msg = `http ${r.status()}: ${r.url()}`;
    errors.push(msg);
    if (r.url().startsWith(origin)) failures.push(`HTTP ${r.status()} (${label}): ${r.url().replace(origin, '')}`);
  });
}

// Contraste WCAG de todos los botones visibles (texto >= 4.5:1; borde/relleno frente al fondo >= 3:1).
const BUTTON_SELECTOR = 'button, a.btn, [role="button"], input[type="button"], input[type="submit"], summary';
async function assertButtonContrast(page, label, { hover = false } = {}) {
  const evalAll = (idx) => page.evaluate(({ sel, idx }) => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const rgba = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const over = (f, b) => [f[0] * f[3] + b[0] * (1 - f[3]), f[1] * f[3] + b[1] * (1 - f[3]), f[2] * f[3] + b[2] * (1 - f[3]), 1];
    const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    // Paradas de un degradado; si hay opacas se usan solo esas (las translúcidas son realces sobre ellas).
    const gradientColors = (img) => {
      if (!img.includes('gradient')) return [];
      const all = (img.match(/(rgba?\([^)]*\)|color\([^)]*\))/g) ?? []).map(rgba);
      const opaque = all.filter((c) => c[3] >= 0.99);
      return opaque.length ? opaque : all;
    };
    // Fondos efectivos posibles (con degradado: el peor caso entre sus paradas).
    const bgs = (el) => {
      if (!el) return [[255, 255, 255, 1]];
      const cs = getComputedStyle(el);
      const base = rgba(cs.backgroundColor);
      const isRoot = el === document.body || el === document.documentElement;
      const g = isRoot ? [] : gradientColors(cs.backgroundImage);
      const layers = g.length ? g : [base];
      let parent = null;
      return layers.flatMap((l) => {
        if (l[3] >= 0.999) return [l];
        parent = parent ?? bgs(el.parentElement);
        return parent.map((p) => over(l, p));
      });
    };
    const els = [...document.querySelectorAll(sel)].filter((e) => {
      const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    });
    els.forEach((e, i) => e.setAttribute('data-vc', String(i)));
    const list = idx == null ? els.map((_, i) => i) : [idx];
    return { count: els.length, out: list.map((i) => {
      const e = els[i]; const cs = getComputedStyle(e);
      let op = 1; for (let n = e; n && n.nodeType === 1; n = n.parentElement) op *= parseFloat(getComputedStyle(n).opacity);
      // Borde/relleno: los controles de MapLibre y los <summary> se miden contra su contenedor visible (grupo / tarjeta).
      const box = e.closest('.maplibregl-ctrl-group') ?? (e.tagName === 'SUMMARY' ? e.parentElement : e);
      const bcs = getComputedStyle(box);
      const surround = bgs(box.parentElement);
      const own = rgba(bcs.backgroundColor); const ownG = gradientColors(bcs.backgroundImage);
      const mine = ownG.length ? ownG : [own];
      const text = (e.textContent ?? '').trim();
      const fgRaw = rgba(cs.color); fgRaw[3] *= op;
      let minText = 99;
      if (text) for (const s of surround) for (const m of mine) { const bg = m[3] >= 0.999 ? m : over(m, s); minText = Math.min(minText, ratio(over(fgRaw, bg), bg)); }
      const bw = parseFloat(bcs.borderTopWidth) > 0 && bcs.borderTopStyle !== 'none';
      const bc = bw ? rgba(bcs.borderTopColor) : null;
      let boundary = 0;
      for (const s of surround) {
        let best = 1;
        for (const m of mine) if (m[3] > 0.05) best = Math.max(best, ratio(m[3] >= 0.999 ? m : over(m, s), s));
        if (bc && bc[3] > 0.05) best = Math.max(best, ratio(over(bc, s), s));
        boundary = boundary === 0 ? best : Math.min(boundary, best);
      }
      const tag = `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : ''} «${(text || e.getAttribute('aria-label') || e.title || '').slice(0, 40)}»`;
      return { i, tag, text: Boolean(text), disabled: e.disabled === true || e.getAttribute('aria-disabled') === 'true', minText, boundary, fg: cs.color, bg: cs.backgroundColor };
    }) };
  }, { sel: BUTTON_SELECTOR, idx });
  const { count, out } = await evalAll(null);
  const report = (r, state) => {
    const needText = r.disabled ? 3 : 4.5;
    stats.buttons++;
    if (r.text) stats.minText = Math.min(stats.minText, r.disabled ? 21 : r.minText);
    if (r.text && r.minText < needText) failures.push(`CONTRASTE TEXTO ${label}${state}: ${r.tag} ${r.minText.toFixed(2)}:1 < ${needText} (color ${r.fg} sobre ${r.bg})`);
    if (!r.disabled && !r.tag.startsWith('summary')) stats.minBoundary = Math.min(stats.minBoundary, r.boundary);
    if (!r.disabled && !r.tag.startsWith('summary') && r.boundary < 3) failures.push(`BOTÓN SIN BORDE/RELLENO VISIBLE ${label}${state}: ${r.tag} ${r.boundary.toFixed(2)}:1 < 3 frente a su fondo`);
  };
  for (const r of out) report(r, '');
  if (hover) {
    const seen = new Set();
    for (const r of out) {
      if (r.disabled || seen.has(r.tag) || seen.size >= 25) continue;
      seen.add(r.tag);
      const loc = page.locator(`[data-vc="${r.i}"]`);
      try { await loc.hover({ timeout: 1500 }); } catch { continue; }
      const h = await evalAll(r.i);
      report(h.out[0], ' [hover]');
      await page.mouse.move(0, 0);
    }
  }
  return count;
}

async function check(path, width, scheme) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, colorScheme: scheme, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  // Cualquier 404/4xx de mismo origen (incluido el prefetch RSC `__next.*.txt`) hace fallar la verificación.
  watch(page, errors, `${path} @${width}${scheme === 'dark' ? ' dark' : ''}`);
  await mockRain(page); // Open-Meteo SINTÉTICO: la verificación no depende de la red ni de datos reales
  await page.goto(`${origin}${BASE}${path}`, { waitUntil: 'networkidle' });
  const isMap = path === '/mapa/';
  let mapState = '';
  if (isMap) {
    try {
      await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 });
      await page.waitForTimeout(2500);
      const failed = await page.getByText('No se pudo cargar el mapa base').count();
      mapState = failed > 0 ? 'ERROR-mapa-base' : 'ok';
    } catch { mapState = 'sin-canvas'; }
  } else {
    await page.waitForTimeout(path.startsWith('/estaciones/dmh') || path === '/pronostico/' || path === '/eventos/1983/' ? 1500 : 300);
  }
  const m = await page.evaluate(() => {
    const iw = window.innerWidth;
    const sw = document.documentElement.scrollWidth;
    const off = [];
    if (sw > iw) {
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.right > iw + 1 && r.width > 0) off.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} right=${Math.round(r.right)}`);
        if (off.length >= 5) break;
      }
    }
    return { iw, sw, off, lang: document.documentElement.lang, charts: [...document.querySelectorAll('.chart')].map((c) => Math.round(c.getBoundingClientRect().width)) };
  });
  const tag = `${scheme === 'dark' ? 'dark-' : ''}${path === '/' ? 'inicio' : path.replace(/^\/|\/$/g, '').replace(/\//g, '_')}-${width}`;
  await page.screenshot({ path: join(shots, `${tag}.png`), fullPage: true });
  await assertButtonContrast(page, `${path} @${width}${scheme === 'dark' ? ' dark' : ''}`, { hover: width === 1440 });
  const overflow = m.sw > m.iw;
  const row = { path, width, scheme, overflow, scrollWidth: m.sw, mapState, errors: errors.length };
  rows.push(row);
  if (overflow) failures.push(`DESBORDE ${path} @${width}: scrollWidth ${m.sw} > ${m.iw}; ${m.off.join(' | ')}`);
  if (isMap && mapState !== 'ok') failures.push(`MAPA ${path} @${width}: ${mapState}`);
  for (const e of errors) consoleNotes.push(`${path} @${width}${scheme === 'dark' ? ' dark' : ''}: ${e}`);
  // S30: la sección de prensa se renderiza en la portada, con su aviso y enlaces en pestaña nueva.
  if (path === '/') {
    const prensa = page.getByTestId('prensa');
    if ((await prensa.count()) !== 1) failures.push(`PRENSA @${width}: la sección no está en la portada`);
    else {
      const t = (await prensa.textContent()) ?? '';
      if (!/Qué dice la prensa/.test(t) || !/no los verificamos/.test(t) || !/no oficial/.test(t)) failures.push(`PRENSA @${width}: falta el título o el aviso`);
      await prensa.locator('summary').click();
      const links = prensa.locator('li a');
      if ((await links.count()) < 1 || !(await links.first().isVisible())) failures.push(`PRENSA @${width}: sin titulares visibles`);
      else if ((await links.first().getAttribute('target')) !== '_blank' || !/noopener/.test((await links.first().getAttribute('rel')) ?? '')) failures.push(`PRENSA @${width}: el enlace no abre en pestaña nueva con noopener`);
      await prensa.screenshot({ path: join(shots, `prensa-${scheme}-${width}.png`) });
      if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) failures.push(`PRENSA @${width}: desborde horizontal`);
    }
  }
  // Menú hamburguesa por debajo de 860 px
  if (path === '/' && scheme === 'light' && (width === 360 || width === 768)) {
    const toggle = page.locator('.nav-toggle');
    if (!(await toggle.isVisible())) failures.push(`MENÚ @${width}: el botón hamburguesa no está visible`);
    else {
      await toggle.click();
      const exp = await toggle.getAttribute('aria-expanded');
      const linkVisible = await page.locator('.nav-panel a').first().isVisible();
      await page.keyboard.press('Escape');
      const after = await toggle.getAttribute('aria-expanded');
      if (exp !== 'true' || !linkVisible || after !== 'false') failures.push(`MENÚ @${width}: aria-expanded=${exp}, visible=${linkVisible}, tras Esc=${after}`);
      await toggle.click();
      await page.screenshot({ path: join(shots, `menu-abierto-${width}.png`) });
    }
  }
  // Navegación por enlace (el prefetch RSC de Next 16 no existe en hosting estático; la navegación debe seguir funcionando)
  if (path === '/' && scheme === 'light' && width === 1440) {
    await page.locator('.nav a', { hasText: 'Metodología' }).click();
    await page.waitForURL(/metodologia/, { timeout: 10000 }).catch(() => {});
    const h1 = await page.locator('h1').first().textContent().catch(() => '');
    if (!page.url().includes('/metodologia/') || !h1) failures.push(`NAVEGACIÓN: clic en Metodología no llegó (${page.url()})`);
  }
  if (path === '/' && width >= 1024 && (await page.locator('.nav-toggle').isVisible())) failures.push(`MENÚ @${width}: hamburguesa visible en escritorio`);
  if (m.lang !== 'es') failures.push(`LANG ${path}: ${m.lang}`);
  await ctx.close();
}

for (const path of PAGES) for (const width of WIDTHS) await check(path, width, 'light');
for (const [path, width] of DARK) await check(path, width, 'dark');
openAll = true;

// Pronóstico de Open-Meteo SINTÉTICO (solo para esta verificación; no son datos reales): 16 días con un día de lluvia muy fuerte.
function syntheticRainBody() {
  const days = Array.from({ length: 16 }, (_, k) => new Date(Date.now() + k * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' }));
  return {
    daily_units: { time: 'iso8601', precipitation_sum: 'mm', precipitation_probability_max: '%' },
    daily: { time: days, precipitation_sum: days.map((_, k) => (k === 2 ? 62 : k === 5 ? 25 : 0.4)), precipitation_probability_max: days.map((_, k) => (k === 2 ? 85 : k === 5 ? 60 : 10)) },
    hourly: { time: days.flatMap((d) => [`${d}T12:00`, `${d}T13:00`]), precipitation: days.flatMap((_, k) => [k === 2 ? 14 : 0.1, 0.1]) },
  };
}
async function mockRain(page) {
  await page.route('**/api.open-meteo.com/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticRainBody()) }));
  await mockEmas(page);
}
// S23 — estaciones automáticas de la DMH SINTÉTICAS (no son datos reales; la verificación no depende de la hora ni del feed real).
// Alrededor de CIUDADANO (-25,28 / -57,63): una al día a ~3 km con 2,4 mm hoy, una MÁS cercana que no transmite desde hace días, una lejana al día con un valor ayer muy alto y una sin lecturas.
function syntheticEmas() {
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const local = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' });
  const st = (code, name, lat, lon, extra = {}) => ({ code, omm_code: null, name, city: 'Ciudad sintética', department: 'Central', network: 'Red sintética', lat, lon, elevation_m: 100, station_type: 'Meteorológica Automática', source_status: 'activo', ...extra });
  const row = (code, status, minAgo, rest = {}) => ({ code, status, obs_at: minAgo === null ? null : iso(now - minAgo * 60000), delay_hours: minAgo === null ? null : Math.round((minAgo / 60) * 100) / 100, rain_mm: 0, temp_c: 27.5, humidity_pct: 70, wind_ms: 3, today_mm: null, today_last_at: null, yesterday_mm: null, ...rest });
  const stations = { generated_at: iso(now), source_id: 'dmh-emas', source_url: 'https://example.invalid/emas/data.json', stations: [
    st('S0001', 'Estación sintética Centro', -25.3, -57.63),
    st('S0002', 'Estación sintética Cercana sin transmitir', -25.281, -57.631),
    st('S0003', 'Estación sintética Lejana', -25.84, -54.97),
    st('S0004', 'Estación sintética Sin lecturas', -24.0, -56.0),
  ], rejected_stations: 0, limitations: ['Sintético'] };
  const latest = { generated_at: iso(now), source_updated_at: iso(now), today: local(now), yesterday: local(now - 86400000), thresholds: [{ id: 'actualizado', name: 'Actualizado', min_hours: 0, max_hours: 2 }],
    run: { status: 'success', at: iso(now), error: null }, stations: [
    row('S0001', 'actualizado', 10, { today_mm: 2.4, today_last_at: iso(now - 3 * 3600e3), yesterday_mm: 0 }),
    row('S0002', 'retraso_persistente', 100 * 60, { today_mm: null, yesterday_mm: null }),
    row('S0003', 'actualizado', 20, { today_mm: 0, yesterday_mm: 236.2 }),
    row('S0004', 'sin_datos', null, { rain_mm: null, temp_c: null, humidity_pct: null, wind_ms: null }),
  ] };
  return { stations, latest };
}
async function mockEmas(page) {
  const e = syntheticEmas();
  await page.route('**/data/v1/emas/stations.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(e.stations) }));
  await page.route('**/data/v1/emas/latest.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(e.latest) }));
}
// Cuenta píxeles «agua azul» y «rayado ámbar» de la capa WebGL dentro del mapa ciudadano (captura del elemento, decodificada en el navegador).
async function waterPixels(page, selector) {
  const buf = await page.locator(selector).first().screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let blue = 0, amber = 0, line = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (b > 120 && b - r > 80 && b - g > 40) blue++;
      else if (r > 215 && g > 130 && g < 200 && b < 90) amber++;
      else if (r < 30 && g < 35 && b < 40) line++;
    }
    return { blue, amber, line, total: img.width * img.height };
  }, buf.toString('base64'));
}

// Flujo e2e de «¿Me llega el agua?»: coordenadas genéricas del centro de Asunción por URL (no son una vivienda real).
const CIUDADANO = { lat: -25.28, lon: -57.63 };
const answersLog = [];
async function e2eCiudadano(width, scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, colorScheme: scheme, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `e2e @${width}${scheme === 'dark' ? ' dark' : ''}`);
  const fail = (m) => failures.push(`E2E ciudadano @${width}: ${m}`);
  await mockRain(page);
  await page.goto(`${origin}${BASE}/me-llega-el-agua/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`, { waitUntil: 'networkidle' });
  const resp = page.getByTestId('respuesta');
  await resp.waitFor({ timeout: 20000 });
  if ((await resp.getAttribute('aria-live')) !== 'polite') fail('la región de respuesta no tiene aria-live="polite"');
  const card = page.locator('.answer').first();
  await page.waitForFunction(() => { const t = document.querySelector('.answer .answer-title'); return t && !/Calculando/.test(t.textContent ?? ''); }, null, { timeout: 20000 }).catch(() => fail('la tarjeta nunca salió de «Calculando…»'));
  try { await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }); await page.waitForTimeout(2500); } catch { fail('el mapa no creó canvas'); }
  if ((await page.getByText('No se pudo cargar el mapa base').count()) > 0 || (await page.locator('.msg-error').count()) > 0) fail('el mapa muestra un error');
  for (const [label, shot] of [['Hoy', 'hoy'], ['En 1 semana', 'semana'], ['En 2 semanas', 'dos-semanas']]) {
    await page.getByRole('button', { name: label, exact: true }).click();
    await page.waitForTimeout(1200);
    const title = (await card.locator('.answer-title').textContent())?.trim();
    const river = (await page.locator('.river-main').first().textContent())?.trim();
    if (!title) fail(`sin título de respuesta (${label})`);
    if ((await card.locator('svg.tone-icon').count()) === 0) fail('sin ícono');
    answersLog.push(`@${width} ${label}: ${title} | ${river}`);
    await page.screenshot({ path: join(shots, `ciudadano-${shot}-${width}.png`), fullPage: true });
  }
  // Selector de escenario: visible con fecha cercana, y el pesimista cambia la simulación
  const selEsc = page.getByTestId('selector-escenario');
  if (!(await selEsc.isVisible())) fail('no se ve el selector de escenario con una fecha cercana');
  if ((await selEsc.getByRole('radio').count()) !== 3) fail('el selector de escenario no tiene 3 opciones');
  await page.getByRole('button', { name: 'En 1 semana', exact: true }).click();
  await page.waitForTimeout(800);
  const riverProb = (await page.locator('.river-main').first().textContent())?.trim();
  await selEsc.getByRole('radio', { name: /Pesimista razonable/ }).check();
  await page.waitForTimeout(800);
  const riverPes = (await page.locator('.river-main').first().textContent())?.trim();
  if (riverProb === riverPes) fail('el escenario pesimista no cambió el nivel de la respuesta');
  if (!/pesimista/i.test((await resp.textContent()) ?? '')) fail('la respuesta no rotula el escenario pesimista');
  if (!/pesimista/i.test((await page.getByTestId('fuente-cuadro').first().textContent()) ?? '')) fail('el encabezado de la simulación (y lo exportado) no rotula el escenario pesimista');
  await selEsc.getByRole('radio', { name: /Lo más probable/ }).check();
  // Más allá de 14 días
  await page.locator('#rango-hasta').fill(await page.evaluate(() => { const d = new Date(Date.now() + 40 * 86400000); return d.toISOString().slice(0, 10); }));
  await page.waitForTimeout(600);
  const txt = (await resp.textContent()) ?? '';
  if (!txt.includes('Perspectiva, muy incierta') || !/no oficial/i.test(txt)) fail('a +40 días no muestra la perspectiva rotulada como muy incierta / no oficial');
  if (!/peor caso razonable/.test(txt)) fail('a +40 días falta la frase con el peor caso razonable');
  if (!(await page.getByTestId('selector-escenario').isVisible())) fail('no se ve el selector de escenario con una fecha lejana');
  await page.getByTestId('selector-escenario').getByRole('radio', { name: /ritmo de la última semana/ }).check();
  await page.waitForTimeout(600);
  if (!/próximas 2 semanas/.test((await resp.textContent()) ?? '')) fail('a +40 días el escenario «ritmo» no explica que solo llega a 2 semanas');
  await page.getByTestId('selector-escenario').getByRole('radio', { name: /Lo más probable/ }).check();
  await page.waitForTimeout(600);
  if ((await page.locator('.answer .answer-title').first().textContent())?.includes('perspectiva') !== true) fail('el título de la respuesta no aclara que es perspectiva');
  await page.screenshot({ path: join(shots, `ciudadano-mas-alla-${width}.png`) });
  // S20 — el mapa muestra AGUA (azul) y no una banda amarilla: con la fecha de hoy y con el fin de la perspectiva
  const mapSel = '.citizen-map';
  await page.getByRole('button', { name: 'Hoy', exact: true }).click();
  await page.waitForTimeout(1500);
  const wHoy = await waterPixels(page, mapSel);
  answersLog.push(`@${width} agua azul hoy: ${wHoy.blue} px (ámbar ${wHoy.amber}, línea ${wHoy.line})`);
  if (wHoy.blue < 1500) fail(`el mapa de hoy casi no muestra agua azul (${wHoy.blue} px)`);
  if (wHoy.amber < 200) fail(`el rayado ámbar «podría llegar» no se ve por defecto (${wHoy.amber} px)`);
  const fin = page.getByRole('button', { name: /^Fin de (marzo|febrero|enero)/ }).last();
  if ((await fin.count()) > 0) {
    await fin.click();
    await page.waitForTimeout(1500);
    const wFin = await waterPixels(page, mapSel);
    answersLog.push(`@${width} agua azul al fin de la perspectiva: ${wFin.blue} px`);
    if (wFin.blue < 1500) fail(`al fin de la perspectiva el mapa casi no muestra agua azul (${wFin.blue} px)`);
    if (await fin.getAttribute('aria-pressed') !== 'true') fail('el botón «Fin de …» no queda marcado');
    // El interruptor oculta el rayado ámbar
    await page.getByLabel(/peor caso razonable \(rayado ámbar\)/).uncheck();
    // S28: las calles naranjas tienen casilla propia; se apagan aparte para medir solo el rayado.
    await page.getByTestId('toggle-calles-peor').uncheck();
    await page.waitForTimeout(1200);
    const wAmb = await waterPixels(page, mapSel);
    if (wAmb.amber > 50) fail(`con el peor caso oculto sigue el rayado ámbar (${wAmb.amber} px)`);
    await page.getByLabel(/peor caso razonable \(rayado ámbar\)/).check();
    await page.getByTestId('toggle-calles-peor').check();
  } else fail('no hay botón «Fin de …» (¿perspectiva publicada?)');
  // S20 — rango «desde / hasta»: el calendario marca (o no) el atajo y ▶ recorre SOLO ese rango, con fecha en el enlace
  await page.getByRole('button', { name: 'En 1 semana', exact: true }).click();
  if ((await page.getByRole('button', { name: 'En 1 semana', exact: true }).getAttribute('aria-pressed')) !== 'true') fail('«En 1 semana» no queda marcado');
  const isoPlus = (n) => page.evaluate((k) => new Date(Date.now() + k * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' }), n);
  await page.locator('#rango-hasta').fill(await isoPlus(8));
  if ((await page.locator('[data-testid=rango-fechas] button[aria-pressed=true]').count()) !== 0) fail('con «hasta» = hoy + 8 no debería haber atajo marcado');
  await page.locator('#rango-hasta').fill(await isoPlus(3));
  if ((await page.getByRole('button', { name: 'En 3 días', exact: true }).getAttribute('aria-pressed')) !== 'true') fail('al elegir hoy + 3 en el calendario no se marcó «En 3 días»');
  const d1 = await isoPlus(1); const d5 = await isoPlus(5);
  await page.locator('#rango-desde').fill(d1);
  await page.locator('#rango-hasta').fill(d5);
  if ((await page.locator('[data-testid=rango-fechas] button[aria-pressed=true]').count()) !== 0) fail('con «desde» ≠ hoy ningún atajo debe quedar marcado');
  await page.getByRole('button', { name: /Ver día por día/ }).click();
  const seen = new Set();
  for (let i = 0; i < 24; i++) {
    const f = new URLSearchParams(await page.evaluate(() => window.location.search)).get('fecha');
    if (f) seen.add(f);
    const lbl = (await page.getByTestId('fecha-mostrada').textContent()) ?? '';
    if (/paso 5 de 5/.test(lbl)) break;
    await page.waitForTimeout(500);
  }
  const qs = new URLSearchParams(await page.evaluate(() => window.location.search));
  if (qs.get('desde') !== d1 || qs.get('hasta') !== d5) fail(`el enlace no lleva el rango (${qs.get('desde')} → ${qs.get('hasta')}, esperaba ${d1} → ${d5})`);
  for (const f of seen) if (f < d1 || f > d5) fail(`▶ salió del rango: ${f} no está entre ${d1} y ${d5}`);
  if (seen.size < 2) fail(`▶ no avanzó por los días del rango (vio ${[...seen].join(', ') || 'ninguno'})`);
  if (!/paso 5 de 5/.test((await page.getByTestId('fecha-mostrada').textContent()) ?? '')) fail('▶ no llegó al último día del rango');
  answersLog.push(`@${width} ▶ ${d1} → ${d5}: fechas vistas ${[...seen].sort().join(', ')}`);
  // ▶ en 30 días muestra días consecutivos (no saltea) y la velocidad se elige y se recuerda
  const speedSel = page.getByTestId('velocidad');
  const speedText = (await speedSel.textContent().catch(() => '')) ?? '';
  for (const t of ['Lenta (2,5 s por día)', 'Normal (1,5 s por día)', 'Rápida (0,8 s por día)']) if (!speedText.includes(t)) fail(`falta la opción de velocidad «${t}»`);
  if ((await speedSel.inputValue()) !== 'normal') fail('la velocidad por defecto no es «Normal»');
  await speedSel.selectOption('rapida');
  if ((await page.evaluate(() => localStorage.getItem('pronostica:velocidad'))) !== 'rapida') fail('la velocidad elegida no se recuerda');
  const d30 = await isoPlus(30);
  await page.locator('#rango-desde').fill(d1);
  await page.locator('#rango-hasta').fill(d30);
  await page.evaluate(() => {
    window.__pasos = new Map();
    window.__espia = setInterval(() => {
      const m = /paso (\d+) de (\d+)/.exec(document.querySelector('[data-testid=fecha-mostrada]')?.textContent ?? '');
      const f = new URLSearchParams(window.location.search).get('fecha');
      if (m && m[2] === '30' && f) window.__pasos.set(Number(m[1]), f);
    }, 80);
  });
  await page.getByRole('button', { name: /Ver día por día|Seguir/ }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid=rango-fechas]')?.getAttribute('data-playback') === 'finished', null, { timeout: 60000 }).catch(() => fail('▶ de 30 días nunca terminó'));
  const pasos = await page.evaluate(() => { clearInterval(window.__espia); return [...window.__pasos].sort((a, b) => a[0] - b[0]); });
  const salto = pasos.find(([n, f], i) => i > 0 && (n !== pasos[i - 1][0] + 1 || (Date.parse(f) - Date.parse(pasos[i - 1][1])) !== 86400000));
  if (pasos.length < 29 || salto) fail(`▶ de 30 días saltea días (${pasos.length} vistos${salto ? `, salto en ${salto.join(' ')}` : ''})`);
  answersLog.push(`@${width} ▶ 30 días: ${pasos.length} pasos consecutivos (${pasos[0]?.[1]} → ${pasos.at(-1)?.[1]})`);
  await speedSel.selectOption('normal');
  await page.locator('#rango-desde').fill(d1);
  await page.locator('#rango-hasta').fill(d5);
  // Un enlace compartido reproduce el rango
  const shared = await page.evaluate(() => window.location.href);
  await page.goto(shared, { waitUntil: 'networkidle' });
  if ((await page.locator('#rango-desde').inputValue()) !== d1 || (await page.locator('#rango-hasta').inputValue()) !== d5) fail('el enlace compartido no reproduce el rango');
  // Lluvia por lugar (Open-Meteo sintético) y selector de ubicación único
  await page.getByTestId('lluvia-lugar').waitFor({ timeout: 15000 }).catch(() => fail('sin bloque de lluvia por lugar'));
  const rainTxt = (await page.getByTestId('lluvia-lugar').textContent().catch(() => '')) ?? '';
  if (!/probabilidad/.test(rainTxt) || !/Open-Meteo/.test(rainTxt)) fail(`bloque de lluvia sin probabilidad/atribución: ${rainTxt.slice(0, 120)}`);
  if ((await page.getByTestId('location-picker').count()) < 1) fail('sin LocationPicker');
  await page.locator('#loc').fill('https://www.google.com/maps/place/X/@-25.30,-57.60,17z');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.waitForTimeout(800);
  if (!/lat=-25\.30000&lon=-57\.60000/.test(await page.evaluate(() => window.location.search))) fail('pegar un enlace de Google Maps no movió el punto (URL)');
  await page.locator('#loc').fill('https://maps.app.goo.gl/AbCdEf123');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  if (!(await page.getByText(/enlace corto/).count())) fail('el enlace corto no explica qué hacer');
  // Evidencia satelital de apoyo (S15): una frase en español sobre la última pasada, con la cautela del radar
  await page.locator('.sar-evidence p').first().waitFor({ timeout: 20000 }).catch(() => fail('sin evidencia satelital (.sar-evidence)'));
  const sarText = (await page.locator('.sar-evidence').first().textContent().catch(() => '')) ?? '';
  if (!/pasada del sat[eé]lite/i.test(sarText) || !/radar/i.test(sarText)) fail(`evidencia satelital sin la frase esperada: ${sarText.slice(0, 120)}`);
  answersLog.push(`@${width} satélite: ${sarText.replace(/\s+/g, ' ').slice(0, 160)}`);
  // Guardar un lugar y que sobreviva a la recarga (solo localStorage)
  await page.getByRole('button', { name: 'En 1 semana', exact: true }).click();
  await page.locator('#place-name').fill('Mi casa');
  await page.getByRole('button', { name: 'Guardar lugar' }).click();
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Mi casa/ }).first().waitFor({ timeout: 15000 }).catch(() => fail('el lugar guardado no sobrevivió a la recarga'));
  // Comparte: el enlace de WhatsApp lleva la fecha y el lugar
  const wa = await page.getByRole('link', { name: 'Compartir por WhatsApp' }).getAttribute('href');
  if (!wa?.startsWith('https://wa.me/?text=') || !decodeURIComponent(wa).includes('lat=')) fail('enlace de WhatsApp inválido');
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  await assertButtonContrast(page, `/me-llega-el-agua/ con lugar guardado @${width} ${scheme}`, { hover: width >= 1024 });
  for (const e of errors) consoleNotes.push(`/me-llega-el-agua/ e2e @${width}: ${e}`);
  await ctx.close();
}
// Capa «Agua observada por satélite» (S15) en /mapa/ y /escenarios/: casilla, selector de pasadas, leyenda, pie con fecha y fuente
async function e2eSar(path, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  const isPrefetch = (u) => /\/__next\.[^/]*\.txt\?_rsc=/.test(u);
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource.*404/.test(m.text())) errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => isPrefetch(r.url()) || errors.push(`requestfailed: ${r.url()} (${r.failure()?.errorText})`));
  page.on('response', (r) => { if (r.status() >= 400 && !isPrefetch(r.url())) errors.push(`http ${r.status()}: ${r.url()}`); });
  const fail = (m) => failures.push(`SAR ${path} @${width}: ${m}`);
  await page.goto(`${origin}${BASE}${path}`, { waitUntil: 'networkidle' });
  try { await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }); await page.waitForTimeout(2500); } catch { fail('el mapa no creó canvas'); }
  const box = page.getByLabel('Agua observada por satélite (radar)');
  await box.waitFor({ timeout: 15000 }).catch(() => fail('no aparece la casilla de la capa'));
  await box.check();
  const select = page.locator('.sar-date select');
  await select.waitFor({ timeout: 15000 }).catch(() => fail('no aparece el selector de fecha de pasada'));
  const n = await select.locator('option').count();
  if (n < 2) fail(`el selector tiene ${n} pasadas`);
  await page.waitForTimeout(2500);
  const legend = await page.locator('.sar-legend').isVisible().catch(() => false);
  const caption = (await page.locator('.sar-panel .help[role=status]').first().textContent().catch(() => '')) ?? '';
  if (!legend) fail('sin leyenda');
  if (!/radar/.test(caption) || !/estimaci[oó]n autom[aá]tica/.test(caption)) fail(`pie sin rótulo de radar: ${caption.slice(0, 100)}`);
  if ((await page.locator('.msg-error').count()) > 0) fail('hay un mensaje de error');
  // La imagen de la capa debe estar en el estilo del mapa (fuente image visible)
  await page.screenshot({ path: join(shots, `sar-${path.replace(/\//g, '')}-${width}.png`), fullPage: true });
  if (path === '/escenarios/') {
    await page.locator('#sar-h').waitFor({ timeout: 15000 }).catch(() => fail('sin la sección de serie de agua observada'));
    await page.locator('.sar-chart canvas').first().waitFor({ timeout: 15000 }).catch(() => fail('el gráfico de área vs nivel no dibujó'));
  }
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  for (const e of errors) consoleNotes.push(`${path} sar @${width}: ${e}`);
  await ctx.close();
}
for (const w of [390, 1440]) for (const p of ['/mapa/', '/escenarios/']) await e2eSar(p, w);
// S20 — el mismo selector de ubicación en /mapa/ y /escenarios/: enlace de Google Maps → mismo parámetro ?lat=&lon=
async function e2eLocationPicker(path, width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await mockRain(page);
  const fail = (m) => failures.push(`LocationPicker ${path} @${width}: ${m}`);
  await page.goto(`${origin}${BASE}${path}`, { waitUntil: 'networkidle' });
  const picker = page.getByTestId('location-picker').first();
  await picker.waitFor({ timeout: 20000 }).catch(() => fail('no aparece el selector de ubicación'));
  if ((await picker.getByRole('button', { name: /Usar mi ubicación/ }).count()) !== 1) fail('falta «Usar mi ubicación»');
  const input = picker.locator('input[type=text]').first();
  await input.fill('-25.2867, -57.647');
  await picker.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.waitForTimeout(1500);
  if (!/lat=-25\.28670&lon=-57\.64700/.test(await page.evaluate(() => window.location.search))) fail('las coordenadas no quedaron en la URL (?lat=&lon=)');
  await input.fill('https://maps.app.goo.gl/AbCdEf123');
  await picker.getByRole('button', { name: 'Buscar', exact: true }).click();
  if (!(await page.getByText(/enlace corto/).count())) fail('el enlace corto no explica qué hacer');
  if ((await picker.getByRole('button', { name: /Copiar enlace de este punto/ }).count()) !== 1) fail('falta «Copiar enlace de este punto»');
  await ctx.close();
}
for (const p of ['/mapa/', '/escenarios/']) for (const w of [390, 1440]) await e2eLocationPicker(p, w);
await e2eCiudadano(390);
// S18 — capas MADES – SIAGUAPY en /mapa/: casillas, leyenda con atribución y estado legal, y la cuenca/unidad/curso con nombre en la ficha del punto
async function e2eSiaguapy(width, scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1, colorScheme: scheme });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `SIAGUAPY @${width} ${scheme}`);
  const fail = (m) => failures.push(`SIAGUAPY @${width} ${scheme}: ${m}`);
  // Limpio: dentro del área piloto y de la cuenca «Arroyo Itay» (MADES 2012)
  await page.goto(`${origin}${BASE}/mapa/?lat=-25.17&lon=-57.48`, { waitUntil: 'networkidle' });
  try { await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }); await page.waitForTimeout(2500); } catch { fail('el mapa no creó canvas'); }
  const settle = (id) => page.waitForFunction((tid) => { const e = document.querySelector(`[data-testid=${tid}]`); return e && !/Calculando/.test(e.textContent ?? ''); }, id, { timeout: 20000 });
  await settle('siag-cuenca').catch(() => fail('la ficha no salió de «Calculando…» en la cuenca'));
  const cuenca = (await page.getByTestId('siag-cuenca').textContent().catch(() => '')) ?? '';
  const unidad = (await page.getByTestId('siag-unidad').textContent().catch(() => '')) ?? '';
  const nombre = (await page.getByTestId('siag-nombre').textContent().catch(() => '')) ?? '';
  if (!/Cuenca Arroyo Itay \(MADES – SIAGUAPY\)/.test(cuenca)) fail(`ficha: cuenca inesperada: ${cuenca.slice(0, 120)}`);
  if (!/Ypacarai y Patino \(MADES – SIAGUAPY/.test(unidad)) fail(`ficha: unidad hidrográfica inesperada: ${unidad.slice(0, 120)}`);
  if (!/nombre según (OpenStreetMap|MADES – SIAGUAPY)/.test(nombre)) fail(`ficha: el curso con nombre no declara la fuente del nombre: ${nombre.slice(0, 120)}`);
  answersLog.push(`@${width} ${scheme} ficha SIAGUAPY: ${cuenca} | ${unidad} | ${nombre}`);
  // Casillas y leyenda
  for (const [label, re] of [['Unidades hidrográficas (MADES)', /unidad hidrogr/i], ['Cuencas (MADES, 2012)', /cuenca/i], ['Red hídrica del área piloto (MADES)', /curso de agua MADES/i]]) {
    const box = page.getByLabel(label);
    await box.waitFor({ timeout: 15000 }).catch(() => fail(`no aparece la casilla «${label}»`));
    await box.check();
    await page.waitForTimeout(600);
    const lg = (await page.locator('.siaguapy-panel .legend').textContent().catch(() => '')) ?? '';
    if (!re.test(lg)) fail(`la leyenda no incluye «${label}»: ${lg.slice(0, 100)}`);
  }
  const lg = (await page.locator('.siaguapy-panel .legend').textContent().catch(() => '')) ?? '';
  if (!/Fuente: MADES – SIAGUAPY/.test(lg) || !/Sin licencia expl[ií]cita/.test(lg) || !/Ley 5282\/2014/.test(lg)) fail(`leyenda sin atribución/estado legal: ${lg.slice(0, 160)}`);
  await page.waitForTimeout(1500);
  if ((await page.locator('.siaguapy-panel [role=alert], .msg-error').count()) > 0) fail('hay un mensaje de error');
  await assertButtonContrast(page, `/mapa/ SIAGUAPY @${width} ${scheme}`);
  await page.screenshot({ path: join(shots, `siaguapy-${width}-${scheme}.png`), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  for (const e of errors) consoleNotes.push(`/mapa/ siaguapy @${width}: ${e}`);
  await ctx.close();
}
await e2eSiaguapy(390);
await e2eSiaguapy(1440);
await e2eSiaguapy(390, 'dark');
await e2eCiudadano(1440);
await e2eCiudadano(390, 'dark');
await e2eCiudadano(1440, 'dark');

// S22 — retrospectiva: rango hacia atrás, atajos del pasado, nivel reconstruido/medido, ▶ de pasado a futuro y agua del satélite
async function diffPixels(page, a, b) {
  return page.evaluate(async ([x, y]) => {
    const load = async (t) => { const i = new Image(); i.src = `data:image/png;base64,${t}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const k = c.getContext('2d', { willReadFrequently: true }); k.drawImage(i, 0, 0); return k.getImageData(0, 0, c.width, c.height).data; };
    const [d1, d2] = [await load(x), await load(y)];
    let n = 0;
    for (let i = 0; i < Math.min(d1.length, d2.length); i += 4) if (Math.abs(d1[i] - d2[i]) + Math.abs(d1[i + 1] - d2[i + 1]) + Math.abs(d1[i + 2] - d2[i + 2]) > 60) n++;
    return n;
  }, [a.toString('base64'), b.toString('base64')]);
}
// Durante ▶ el usuario puede alejar/acercar el mapa y ▶ no lo reencuadra (ni flyTo ni fitBounds por cuadro)
async function assertZoomFreeDuringPlay(page, mapSel, fail, label) {
  const zoomOf = async () => Number(((await page.locator(mapSel).first().getAttribute('data-camera')) ?? '0,0,0').split(',')[2]);
  await page.getByRole('button', { name: /Ver día por día|Seguir/ }).click();
  await page.locator(mapSel).first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  const box = await page.locator(mapSel).first().boundingBox();
  if (!box) return fail(`${label}: sin mapa`);
  const z0 = await zoomOf();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 500);
  await page.waitForTimeout(1500);
  const z1 = await zoomOf();
  if (!(z1 < z0 - 0.2)) fail(`${label}: no se pudo alejar el mapa durante ▶ (zoom ${z0} → ${z1})`);
  const f1 = (await page.getByTestId('cabecera-fecha').textContent()) ?? '';
  await page.waitForTimeout(2500);
  const z2 = await zoomOf();
  const f2 = (await page.getByTestId('cabecera-fecha').textContent()) ?? '';
  if (f1 === f2) fail(`${label}: ▶ no siguió avanzando tras alejar (${f1})`);
  if (Math.abs(z2 - z1) > 0.05) fail(`${label}: el zoom se reinició durante ▶ (${z1} → ${z2})`);
  await page.getByRole('button', { name: /Pausa/ }).click().catch(() => undefined);
  answersLog.push(`${label}: zoom ${z0} → ${z1} (alejado) → ${z2} (sigue igual); cabecera ${f1.trim()} → ${f2.trim()}`);
}
// S19 — al terminar ▶ (y al pausar) el mapa, la cabecera y la fecha se quedan en el cuadro mostrado, hasta que la persona cambie algo
async function assertPlaybackPersists(page, { prefix, mapSel, label, fail }) {
  const from = '2026-12-01';
  const to = '2026-12-04';
  await page.locator(`#${prefix}-desde`).fill(from);
  await page.locator(`#${prefix}-hasta`).fill(to);
  await page.waitForTimeout(1200);
  const head = async () => ((await page.getByTestId('cabecera-fecha').textContent()) ?? '').trim();
  const state = () => page.getByTestId('rango-fechas').getAttribute('data-playback');
  const toHeader = '4 de diciembre de 2026';
  const play = page.getByRole('button', { name: /Ver día por día|Seguir/ });
  // 1) pausa conserva el cuadro actual
  await play.click();
  await page.waitForFunction(() => /diciembre de 2026/.test(document.querySelector('[data-testid=cabecera-fecha]')?.textContent ?? '') && !/ 1 de diciembre/.test(document.querySelector('[data-testid=cabecera-fecha]')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => undefined);
  await page.getByRole('button', { name: /Pausa/ }).click();
  const paused = await head();
  await page.waitForTimeout(2200);
  if ((await head()) !== paused || (await state()) !== 'paused') fail(`${label}: la pausa no conserva el cuadro (${paused} → ${await head()}, estado ${await state()})`);
  // 2) seguir hasta el final: la cabecera queda en «hasta» y el mapa conserva el agua
  await page.getByRole('button', { name: /Seguir|Ver día por día/ }).click();
  await page.waitForFunction(() => document.querySelector('[data-testid=rango-fechas]')?.getAttribute('data-playback') === 'finished', null, { timeout: 15000 }).catch(() => fail(`${label}: ▶ nunca llegó al final`));
  const waterAtEnd = await waterPixels(page, mapSel);
  await page.waitForTimeout(3500);
  const headEnd = await head();
  const waterLater = await waterPixels(page, mapSel);
  if (!headEnd.includes(toHeader)) fail(`${label}: al terminar la cabecera no queda en «hasta» (${headEnd}, esperaba ${toHeader})`);
  if ((await state()) !== 'finished') fail(`${label}: al terminar el estado no queda «finished» (${await state()})`);
  if (!/mostrando:|Mostrando/.test((await page.getByTestId('fecha-mostrada').textContent()) ?? '')) fail(`${label}: sin «Mostrando» al terminar`);
  if (waterLater.blue < 1500) fail(`${label}: al terminar el mapa quedó sin agua (${waterLater.blue} px azules)`);
  if (waterAtEnd.blue > 0 && Math.abs(waterLater.blue - waterAtEnd.blue) > waterAtEnd.blue * 0.1) fail(`${label}: el mapa cambió después de terminar (${waterAtEnd.blue} → ${waterLater.blue} px azules)`);
  const q = new URLSearchParams(await page.evaluate(() => window.location.search));
  if (q.get('hasta') !== to || (q.get('fecha') && q.get('fecha') !== to)) fail(`${label}: el enlace no quedó en el último cuadro (${q.toString()})`);
  answersLog.push(`${label}: ▶ ${from}→${to} termina en «${headEnd}», azul ${waterAtEnd.blue}→${waterLater.blue} px tras 3,5 s, estado finished; pausa conserva «${paused}»`);
}
async function e2eRetro(width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `retro @${width}`);
  const fail = (m) => failures.push(`E2E retrospectiva @${width}: ${m}`);
  await ctx.addInitScript(() => localStorage.setItem('pronostica:velocidad', 'rapida'));
  await mockRain(page);
  await page.goto(`${origin}${BASE}/me-llega-el-agua/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`, { waitUntil: 'networkidle' });
  await page.getByTestId('respuesta').waitFor({ timeout: 20000 });
  await page.waitForFunction(() => { const t = document.querySelector('.answer .answer-title'); return t && !/Calculando/.test(t.textContent ?? ''); }, null, { timeout: 20000 }).catch(() => fail('la tarjeta nunca salió de «Calculando…»'));
  try { await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }); await page.waitForTimeout(2500); } catch { fail('el mapa no creó canvas'); }
  // El calendario deja ir hacia atrás hasta la primera fecha con dato
  const min = await page.locator('#rango-desde').getAttribute('min');
  if (!min || min > '1950-01-01') fail(`«desde» no deja ir hacia atrás (min=${min})`);
  if ((await page.getByTestId('atajos-pasado').count()) === 0) fail('sin atajos del pasado');
  // «Pico 1983»: reconstruido, con aviso, en pasado, con agua y sin imagen satelital (el radar empieza en 2015)
  await page.getByRole('button', { name: 'Pico 1983', exact: true }).click();
  await page.waitForTimeout(1500);
  if ((await page.getByRole('button', { name: 'Pico 1983', exact: true }).getAttribute('aria-pressed')) !== 'true') fail('«Pico 1983» no queda marcado');
  const d1983 = await page.locator('#rango-desde').inputValue();
  if (d1983 !== '1983-05-19' || (await page.locator('#rango-hasta').inputValue()) !== '1983-06-08') fail(`«Pico 1983» no fija 19 may–8 jun 1983 (${d1983})`);
  const t83 = (await page.getByTestId('respuesta').textContent()) ?? '';
  if (!/de 1983, el río en Asunción estaba/.test(t83) || !/reconstruido a partir de Puerto Pilcomayo \(INA\)/.test(t83)) fail(`1983: sin frase en pasado y fuente reconstruida: ${t83.slice(0, 200)}`);
  if ((await page.getByTestId('aviso-reconstruido').count()) === 0) fail('1983: sin el aviso «Reconstruido, no medido»');
  if (!/Ese día el agua del río (SÍ|NO) llegó/.test(t83)) fail('1983: la respuesta no está en pasado');
  const w83 = await waterPixels(page, '.citizen-map');
  answersLog.push(`@${width} retro 1983: azul ${w83.blue} px; ${t83.replace(/\s+/g, ' ').slice(0, 140)}`);
  if (w83.blue < 1500) fail(`1983: el mapa casi no muestra agua (${w83.blue} px)`);
  const sar83 = (await page.getByTestId('sar-retro-resumen').first().textContent().catch(() => '')) ?? '';
  if (!/empieza el 14 de mayo de 2015/.test(sar83)) fail(`1983: no aclara que no hay satélite: ${sar83.slice(0, 120)}`);
  await page.screenshot({ path: join(shots, `retro-1983-${width}.png`), fullPage: true });
  // ▶ recorre 19 may → 8 jun de 1983 de a un día y cada cuadro dice su fuente
  await page.getByRole('button', { name: /Ver día por día/ }).click();
  const tags = new Set();
  for (let i = 0; i < 60; i++) {
    const lbl = (await page.getByTestId('fecha-mostrada').textContent()) ?? '';
    tags.add(((await page.getByTestId('fuente-cuadro').textContent().catch(() => '')) ?? '').trim());
    if (/paso 21 de 21/.test(lbl)) break;
    await page.waitForTimeout(400);
  }
  if (![...tags].some((t) => /reconstruido/.test(t))) fail(`▶ 1983 no rotula la fuente de cada cuadro (${[...tags].join(' | ')})`);
  await assertZoomFreeDuringPlay(page, '.citizen-map .map', fail, `/me-llega-el-agua @${width}`);
  await assertPlaybackPersists(page, { prefix: 'rango', mapSel: '.citizen-map .map', label: `/me-llega-el-agua @${width}`, fail });
  // Un mes hacia atrás: lecturas medidas por la DMH
  await page.getByRole('button', { name: 'Hace 1 mes', exact: true }).click();
  await page.locator('#rango-hasta').fill(await page.evaluate(() => new Date(Date.now() - 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' })));
  await page.waitForTimeout(1200);
  const tMes = (await page.getByTestId('respuesta').textContent()) ?? '';
  if (!/medido por la DMH/.test(tMes)) fail(`«Hace 1 mes»: el último día no dice «medido por la DMH»: ${tMes.slice(0, 160)}`);
  if (!/medido/.test((await page.getByTestId('fuente-cuadro').textContent()) ?? '')) fail('«Hace 1 mes»: el cuadro no dice que es medido');
  // Con el calendario: de un día pasado hasta fin de enero cruza pasado → futuro; ▶ marca la fuente de cada cuadro
  await page.locator('#rango-desde').fill('2026-12-01');
  const finEne = page.getByRole('button', { name: /^Fin de enero/ });
  if ((await finEne.count()) > 0) {
    await page.locator('#rango-hasta').fill('2027-01-31');
    await page.getByRole('button', { name: /Ver día por día/ }).click();
    const srcs = new Set();
    for (let i = 0; i < 140; i++) {
      srcs.add(((await page.getByTestId('fuente-cuadro').textContent().catch(() => '')) ?? '').trim());
      if (/paso 62 de 62/.test((await page.getByTestId('fecha-mostrada').textContent()) ?? '')) break;
      await page.waitForTimeout(450);
    }
    const all = [...srcs].join(' | ');
    answersLog.push(`@${width} ▶ 1 dic → 31 ene: ${all}`);
    if (!/medido|reconstruido/.test(all) || !/(pron[oó]stico|estimaci[oó]n propia|perspectiva)/.test(all)) fail(`▶ pasado→futuro no mezcla fuentes de ambos lados: ${all}`);
    const q = new URLSearchParams(await page.evaluate(() => window.location.search));
    if (q.get('desde') !== '2026-12-01' || q.get('hasta') !== '2027-01-31') fail('el enlace no lleva el rango pasado→futuro');
  }
  // Agua que vio el satélite ese día (hay máscara publicada del 19-12-2026): se superpone y se puede apagar
  await page.locator('#rango-desde').fill('2026-12-19');
  await page.locator('#rango-hasta').fill('2026-12-19');
  await page.waitForTimeout(3000);
  const chk = page.getByLabel(/Agua vista por el satélite ese día/);
  if (!(await chk.isChecked()) || (await chk.isDisabled())) fail('con máscara de ese día, la capa del satélite no está encendida por defecto');
  const sarTxt = (await page.locator('.sar-evidence').first().textContent().catch(() => '')) ?? '';
  if (!/pasada del sat[eé]lite de ese d[ií]a \(19 de diciembre de 2026\)/.test(sarTxt)) fail(`evidencia del lugar no nombra la pasada de ese día: ${sarTxt.slice(0, 160)}`);
  // El mapa se centra antes de cada captura: si no, la cabecera fija puede taparlo en una sola y falsear la diferencia.
  const centerMap = () => page.locator('.citizen-map').first().evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await centerMap();
  await page.waitForTimeout(500);
  const withSar = await page.locator('.citizen-map').first().screenshot();
  await chk.uncheck();
  await centerMap();
  await page.waitForTimeout(1200);
  const noSar = await page.locator('.citizen-map').first().screenshot();
  const diff = await diffPixels(page, withSar, noSar);
  answersLog.push(`@${width} satélite 19-12-2026: ${diff} px cambian al apagar la capa`);
  if (diff < 300) fail(`apagar la capa del satélite casi no cambia el mapa (${diff} px): ¿no se superpuso?`);
  await chk.check();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(shots, `retro-satelite-${width}.png`), fullPage: true });
  // Un día sin máscara cercana: lo dice y da la pasada más cercana con su área, sin inventar imagen
  await page.locator('#rango-desde').fill('2026-11-27');
  await page.locator('#rango-hasta').fill('2026-11-27');
  await page.waitForTimeout(1500);
  const none = (await page.getByTestId('sar-retro-resumen').first().textContent().catch(() => '')) ?? '';
  if (!/La pasada más cercana fue el|Hay una imagen de agua observada/.test(none)) fail(`sin resumen satelital para un día sin pasada: ${none.slice(0, 120)}`);
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  for (const e of errors) consoleNotes.push(`/me-llega-el-agua/ retro @${width}: ${e}`);
  await ctx.close();
}
await e2eRetro(390);
await e2eRetro(1440);

// S19 — /eventos/1983: replay diario reconstruido (banda ±σ, máximo documentado aparte, diferencia) y botón al mapa de /escenarios
async function e2eEvento1983(width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `evento 1983 @${width}`);
  const fail = (m) => failures.push(`E2E /eventos/1983 @${width}: ${m}`);
  await page.goto(`${origin}${BASE}/eventos/1983/`, { waitUntil: 'networkidle' });
  const sec = page.locator('#replay');
  if ((await sec.count()) === 0) return fail('sin la sección «Replay diario de 1983»');
  const txt = ((await page.locator('main').first().textContent()) ?? '').replace(/\s+/g, ' ');
  if (!/Reconstruido a partir de Puerto Pilcomayo \(INA\), no medido/.test(txt)) fail('sin el rótulo «reconstruido a partir de Puerto Pilcomayo (INA), no medido»');
  if (!/9,01 m/.test(txt) || !/8,83 m/.test(txt)) fail('no muestra el máximo documentado (9,01 m) y el reconstruido (8,83 m)');
  const dif = ((await page.getByTestId('diferencia-1983').textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
  if (!/−0,18 m/.test(dif) || !/offset|ajuste/.test(dif)) fail(`sin la diferencia −0,18 m y su causa: ${dif.slice(0, 160)}`);
  try { await page.waitForSelector('.chart canvas', { timeout: 15000 }); } catch { fail('el gráfico del replay no creó canvas'); }
  if (!/relieve de hoy/.test(txt)) fail('sin la nota de que el relieve es el de hoy');
  const href = (await page.getByTestId('ver-en-mapa').getAttribute('href')) ?? '';
  if (!/fuente=combinada/.test(href) || !/desde=1983-04-01/.test(href) || !/hasta=1983-07-30/.test(href)) fail(`el botón no lleva el rango de 1983: ${href}`);
  await page.screenshot({ path: join(shots, `evento-1983-${width}.png`), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  await page.getByTestId('ver-en-mapa').click();
  await page.waitForSelector('[data-testid=cabecera-simulacion]', { timeout: 20000 }).catch(() => fail('el botón no abrió /escenarios'));
  await page.waitForTimeout(1500);
  const head = ((await page.getByTestId('cabecera-simulacion').textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
  if (!/1 de abril de 1983 al 30 de julio de 1983/.test(head) || !/29 de mayo de 1983/.test(head)) fail(`/escenarios no abre con el rango y el día del máximo de 1983: ${head.slice(0, 200)}`);
  for (const e of errors) consoleNotes.push(`evento 1983 @${width}: ${e}`);
  await ctx.close();
}
await e2eEvento1983(390);
await e2eEvento1983(1440);

// S22 — /escenarios con la fuente «Histórico» (fecha pasada) y la capa del satélite que se propone sola
async function e2eEscenariosRetro(width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `escenarios retro @${width}`);
  const fail = (m) => failures.push(`E2E /escenarios retrospectiva @${width}: ${m}`);
  await page.goto(`${origin}${BASE}/escenarios/?fuente=historico&fecha=2026-12-19&desde=2026-12-12&hasta=2026-12-19`, { waitUntil: 'networkidle' });
  try { await page.waitForSelector('.est-ok', { timeout: 20000 }); } catch { fail('no calculó el nivel histórico'); }
  const est = (await page.locator('.est').first().textContent()) ?? '';
  if (!/19 de diciembre de 2026, el río en Asunción estaba/.test(est) || !/medido por la DMH/.test(est)) fail(`estimación histórica sin frase en pasado / fuente: ${est.slice(0, 160)}`);
  if (!/2026-12-12|medido/.test((await page.getByTestId('fuente-cuadro').textContent().catch(() => '')) ?? '')) fail('sin fuente del cuadro');
  if ((await page.locator('#esc-desde').getAttribute('min')) > '1950-01-01') fail('«desde» de /escenarios no deja ir hacia atrás');
  await page.waitForTimeout(2500);
  const chk = page.getByRole('checkbox', { name: /Agua observada por satélite/ });
  if (!(await chk.isChecked())) fail('la capa del satélite no se encendió sola para una fecha con pasada');
  if (!/pasada del 19 de diciembre de 2026/.test((await page.getByTestId('sar-retro-resumen').first().textContent().catch(() => '')) ?? '')) fail('no aclara qué pasada muestra');
  await page.locator('#esc-desde').fill('2026-12-01');
  await page.locator('#esc-hasta').fill('2026-12-21');
  await assertZoomFreeDuringPlay(page, '.scen-main .map', fail, `/escenarios @${width}`);
  await assertPlaybackPersists(page, { prefix: 'esc', mapSel: '.scen-main .map', label: `/escenarios @${width}`, fail });
  await page.locator('#esc-fuente').selectOption('historico');
  await page.locator('#esc-hasta').fill('1983-05-29');
  await page.waitForTimeout(800);
  const e83 = (await page.locator('.est').first().textContent()) ?? '';
  if (!/29 de mayo de 1983/.test(e83) || !/reconstruido/.test(e83)) fail(`1983 en /escenarios sin fuente reconstruida: ${e83.slice(0, 160)}`);
  await page.screenshot({ path: join(shots, `escenarios-retro-${width}.png`), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  for (const e of errors) consoleNotes.push(`/escenarios retro @${width}: ${e}`);
  await ctx.close();
}
await e2eEscenariosRetro(390);
await e2eEscenariosRetro(1440);

// S22 — la misma fecha y el mismo lugar dan lo mismo en /me-llega-el-agua y en /escenarios (fuente combinada)
async function e2eEquivalencia(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `equivalencia @${width}`);
  const fail = (m) => failures.push(`E2E equivalencia ciudadana/escenarios @${width}: ${m}`);
  await mockRain(page);
  const plus = (n) => page.evaluate((k) => new Date(Date.now() + k * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' }), n);
  for (const date of ['2026-12-19', await plus(0), await plus(5), await plus(45)]) {
    await page.goto(`${origin}${BASE}/me-llega-el-agua/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}&desde=${date}&hasta=${date}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => { const t = document.querySelector('.answer .answer-title'); return t && !/Calculando/.test(t.textContent ?? ''); }, null, { timeout: 20000 }).catch(() => fail(`${date}: la tarjeta no calculó`));
    await page.waitForTimeout(1500);
    const sentenceC = ((await page.locator('.river-main').first().textContent()) ?? '').trim();
    const verdictC = ((await page.locator('.answer .answer-title').first().textContent()) ?? '').trim();
    const headC = ((await page.getByTestId('cabecera-simulacion').textContent()) ?? '').replace(/\s+/g, ' ').trim();
    const wC = await waterPixels(page, '.citizen-map');
    await page.goto(`${origin}${BASE}/escenarios/?fecha=${date}&desde=${date}&hasta=${date}&lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.est-ok', { timeout: 20000 }).catch(() => fail(`${date}: /escenarios no calculó`));
    const sentenceE = ((await page.locator('.est strong').first().textContent()) ?? '').trim();
    await page.getByTestId('veredicto-lugar').waitFor({ timeout: 20000 }).catch(() => fail(`${date}: /escenarios sin veredicto del lugar`));
    const verdictE = ((await page.getByTestId('veredicto-lugar').locator('strong').first().textContent().catch(() => '')) ?? '').trim().replace(/\.$/, '');
    const headE = ((await page.getByTestId('cabecera-simulacion').textContent()) ?? '').replace(/\s+/g, ' ').trim();
    await page.waitForTimeout(1500);
    const wE = await waterPixels(page, '.scen-main .map');
    const fracC = wC.blue / wC.total; const fracE = wE.blue / wE.total;
    answersLog.push(`@${width} equivalencia ${date}: «${sentenceC.slice(0, 70)}» · agua azul ${(fracC * 100).toFixed(1)} % vs ${(fracE * 100).toFixed(1)} %`);
    if (sentenceC !== sentenceE) fail(`${date}: el nivel difiere: «${sentenceC}» vs «${sentenceE}»`);
    if (verdictC !== verdictE) fail(`${date}: el veredicto del lugar difiere: «${verdictC}» vs «${verdictE}»`);
    if (headC !== headE) fail(`${date}: la cabecera difiere: «${headC}» vs «${headE}»`);
    if ((wC.blue > 1500) !== (wE.blue > 1500)) fail(`${date}: una pantalla dibuja agua y la otra no (${wC.blue} vs ${wE.blue} px)`);
    if (!/Simulación del/.test(headE) || !/mostrando:/.test(headE)) fail(`${date}: cabecera sin rango/fecha mostrada`);
  }
  for (const e of errors) consoleNotes.push(`equivalencia @${width}: ${e}`);
  await ctx.close();
}
await e2eEquivalencia(1440);


// S21 — lluvia en las pantallas técnicas (ficha del punto, estación, /pronostico) con el Open-Meteo SINTÉTICO de arriba
async function e2eRainTechnical(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `lluvia técnica @${width}`);
  const fail = (m) => failures.push(`Lluvia técnica @${width}: ${m}`);
  await mockRain(page);
  // Ficha del punto en /mapa
  await page.goto(`${origin}${BASE}/mapa/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`, { waitUntil: 'networkidle' });
  const punto = page.getByTestId('lluvia-punto');
  await punto.waitFor({ timeout: 20000 }).catch(() => fail('/mapa: la ficha del punto no tiene el bloque de lluvia'));
  await page.getByTestId('lluvia-resumen').first().waitFor({ timeout: 20000 }).catch(() => fail('/mapa: sin resumen de lluvia a 16 días'));
  const pt = (await punto.textContent().catch(() => '')) ?? '';
  if (!/pr[oó]ximos 16 d[ií]as/.test(pt) || !/lluvia fuerte/.test(pt) || !/Open-Meteo/.test(pt) || !/CC BY 4\.0/.test(pt)) fail(`/mapa: bloque de lluvia sin resumen/lluvia fuerte/atribución: ${pt.slice(0, 160)}`);
  if (!/no es un pron[oó]stico del nivel del r[ií]o/.test(pt)) fail('/mapa: el bloque de lluvia no aclara que no es pronóstico del nivel');
  if ((await punto.locator('.rain-bars li').count()) !== 16) fail('/mapa: la ficha no dibuja 16 días');
  const hond = page.getByTestId('hondonada-punto');
  await page.waitForFunction(() => { const e = document.querySelector('[data-testid=hondonada-punto]'); return e && !/Consultando/.test(e.textContent ?? ''); }, null, { timeout: 20000 }).catch(() => fail('/mapa: el estado de hondonada no salió de «Consultando…»'));
  const ht = (await hond.textContent().catch(() => '')) ?? '';
  if (!/hondonada|piloto/.test(ht)) fail(`/mapa: estado de hondonada inesperado: ${ht.slice(0, 120)}`);
  answersLog.push(`@${width} ficha /mapa hondonada: ${ht}`);
  await page.waitForFunction(() => /m s\.n\.m\.|No se pudo leer el DEM/.test(document.querySelector('main')?.textContent ?? ''), null, { timeout: 20000 }).catch(() => {});
  const mainTxt = (await page.locator('main').textContent()) ?? '';
  if (/No se pudo leer el DEM/.test(mainTxt)) fail('/mapa: la ficha no pudo leer el DEM (elevación)');
  else if (!/m s\.n\.m\./.test(mainTxt)) fail('/mapa: la ficha no muestra la elevación DSM');
  // Fuera del área piloto: lo dice y no inventa
  await page.goto(`${origin}${BASE}/mapa/?lat=-22.5&lon=-55.7`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => { const e = document.querySelector('[data-testid=hondonada-punto]'); return e && !/Consultando/.test(e.textContent ?? ''); }, null, { timeout: 20000 }).catch(() => fail('/mapa fuera del piloto: sin estado de hondonada'));
  if (!/Fuera del área piloto/.test((await page.getByTestId('hondonada-punto').textContent().catch(() => '')) ?? '')) fail('/mapa fuera del piloto: no dice que está fuera del área piloto');
  await page.screenshot({ path: join(shots, `lluvia-ficha-${width}.png`), fullPage: true });
  // Estación con ubicación (Asunción) y estación sin ubicación
  await page.goto(`${origin}${BASE}/estaciones/dmh-2000086218/`, { waitUntil: 'networkidle' });
  const est = page.getByTestId('lluvia-estacion');
  await est.waitFor({ timeout: 20000 }).catch(() => fail('estación con ubicación sin bloque de lluvia'));
  await page.getByTestId('lluvia-resumen').first().waitFor({ timeout: 20000 }).catch(() => fail('estación: sin resumen de lluvia'));
  const et = (await est.textContent().catch(() => '')) ?? '';
  if (!/pr[oó]ximos 7 d[ií]as/.test(et) || !/Open-Meteo/.test(et) || !/CC BY 4\.0/.test(et) || !/lluvia fuerte/.test(et)) fail(`estación: bloque de lluvia incompleto: ${et.slice(0, 160)}`);
  const stations = JSON.parse(readFileSync(resolve(root, '..', '..', 'data', 'published', 'v1', 'stations.json'), 'utf8')).stations;
  const noLoc = stations.find((x) => !x.location);
  if (noLoc) {
    await page.goto(`${origin}${BASE}/estaciones/${noLoc.id}/`, { waitUntil: 'networkidle' });
    if ((await page.getByTestId('lluvia-estacion-sin-ubicacion').count()) !== 1) fail(`estación sin ubicación (${noLoc.id}): falta la nota`);
    if ((await page.getByTestId('lluvia-estacion').count()) !== 0) fail(`estación sin ubicación (${noLoc.id}): no debería mostrar lluvia`);
  } else fail('no hay una estación sin ubicación para verificar la nota');
  await page.goto(`${origin}${BASE}/estaciones/dmh-2000086218/`, { waitUntil: 'networkidle' });
  await page.screenshot({ path: join(shots, `lluvia-estacion-${width}.png`) });
  // /pronostico
  await page.goto(`${origin}${BASE}/pronostico/`, { waitUntil: 'networkidle' });
  const pr = page.getByTestId('lluvia-asuncion');
  await pr.waitFor({ timeout: 20000 }).catch(() => fail('/pronostico sin bloque de lluvia de Gran Asunción'));
  await page.getByTestId('lluvia-resumen').first().waitFor({ timeout: 20000 }).catch(() => fail('/pronostico: sin resumen de lluvia'));
  const prt = (await pr.textContent().catch(() => '')) ?? '';
  if (!/pr[oó]ximos 16 d[ií]as/.test(prt) || !/Open-Meteo/.test(prt) || !/CC BY 4\.0/.test(prt)) fail(`/pronostico: bloque de lluvia incompleto: ${prt.slice(0, 160)}`);
  const ni = (await page.getByTestId('lluvia-no-integrada').textContent().catch(() => '')) ?? '';
  if (!/no es un dato del pron[oó]stico del nivel/.test(ni) || !/se evalu[oó] y no se integr[oó]/.test(ni) || !/0,331/.test(ni)) fail('/pronostico: falta la aclaración de que la lluvia no entra al pronóstico del nivel / cuenca alta evaluada');
  if ((await page.locator('a[href$="outlook-rain-backtest.json"]').count()) !== 1) fail('/pronostico: falta el enlace al JSON del backtest');
  await page.screenshot({ path: join(shots, `lluvia-pronostico-${width}.png`), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('/pronostico: desborde horizontal');
  await ctx.close();
}
// Si Open-Meteo falla o no hay red, el bloque lo dice y no muestra valores de reemplazo
async function e2eRainOffline(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const fail = (m) => failures.push(`Lluvia sin red @${width}: ${m}`);
  await page.route('**/api.open-meteo.com/**', (route) => route.abort('internetdisconnected'));
  await page.goto(`${origin}${BASE}/pronostico/`, { waitUntil: 'networkidle' });
  const pr = page.getByTestId('lluvia-asuncion');
  await pr.waitFor({ timeout: 20000 }).catch(() => fail('sin bloque'));
  await pr.getByText(/No pudimos consultar el pron[oó]stico de lluvia/).waitFor({ timeout: 20000 }).catch(() => fail('no muestra el error de red'));
  if ((await pr.locator('.rain-bars').count()) !== 0) fail('muestra barras de lluvia sin datos');
  if (!/CC BY 4\.0/.test((await pr.textContent()) ?? '')) fail('sin atribución en el estado de error');
  await ctx.close();
}
// S21 — capa «Zonas donde se junta el agua de lluvia» en /mapa, /me-llega-el-agua y /escenarios (apagada por defecto)
async function pixelDiff(page, bufA, bufB) {
  return page.evaluate(async ([a, b]) => {
    const load = async (x) => { const i = new Image(); i.src = `data:image/png;base64,${x}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
    const [da, db] = await Promise.all([load(a), load(b)]);
    let n = 0;
    for (let i = 0; i < da.length; i += 4) if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 60) n++;
    return n;
  }, [bufA.toString('base64'), bufB.toString('base64')]);
}
async function e2ePonding(path, width, scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, colorScheme: scheme, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `hondonadas ${path} @${width}`);
  const fail = (m) => failures.push(`Hondonadas ${path} @${width} ${scheme}: ${m}`);
  await mockRain(page);
  await page.goto(`${origin}${BASE}${path}?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`, { waitUntil: 'networkidle' });
  try { await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }); await page.waitForTimeout(2500); } catch { fail('el mapa no creó canvas'); }
  const panel = page.getByTestId('ponding-panel');
  await panel.waitFor({ timeout: 15000 }).catch(() => fail('no aparece el panel de la capa'));
  const box = page.getByRole('checkbox', { name: 'Zonas donde se junta el agua de lluvia' });
  if ((await box.count()) !== 1) { fail('no aparece la casilla'); await ctx.close(); return; }
  if (await box.isChecked()) fail('la capa debe estar apagada por defecto');
  if ((await panel.getAttribute('data-ponding-state')) !== 'off') fail('estado inicial distinto de «off»');
  if ((await page.locator('.ponding-legend').count()) !== 0) fail('la leyenda no debería verse con la capa apagada');
  const mapSel = path === '/me-llega-el-agua/' ? '.citizen-map' : '.map';
  const before = path === '/mapa/' ? await page.locator(mapSel).first().screenshot() : null;
  await box.check();
  await page.waitForFunction(() => document.querySelector('[data-testid=ponding-panel]')?.getAttribute('data-ponding-state') === 'ready' && document.querySelector('[data-testid=ponding-panel]')?.getAttribute('data-ponding-applied') === 'true', null, { timeout: 20000 }).catch(() => fail('la capa no llegó a «ready»/aplicada al mapa'));
  await page.waitForTimeout(1500);
  const legend = page.locator('.ponding-legend');
  if (!(await legend.isVisible().catch(() => false))) fail('sin leyenda');
  const lt = (await legend.textContent().catch(() => '')) ?? '';
  if (!/somera/.test(lt) || !/profunda/.test(lt) || !/0,5 m/.test(lt) || !/1,0 m/.test(lt)) fail(`leyenda sin las dos clases/umbrales: ${lt.slice(0, 140)}`);
  const pt = (await panel.textContent().catch(() => '')) ?? '';
  if (!/DSM/.test(pt) || !/edificios y [aá]rboles/.test(pt) || !/[aá]rea\s+piloto/.test(pt) || !/validado/.test(pt) || !/No se modela el desag[uü]e/.test(pt) || !/no es p[uú]blica/.test(pt)) fail('el pie no declara los límites del método');
  // los colores de la leyenda salen de los tokens (claro/oscuro): el relleno no es transparente
  const sw = await page.locator('.sw-pond-deep').evaluate((e) => getComputedStyle(e).backgroundColor);
  if (!sw || /rgba\(0, 0, 0, 0\)|transparent/.test(sw)) fail(`el color de la clase profunda no viene del token (${sw})`);
  if (path === '/mapa/') {
    const during = await page.locator(mapSel).first().screenshot();
    const diff = await pixelDiff(page, before, during);
    answersLog.push(`@${width} ${scheme} /mapa hondonadas: ${diff} px distintos con la capa encendida`);
    if (diff < 2000) fail(`la capa encendida casi no cambia el mapa (${diff} px)`);
  }
  await page.screenshot({ path: join(shots, `hondonadas-${path.replace(/\//g, '')}-${width}-${scheme}.png`), fullPage: true });
  // Drenes de OSM: contexto, con el aviso de que no es la red oficial
  const drain = page.getByLabel('Drenes y alcantarillas (OSM, solo contexto)');
  if ((await drain.count()) === 1 && !(await drain.isDisabled())) {
    await drain.check();
    if (!/no es p[uú]blica/.test((await panel.textContent()) ?? '') || !/NO est[aá] modelada/.test((await panel.textContent()) ?? '')) fail('los drenes no llevan el aviso de red pluvial oficial');
    await drain.uncheck();
  }
  await box.uncheck();
  if ((await panel.getAttribute('data-ponding-state')) !== 'off' || (await panel.getAttribute('data-ponding-applied')) !== 'false') fail('al apagar, la capa sigue aplicada');
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  await assertButtonContrast(page, `${path} hondonadas @${width} ${scheme}`);
  for (const e of errors) consoleNotes.push(`${path} hondonadas @${width}: ${e}`);
  await ctx.close();
}
for (const w of [390, 1440]) await e2eRainTechnical(w);
await e2eRainOffline(390);
for (const p of ['/mapa/', '/me-llega-el-agua/', '/escenarios/']) for (const w of [390, 1440]) await e2ePonding(p, w);
await e2ePonding('/mapa/', 390, 'dark');
await e2ePonding('/escenarios/', 1440, 'dark');

// /escenarios con la perspectiva como fuente (fecha > 14 días) y /pronostico con la sección de perspectiva
async function e2ePerspectiva(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const fail = (m) => failures.push(`E2E perspectiva @${width}: ${m}`);
  const d60 = new Date(Date.now() + 45 * 86400000).toISOString().slice(0, 10);
  await page.goto(`${origin}${BASE}/escenarios/?fuente=perspectiva&fecha=${d60}&caso=pesimista`, { waitUntil: 'networkidle' });
  try { await page.waitForSelector('.est-ok', { timeout: 20000 }); } catch { fail('/escenarios no calculó el nivel con la perspectiva'); }
  const est = (await page.locator('.est').first().textContent()) ?? '';
  if (!/Perspectiva experimental/.test(est) || !/pesimista/.test(est)) fail('/escenarios no rotula la perspectiva / caso pesimista');
  if (!/no oficial/i.test((await page.locator('fieldset.proj').first().textContent()) ?? '')) fail('/escenarios sin aviso no oficial');
  await page.screenshot({ path: join(shots, `escenarios-perspectiva-${width}.png`) });
  await page.goto(`${origin}${BASE}/pronostico/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#perspectiva', { timeout: 20000 }).catch(() => fail('/pronostico sin sección de perspectiva'));
  try { await page.waitForSelector('#perspectiva ~ .chart canvas, .chart canvas', { timeout: 20000 }); } catch { fail('/pronostico sin gráfico de perspectiva'); }
  if (!/puede fallar/i.test((await page.locator('main').textContent()) ?? '')) fail('/pronostico sin el aviso «puede fallar»');
  await page.screenshot({ path: join(shots, `pronostico-perspectiva-${width}.png`) });
  await ctx.close();
}
await e2ePerspectiva(390);
// S29: una fecha de Asunción dentro de un tramo «menos confiable» (según el artefacto publicado, ~75 días) muestra el aviso
// en la respuesta, el mapa (cabecera, la misma que va en la exportación), /escenarios, /pronostico y la ficha.
// La tira de días llega a 14 días y la perspectiva empieza después: ahí no hay tramos que marcar.
async function e2eMenosConfiable(width) {
  const o = JSON.parse(readFileSync(join(here, '..', '..', '..', 'data', 'published', 'v1', 'outlook', 'dmh-2000086218.json'), 'utf8'));
  const r = o.low_confidence_ranges?.[0];
  if (!r) {
    console.log('  (aviso «menos confiable»: la perspectiva publicada de Asunción no tiene tramos marcados hoy; se omite)');
    return;
  }
  const mid = new Date((Date.parse(`${r.from}T12:00:00Z`) + Date.parse(`${r.to}T12:00:00Z`)) / 2).toISOString().slice(0, 10);
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const fail = (m) => failures.push(`E2E menos confiable @${width}: ${m}`);
  const AVISO = /Menos confiable: en las pruebas con años pasados, el rango acertó \d de cada 10 veces \(debería ser 8\)/;
  const check = async (testid, donde) => {
    const el = page.getByTestId(testid).first();
    await el.waitFor({ timeout: 25000 }).catch(() => fail(`${donde}: no aparece el aviso`));
    if (!AVISO.test((await el.textContent().catch(() => '')) ?? '')) fail(`${donde}: el aviso no dice cuántas veces acertó`);
  };
  await page.goto(`${origin}${BASE}/me-llega-el-agua/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}&fecha=${mid}&guia=0`, { waitUntil: 'networkidle' });
  await waitCitizenReady(page, fail);
  await page.locator('#rango-hasta').fill(mid);
  await check('menos-confiable', `respuesta (${mid})`);
  await check('cabecera-menos-confiable', 'cabecera del mapa');
  await page.screenshot({ path: join(shots, `s29-menos-confiable-${width}.png`), fullPage: true });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  if (sw > width) fail(`desborde horizontal: ${sw} > ${width}`);
  await page.goto(`${origin}${BASE}/escenarios/?fuente=combinada&fecha=${mid}&guia=0`, { waitUntil: 'networkidle' });
  await check('cabecera-menos-confiable', '/escenarios');
  await page.goto(`${origin}${BASE}/pronostico/`, { waitUntil: 'networkidle' });
  await check('tramos-menos-confiables', '/pronostico');
  await page.goto(`${origin}${BASE}/estaciones/dmh-2000086218/`, { waitUntil: 'networkidle' });
  await check('tramos-menos-confiables', 'ficha de Asunción');
  await ctx.close();
}
for (const w of [390, 1440]) await e2eMenosConfiable(w);

await e2ePerspectiva(1440);
// S23 — lluvia observada (estaciones automáticas DMH, feed SINTÉTICO): capa en /mapa, tarjeta del punto, línea ciudadana y /pronostico
async function e2eEmas(width, scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, colorScheme: scheme, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `EMAS @${width} ${scheme}`);
  const fail = (m) => failures.push(`EMAS @${width} ${scheme}: ${m}`);
  await mockRain(page);
  // Ficha del punto de /mapa: estación al día (S0001) usada; la más cercana (S0002) no transmite y se avisa
  await page.goto(`${origin}${BASE}/mapa/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`, { waitUntil: 'networkidle' });
  const res = page.getByTestId('lluvia-medida-punto-resumen');
  await res.waitFor({ timeout: 20000 }).catch(() => fail('/mapa: la ficha no muestra «Lluvia medida cerca»'));
  const card = (await page.getByTestId('lluvia-medida-punto').textContent().catch(() => '')) ?? '';
  if (!/Estaci[oó]n sint[eé]tica Centro/.test(card) || !/hoy 2,4 mm/.test(card) || !/ayer sin lluvia registrada/.test(card)) fail(`/mapa: tarjeta sin estación/hoy/ayer: ${card.slice(0, 220)}`);
  if (!/medido por la DMH \(estaci[oó]n autom[aá]tica\)/.test(card) || !/25 km/.test(card) || !/sin control de calidad/.test(card)) fail('/mapa: tarjeta sin rótulo «medido por la DMH», regla de 25 km o «sin control de calidad»');
  if (!/Cercana sin transmitir.*no transmite al día.*No se usa/s.test((await page.getByTestId('lluvia-medida-punto-lejana').textContent().catch(() => '')) ?? '')) fail('/mapa: no avisa que la estación más cercana no transmite');
  if (/Lejana/.test(card)) fail('/mapa: usó una estación fuera de 25 km');
  if (!/Datos de las estaciones actualizados el \d\d\/\d\d \d\d:\d\d \(hora de Paraguay\)/.test(card)) fail('/mapa: sin hora local de actualización');
  if ((await page.getByTestId('emas-viejo').count()) !== 0) fail('/mapa: avisa datos viejos con datos recientes');
  await page.screenshot({ path: join(shots, `emas-ficha-${width}-${scheme}.png`), fullPage: true });
  // Capa del mapa
  await page.goto(`${origin}${BASE}/mapa/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }).catch(() => fail('/mapa sin canvas'));
  const box = page.locator('#mapa-emas');
  await box.waitFor({ timeout: 20000 }).catch(() => fail('/mapa: falta la casilla «Lluvia observada (estaciones DMH)»'));
  if (!/Lluvia observada \(estaciones DMH\)/.test((await page.getByTestId('emas-panel').textContent().catch(() => '')) ?? '')) fail('/mapa: rótulo de la capa incorrecto');
  if ((await page.locator('.emas-marker').count()) !== 0) fail('/mapa: la capa debería estar apagada por defecto');
  await page.waitForFunction(() => { const c = document.querySelector('#mapa-emas'); return c && !c.disabled; }, null, { timeout: 20000 }).catch(() => fail('/mapa: la casilla de EMAS no se habilitó'));
  await box.check();
  await page.waitForSelector('.emas-marker', { timeout: 20000 }).catch(() => fail('/mapa: no aparecen marcadores EMAS'));
  const markers = await page.locator('.emas-marker').evaluateAll((els) => els.map((e) => ({ text: e.textContent, cls: e.className })));
  if (markers.length !== 4) fail(`/mapa: se esperaban 4 marcadores (los 4 sintéticos activos) y hay ${markers.length}`);
  if (markers.filter((m) => m.cls.includes('emas-tone-stale') && m.text === '—').length !== 2) fail(`/mapa: las 2 estaciones sin transmitir deben ir en gris con «—»: ${JSON.stringify(markers)}`);
  if (!markers.some((m) => m.text === '2,4' && m.cls.includes('emas-tone-light'))) fail(`/mapa: falta el marcador de 2,4 mm: ${JSON.stringify(markers)}`);
  const legend = (await page.getByTestId('emas-leyenda').textContent().catch(() => '')) ?? '';
  if (!/Sin transmitir al d[ií]a/.test(legend) || !/medido por la DMH/.test(legend) || !/sin control de calidad/.test(legend) || !/de 4 estaciones transmiten al d[ií]a|\d de \d estaciones transmiten al d[ií]a/.test(legend)) fail(`/mapa: leyenda incompleta: ${legend.slice(0, 200)}`);
  // Contraste de los marcadores antes de abrir popups (el botón × de MapLibre es del componente base)
  await assertButtonContrast(page, `/mapa/ EMAS @${width} ${scheme}`);
  // A zoom 5 los marcadores cercanos se solapan: se dispara el clic sobre el elemento, no sobre unas coordenadas
  await page.locator('.emas-marker', { hasText: '2,4' }).first().dispatchEvent('click');
  const pop = (await page.locator('.maplibregl-popup', { hasText: 'Estación sintética Centro' }).first().textContent({ timeout: 5000 }).catch(() => '')) ?? '';
  if (!/hoy 2,4 mm/.test(pop) || !/hora de Paraguay/.test(pop) || !/medido por la DMH/.test(pop)) fail(`/mapa: popup incompleto: ${pop.slice(0, 200)}`);
  await page.locator('.emas-marker.emas-tone-stale').first().dispatchEvent('click');
  const pop2 = (await page.locator('.maplibregl-popup', { hasText: 'No transmite al día' }).first().textContent({ timeout: 5000 }).catch(() => '')) ?? '';
  if (!/No transmite al d[ií]a/.test(pop2) || !/No se muestra lluvia de hoy/.test(pop2)) fail(`/mapa: popup de estación sin transmitir sin aviso: ${pop2.slice(0, 200)}`);
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('/mapa: desborde horizontal con la capa EMAS');
  await page.screenshot({ path: join(shots, `emas-capa-${width}-${scheme}.png`), fullPage: true });
  await box.uncheck();
  if ((await page.locator('.emas-marker').count()) !== 0) fail('/mapa: al apagar la capa quedan marcadores');
  // Línea ciudadana en /me-llega-el-agua
  await page.goto(`${origin}${BASE}/me-llega-el-agua/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`, { waitUntil: 'networkidle' });
  const cit = page.getByTestId('lluvia-medida-lugar-resumen');
  await cit.waitFor({ timeout: 20000 }).catch(() => fail('/me-llega-el-agua: sin «Lluvia medida cerca»'));
  const ct = (await page.getByTestId('lluvia-medida-lugar').textContent().catch(() => '')) ?? '';
  if (!/Lluvia medida cerca \(estaci[oó]n Estaci[oó]n sint[eé]tica Centro, a \d+(,\d)? km\): hoy 2,4 mm/.test(ct) || !/25 km/.test(ct)) fail(`/me-llega-el-agua: línea ciudadana incompleta: ${ct.slice(0, 240)}`);
  await page.screenshot({ path: join(shots, `emas-ciudadano-${width}-${scheme}.png`), fullPage: true });
  // Sin estación al día a ≤ 25 km: lo dice y no inventa
  await page.goto(`${origin}${BASE}/me-llega-el-agua/?lat=-22.5&lon=-55.7`, { waitUntil: 'networkidle' });
  const sin = page.getByTestId('lluvia-medida-lugar-sin');
  await sin.waitFor({ timeout: 20000 }).catch(() => fail('/me-llega-el-agua lejos de toda estación: no dice que no hay estación'));
  if ((await page.getByTestId('lluvia-medida-lugar-resumen').count()) !== 0) fail('/me-llega-el-agua lejos de toda estación: muestra lluvia medida');
  // /pronostico: medido frente a pronosticado
  await page.goto(`${origin}${BASE}/pronostico/`, { waitUntil: 'networkidle' });
  const vs = page.getByTestId('lluvia-medida-vs-pronostico');
  await vs.waitFor({ timeout: 20000 }).catch(() => fail('/pronostico: sin comparación medido/pronosticado'));
  const vt = (await page.getByTestId('lluvia-medida-asuncion').textContent().catch(() => '')) ?? '';
  if (!/medido hasta ahora/.test(vt) || !/pronosticado para todo el d[ií]a/.test(vt) || !/2,4 mm/.test(vt) || !/medido por la DMH/.test(vt)) fail(`/pronostico: comparación incompleta: ${vt.slice(0, 300)}`);
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('/pronostico: desborde horizontal');
  await page.screenshot({ path: join(shots, `emas-pronostico-${width}-${scheme}.png`), fullPage: true });
  for (const e of errors) consoleNotes.push(`EMAS @${width} ${scheme}: ${e}`);
  await ctx.close();
}
// Datos de las estaciones publicados viejos (> 6 h) o última corrida fallida: se avisa y no se oculta
async function e2eEmasStale(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const fail = (m) => failures.push(`EMAS viejo @${width}: ${m}`);
  await mockRain(page);
  const e = syntheticEmas();
  e.latest.source_updated_at = new Date(Date.now() - 9 * 3600e3).toISOString().replace(/\.\d{3}Z$/, 'Z');
  await page.route('**/data/v1/emas/latest.json', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(e.latest) }));
  await page.goto(`${origin}${BASE}/me-llega-el-agua/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`, { waitUntil: 'networkidle' });
  await page.getByTestId('lluvia-medida-lugar-resumen').waitFor({ timeout: 20000 }).catch(() => fail('sin línea ciudadana'));
  if (!/m[aá]s de 6 horas/.test((await page.getByTestId('emas-viejo').first().textContent().catch(() => '')) ?? '')) fail('no avisa que los datos tienen más de 6 horas');
  await ctx.close();
}
// S24 — simulación más realista: profundidad por colores, calles anegadas en el mapa y «calles cerca con agua» en cada lugar.
// Punto genérico a ~4 km al oeste del centro de Limpio: el terreno queda sobre el peor caso, pero hay calles bajas cerca.
const S24_POINT = { lat: -25.168, lon: -57.522 };
async function redPixels(page, selector) {
  const buf = await page.locator(selector).first().screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let red = 0, light = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      if (r > 150 && g < 70 && b < 60) red++;              // #b42318 de las calles anegadas
      else if (b > 200 && r > 120 && r < 190 && g > 170 && g < 215) light++; // celeste de poca profundidad
    }
    return { red, light };
  }, buf.toString('base64'));
}
async function e2eS24(path, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `s24 ${path} @${width}`);
  const fail = (m) => failures.push(`S24 ${path} @${width}: ${m}`);
  await mockRain(page);
  const citizen = path === '/me-llega-el-agua/';
  const q = citizen ? `?lat=${S24_POINT.lat}&lon=${S24_POINT.lon}` : `?fuente=combinada&lat=${S24_POINT.lat}&lon=${S24_POINT.lon}`;
  await page.goto(`${origin}${BASE}${path}${q}`, { waitUntil: 'networkidle' });
  try { await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }); await page.waitForTimeout(3000); } catch { fail('el mapa no creó canvas'); }
  const mapSel = citizen ? '.citizen-map' : '.map';
  const depthBox = page.getByTestId('toggle-profundidad');
  const roadsBox = page.getByTestId('toggle-calles');
  if ((await depthBox.count()) !== 1 || (await roadsBox.count()) !== 1) { fail('faltan las casillas de profundidad y/o calles'); await ctx.close(); return; }
  if (await depthBox.isChecked()) fail('la profundidad debe estar apagada por defecto');
  if (!(await roadsBox.isChecked())) fail('las calles anegadas deben estar encendidas por defecto');
  if ((await page.getByTestId('leyenda-profundidad').count()) !== 0) fail('la leyenda de profundidad no debería verse con la casilla apagada');
  // Calles anegadas: línea roja sobre el mapa (se ve al encender, desaparece al apagar) y leyenda
  await page.locator(mapSel).first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  const withRoads = await redPixels(page, mapSel);
  await roadsBox.uncheck();
  await page.waitForTimeout(1200);
  const noRoads = await redPixels(page, mapSel);
  answersLog.push(`@${width} ${path} calles anegadas: ${withRoads.red} px rojos con la capa, ${noRoads.red} sin ella`);
  if (withRoads.red < 150) fail(`la capa de calles anegadas casi no se ve (${withRoads.red} px rojos)`);
  if (noRoads.red > withRoads.red * 0.2) fail(`al apagar las calles siguen ${noRoads.red} px rojos`);
  if ((await page.getByTestId('leyenda-calles').count()) !== 0) fail('la leyenda de calles sigue con la casilla apagada');
  await roadsBox.check();
  await page.waitForTimeout(1200);
  if ((await page.getByTestId('leyenda-calles').count()) !== 1) fail('falta la leyenda de calles anegadas');
  // Profundidad: aparece el celeste de poca profundidad y la leyenda con las tres clases
  const flatBlue = await waterPixels(page, mapSel);
  const before = await page.locator(mapSel).first().screenshot();
  await depthBox.check();
  await page.waitForTimeout(1500);
  const after = await page.locator(mapSel).first().screenshot();
  const deep = await waterPixels(page, mapSel);
  const lightPx = (await redPixels(page, mapSel)).light;
  const diff = await pixelDiff(page, before, after);
  answersLog.push(`@${width} ${path} profundidad: ${diff} px cambian, ${lightPx} px celeste, azul ${flatBlue.blue} → ${deep.blue}`);
  if (diff < 1500) fail(`colorear por profundidad casi no cambia el mapa (${diff} px)`);
  if (deep.blue < 300) fail('con profundidad el mapa dejó de mostrar agua');
  const lg = (await page.getByTestId('leyenda-profundidad').textContent().catch(() => '')) ?? '';
  if (!/menos de 50 cm/.test(lg) || !/50 cm a 1,5 m/.test(lg) || !/más de 1,5 m/.test(lg)) fail(`leyenda de profundidad sin las tres clases: ${lg.slice(0, 160)}`);
  await depthBox.uncheck();
  if (citizen) {
    // «Calles cerca con agua» en la respuesta del lugar
    const nb = page.getByTestId('calles-cerca').first();
    await nb.waitFor({ timeout: 20000 }).catch(() => fail('no aparece «calles cerca» en la respuesta del lugar'));
    const t = ((await nb.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
    answersLog.push(`@${width} calles cerca: ${t.slice(0, 220)}`);
    if (!/Calles cerca con agua/.test(t) || !/\(a (unos|menos de|\d)/.test(t)) fail(`la respuesta no lista calles cercanas con agua y distancia: ${t.slice(0, 160)}`);
    if (!/OpenStreetMap/.test(t)) fail('«calles cerca» no cita la fuente (OpenStreetMap)');
  } else {
    const pt = page.getByTestId('calles-cerca').first();
    await pt.waitFor({ timeout: 20000 }).catch(() => fail('no aparece «calles cerca» en la ficha del punto'));
  }
  await page.screenshot({ path: join(shots, `s24-${citizen ? 'ciudadano' : 'escenarios'}-${width}.png`), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  await assertButtonContrast(page, `${path} S24 @${width}`, { hover: width >= 1024 });
  for (const e of errors) consoleNotes.push(`${path} S24 @${width}: ${e}`);
  await ctx.close();
}
for (const p of ['/me-llega-el-agua/', '/escenarios/']) for (const w of [390, 1440]) await e2eS24(p, w);
// S24 — calles con posible anegamiento por LLUVIA (hondonada del relieve + lluvia fuerte): violeta, aparte del río.
async function violetPixels(page, selector) {
  const buf = await page.locator(selector).first().screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 80 && d[i] < 150 && d[i + 1] < 70 && d[i + 2] > 150) n++; // #6d28d9
    return n;
  }, buf.toString('base64'));
}
async function e2eS24Rain(path, width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `s24-lluvia ${path} @${width}`);
  const fail = (m) => failures.push(`S24 lluvia ${path} @${width}: ${m}`);
  await mockRain(page); // pronóstico sintético: lluvia muy fuerte (62 mm, 85 %) en hoy + 2
  const citizen = path === '/me-llega-el-agua/';
  const iso = (n) => page.evaluate((k) => new Date(Date.now() + k * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' }), n);
  const heavy = await iso(2); const dry = await iso(3);
  const base = citizen ? `?lat=${S24_POINT.lat}&lon=${S24_POINT.lon}&fecha=` : `?fuente=combinada&lat=${S24_POINT.lat}&lon=${S24_POINT.lon}&fecha=`;
  await page.goto(`${origin}${BASE}${path}${base}${heavy}`, { waitUntil: 'networkidle' });
  try { await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }); await page.waitForTimeout(3500); } catch { fail('el mapa no creó canvas'); }
  const mapSel = citizen ? '.citizen-map' : '.map';
  await page.locator(mapSel).first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  const withRain = await violetPixels(page, mapSel);
  answersLog.push(`@${width} ${path} lluvia fuerte ${heavy}: ${withRain} px violeta`);
  if (withRain < 40) fail(`con lluvia fuerte pronosticada casi no se ven calles violeta (${withRain} px)`);
  if ((await page.getByTestId('leyenda-lluvia').count()) !== 1) fail('falta la leyenda «posible anegamiento por lluvia»');
  const lg = (await page.getByTestId('leyenda-lluvia').textContent().catch(() => '')) ?? '';
  if (!/LLUVIA/.test(lg) || !/no es el r[ií]o/.test(lg)) fail(`leyenda sin aclarar que no es el río: ${lg}`);
  const nb = page.getByTestId(citizen ? 'calles-lluvia' : 'calles-cerca').first();
  await nb.waitFor({ timeout: 20000 }).catch(() => fail('no aparece el texto de calles en la respuesta'));
  if (citizen) {
    const t = ((await nb.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
    answersLog.push(`@${width} calles lluvia: ${t.slice(0, 200)}`);
    if (!/posible anegamiento por lluvia \(no es el r[ií]o\)/.test(t) || !/\(a (unos|menos de|\d)/.test(t)) fail(`la respuesta no lista calles con posible anegamiento por lluvia: ${t.slice(0, 160)}`);
    if (!/Open-Meteo/.test(t)) fail('no dice de dónde sale la lluvia fuerte');
  } else if (!/posible anegamiento por lluvia/.test((await page.getByTestId('calles-cerca').first().textContent().catch(() => '')) ?? '')) fail('la ficha del punto no habla del anegamiento por lluvia');
  // Un día sin lluvia fuerte: ni capa violeta ni texto de lluvia
  await page.goto(`${origin}${BASE}${path}${base}${dry}`, { waitUntil: 'networkidle' });
  try { await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }); await page.waitForTimeout(3500); } catch { fail('el mapa no creó canvas (día seco)'); }
  await page.locator(mapSel).first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  const dryPx = await violetPixels(page, mapSel);
  if (dryPx > withRain * 0.2) fail(`un día sin lluvia fuerte igual muestra ${dryPx} px violeta`);
  if ((await page.getByTestId('calles-lluvia').count()) !== 0) fail('un día sin lluvia fuerte muestra «posible anegamiento por lluvia»');
  if ((await page.getByTestId('leyenda-lluvia').count()) !== 0) fail('un día sin lluvia fuerte muestra la leyenda de lluvia');
  await page.screenshot({ path: join(shots, `s24-lluvia-${citizen ? 'ciudadano' : 'escenarios'}-${width}.png`), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  await assertButtonContrast(page, `${path} S24 lluvia @${width}`, { hover: width >= 1024 });
  for (const e of errors) consoleNotes.push(`${path} S24 lluvia @${width}: ${e}`);
  await ctx.close();
}
for (const p of ['/me-llega-el-agua/', '/escenarios/']) for (const w of [390, 1440]) await e2eS24Rain(p, w);
for (const w of [390, 1440]) await e2eEmas(w);
await e2eEmas(390, 'dark');
await e2eEmasStale(390);

// ---------------------------------------------------------------------------------------------------------------------------
// S26 — experiencia de usuario: bloques plegados por defecto, guía de una sola vez, compartir y descargar la simulación
const UX_URL = `/me-llega-el-agua/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`;
const isoOffset = (page, n) => page.evaluate((k) => new Date(Date.now() + k * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' }), n);
async function waitCitizenReady(page, fail) {
  await page.getByTestId('respuesta').waitFor({ timeout: 20000 });
  await page.waitForFunction(() => { const t = document.querySelector('.answer .answer-title'); return t && !/Calculando/.test(t.textContent ?? ''); }, null, { timeout: 20000 }).catch(() => fail('la tarjeta nunca salió de «Calculando…»'));
  try { await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }); await page.waitForTimeout(2500); } catch { fail('el mapa no creó canvas'); }
}

async function e2eUxCollapsed(width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1, collapsed: true });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `ux colapsado @${width}`);
  const fail = (m) => failures.push(`UX colapsado @${width}: ${m}`);
  await mockRain(page);
  await page.goto(`${origin}${BASE}${UX_URL}`, { waitUntil: 'networkidle' });
  await waitCitizenReady(page, fail);
  const closed = await page.evaluate(() => { const d = [...document.querySelectorAll('details.disclosure')]; return { n: d.length, open: d.filter((x) => x.open).length }; });
  if (closed.n < 6) fail(`pocos bloques «Ver más» (${closed.n})`);
  if (closed.open !== 0) fail(`${closed.open} bloques arrancan abiertos`);
  // Lo importante se ve sin abrir nada
  for (const [sel, what] of [['.big-disclaimer', 'aviso corto'], ['.river-main', 'frase del río'], ['.answer .answer-title', 'respuesta del lugar'], ['[data-testid=cabecera-fecha]', 'fecha mostrada'], ['[data-testid=fecha-mostrada]', 'fecha del selector']]) {
    if (!(await page.locator(sel).first().isVisible())) fail(`no se ve ${what} (${sel})`);
  }
  if (!/NO OFICIAL/.test((await page.locator('.big-disclaimer').first().textContent()) ?? '')) fail('el aviso corto perdió «NO OFICIAL»');
  // Atribuciones obligatorias visibles en una línea
  const credits = (await page.locator('.credits-line:visible').allTextContents()).join(' | ');
  if (!/Open-Meteo \(CC BY 4\.0\)/.test(credits)) fail(`la atribución de Open-Meteo (CC BY) no está visible: ${credits.slice(0, 200)}`);
  if (!/OpenStreetMap contributors/.test(credits) || !/Copernicus/.test(credits)) fail(`falta OSM/Copernicus visible: ${credits.slice(0, 200)}`);
  // El texto largo existe pero está plegado
  if (await page.getByText(/Umbrales generales, no oficiales/).first().isVisible()) fail('los umbrales de lluvia se ven sin abrir «Fuentes y límites»');
  if (await page.getByText(/Cuanto más lejos|Cero de la escala/).first().isVisible().catch(() => false)) fail('texto de metodología visible sin abrir');
  // Abrir con el teclado (Enter sobre el resumen) y recordar durante la sesión
  const sum = page.locator('details.disclosure > summary', { hasText: 'Fuentes y límites de la lluvia' }).first();
  await sum.focus();
  await page.keyboard.press('Enter');
  if (!(await page.getByText(/Umbrales generales, no oficiales/).first().isVisible())) fail('Enter sobre «Fuentes y límites» no abrió el bloque');
  await page.keyboard.press('Enter');
  if (await page.getByText(/Umbrales generales, no oficiales/).first().isVisible()) fail('Enter de nuevo no lo cerró');
  await assertButtonContrast(page, `/me-llega-el-agua/ colapsado @${width}`, { hover: false });
  await page.screenshot({ path: join(shots, `ux-colapsado-ciudadano-${width}.png`), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  // /escenarios
  await page.goto(`${origin}${BASE}/escenarios/?fuente=historico&fecha=2026-12-19&desde=2026-12-15&hasta=2026-12-19`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.est-ok', { timeout: 20000 }).catch(() => fail('/escenarios no calculó'));
  const esc = await page.evaluate(() => { const d = [...document.querySelectorAll('details.disclosure')]; return { n: d.length, open: d.filter((x) => x.open).length }; });
  if (esc.n < 5 || esc.open !== 0) fail(`/escenarios: bloques ${esc.n}, abiertos ${esc.open}`);
  const escCredits = (await page.locator('.credits-line:visible').allTextContents()).join(' | ');
  if (!/OpenStreetMap contributors/.test(escCredits) || !/Copernicus/.test(escCredits)) fail(`/escenarios: atribución del mapa no visible: ${escCredits.slice(0, 160)}`);
  if (!(await page.locator('.notice-strong').first().isVisible())) fail('/escenarios: falta el aviso corto');
  await assertButtonContrast(page, `/escenarios/ colapsado @${width}`, { hover: false });
  await page.screenshot({ path: join(shots, `ux-colapsado-escenarios-${width}.png`), fullPage: true });
  // /mapa ficha del punto
  await page.goto(`${origin}${BASE}/mapa/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`, { waitUntil: 'networkidle' });
  await page.getByTestId('fuentes-ficha').waitFor({ timeout: 20000 }).catch(() => fail('/mapa: sin bloque «Más datos, fuentes y límites»'));
  if ((await page.getByTestId('fuentes-ficha').getAttribute('open')) !== null) fail('/mapa: la ficha arranca con las fuentes abiertas');
  if (!/ODbL/.test((await page.locator('.credits-line:visible').allTextContents()).join(' '))) fail('/mapa: la atribución ODbL de OSM no está visible');
  if (!(await page.getByText(/No es la altura de la vivienda/).first().isVisible())) fail('/mapa: no se ve que la elevación no es la de la vivienda');
  await page.screenshot({ path: join(shots, `ux-colapsado-mapa-${width}.png`), fullPage: true });
  for (const e of errors) consoleNotes.push(`ux colapsado @${width}: ${e}`);
  await ctx.close();
}

async function e2eUxTour(width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1, fresh: true });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `ux guía @${width}`);
  const fail = (m) => failures.push(`UX guía @${width}: ${m}`);
  await mockRain(page);
  await page.goto(`${origin}${BASE}${UX_URL}`, { waitUntil: 'networkidle' });
  const guia = page.getByTestId('guia');
  await guia.waitFor({ timeout: 15000 }).catch(() => fail('la guía no apareció la primera vez'));
  if (!/1\. Elegí tu lugar/.test((await guia.textContent().catch(() => '')) ?? '')) fail('el primer paso no es «Elegí tu lugar»');
  if (!(await page.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'guia'))) fail('el foco no pasó a la tarjeta de la guía');
  await assertButtonContrast(page, `guía abierta @${width}`, { hover: false });
  // Recorre los pasos: la tarjeta queda dentro de la pantalla y el resalte sobre el elemento
  const titles = [];
  for (let i = 0; i < 8; i++) {
    const g = page.getByTestId('guia');
    if (!(await g.count())) break;
    titles.push((await g.locator('.tour-title').textContent()) ?? '');
    const b = await g.boundingBox();
    if (!b || b.x < -1 || b.y < -1 || b.x + b.width > width + 1 || b.y + b.height > (width < 700 ? 800 : 900) + 1) fail(`la tarjeta se sale de la pantalla en «${titles.at(-1)}»: ${JSON.stringify(b)}`);
    if (i === 0) await page.screenshot({ path: join(shots, `ux-guia-paso1-${width}.png`) });
    if (i === 3) await page.screenshot({ path: join(shots, `ux-guia-paso4-${width}.png`) });
    const next = g.getByRole('button', { name: /^(Siguiente|Listo)$/ });
    await next.click();
    await page.waitForTimeout(500);
  }
  if (titles.length < 5 || titles.length > 6) fail(`pasos de la guía: ${titles.length} (${titles.join(' / ')})`);
  if (!titles.some((t) => /Ver día por día/.test(t)) || !titles.some((t) => /Compartí/.test(t))) fail(`faltan pasos de ▶ o de compartir: ${titles.join(' / ')}`);
  if (await page.getByTestId('guia').count()) fail('la guía no se cerró al terminar');
  // No vuelve a aparecer después de recargar
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(2500);
  if (await page.getByTestId('guia').count()) fail('la guía volvió a aparecer tras recargar');
  const stored = await page.evaluate(() => localStorage.getItem('pronostica:tour'));
  if (!/"ciudadano":true/.test(stored ?? '')) fail(`localStorage sin la marca: ${stored}`);
  // «Ver de nuevo»; Esc la cierra
  await page.getByTestId('ver-guia').click();
  await page.getByTestId('guia').waitFor({ timeout: 5000 }).catch(() => fail('«Ver la guía» no la abrió'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  if (await page.getByTestId('guia').count()) fail('Esc no cerró la guía');
  // ?guia=1 la fuerza aunque ya se haya visto; Saltar la cierra
  await page.goto(`${origin}${BASE}${UX_URL}&guia=1`, { waitUntil: 'networkidle' });
  await page.getByTestId('guia').waitFor({ timeout: 15000 }).catch(() => fail('?guia=1 no la abrió'));
  await page.getByRole('button', { name: 'Saltar', exact: true }).click();
  if (await page.getByTestId('guia').count()) fail('«Saltar» no cerró la guía');
  // Con movimiento reducido también funciona
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByTestId('ver-guia').click();
  await page.getByTestId('guia').waitFor({ timeout: 5000 }).catch(() => fail('con movimiento reducido no abrió'));
  await page.keyboard.press('Escape');
  // /escenarios: guía corta, una sola vez
  await page.goto(`${origin}${BASE}/escenarios/?fuente=historico&fecha=2026-12-19&desde=2026-12-15&hasta=2026-12-19`, { waitUntil: 'networkidle' });
  const g2 = page.getByTestId('guia');
  await g2.waitFor({ timeout: 15000 }).catch(() => fail('/escenarios: la guía no apareció'));
  let n2 = 0;
  for (let i = 0; i < 6 && (await page.getByTestId('guia').count()); i++) {
    n2++;
    await page.getByTestId('guia').getByRole('button', { name: /^(Siguiente|Listo)$/ }).click();
    await page.waitForTimeout(400);
  }
  if (n2 !== 4) fail(`/escenarios: pasos de la guía ${n2} (esperaba 4)`);
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  if (await page.getByTestId('guia').count()) fail('/escenarios: la guía volvió tras recargar');
  for (const e of errors) consoleNotes.push(`ux guía @${width}: ${e}`);
  await ctx.close();
}

async function readDownload(dl) {
  const path = await dl.path();
  return readFileSync(path);
}
async function e2eUxShare(width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  await ctx.addInitScript(() => { navigator.share = async (d) => { window.__shared = d; }; });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `ux compartir @${width}`);
  const fail = (m) => failures.push(`UX compartir @${width}: ${m}`);
  await mockRain(page);
  await page.goto(`${origin}${BASE}${UX_URL}`, { waitUntil: 'networkidle' });
  await waitCitizenReady(page, fail);
  const d1 = await isoOffset(page, 1);
  const d5 = await isoOffset(page, 5);
  await page.locator('#rango-desde').fill(d1);
  await page.locator('#rango-hasta').fill(d5);
  await page.waitForTimeout(1200);
  const before = { url: await page.evaluate(() => window.location.search), shown: (await page.getByTestId('fecha-mostrada').textContent()) ?? '' };
  // Compartir (Web Share): el enlace del mensaje reproduce lugar + rango + fecha
  await page.getByTestId('compartir-nativo').click();
  const shared = await page.evaluate(() => window.__shared);
  if (!shared?.text) fail('«Compartir» no llamó a navigator.share con texto');
  else {
    const link = /https?:\/\/\S+/.exec(shared.text)?.[0] ?? '';
    const q = new URL(link).search;
    if (q !== before.url) fail(`el enlace compartido no coincide con el estado: ${q} vs ${before.url}`);
    if (!/EXPERIMENTAL, no oficial/.test(shared.text) || !/DMH/.test(shared.text)) fail('el mensaje compartido no lleva el aviso');
    const p2 = await ctx.newPage();
    await mockRain(p2);
    await p2.goto(link, { waitUntil: 'networkidle' });
    await p2.getByTestId('respuesta').waitFor({ timeout: 20000 });
    if ((await p2.locator('#rango-desde').inputValue()) !== d1 || (await p2.locator('#rango-hasta').inputValue()) !== d5) fail('abrir el enlace compartido no reproduce el rango');
    if (!/lat=-25\.28/.test(link)) fail('el enlace compartido no lleva el lugar');
    await p2.close();
  }
  const wa = await page.getByTestId('compartir-wa').getAttribute('href');
  if (!wa?.startsWith('https://wa.me/?text=') || !decodeURIComponent(wa).includes(`desde=${d1}`)) fail('el enlace de WhatsApp no lleva el rango');
  // Imagen PNG
  const [dlPng] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByTestId('descargar-imagen').click()]);
  const png = await readDownload(dlPng);
  const sig = png.subarray(0, 8).toString('hex');
  const pw = png.readUInt32BE(16), ph = png.readUInt32BE(20);
  writeFileSync(join(shots, `ux-exportada-${width}.png`), png);
  if (sig !== '89504e470d0a1a0a' || png.length < 10000) fail(`PNG inválido o vacío (${png.length} B, ${sig})`);
  if (!/^simulacion-.*\.png$/.test(dlPng.suggestedFilename())) fail(`nombre de la imagen: ${dlPng.suggestedFilename()}`);
  const stats = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = 60; c.height = Math.round(60 * img.height / img.width);
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height);
    const d = x.getImageData(0, 0, c.width, c.height).data; const set = new Set();
    for (let i = 0; i < d.length; i += 4) set.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
    return { colors: set.size };
  }, png.toString('base64'));
  if (stats.colors < 12) fail(`la imagen parece en blanco (${stats.colors} colores)`);
  answersLog.push(`@${width} PNG: ${pw}×${ph}, ${(png.length / 1024).toFixed(0)} KB, ${stats.colors} colores`);
  await page.screenshot({ path: join(shots, `ux-compartir-${width}.png`), fullPage: true });
  // Video corto
  const hasVideo = (await page.getByTestId('descargar-video').count()) > 0;
  if (!hasVideo) fail('Chromium no ofrece «Descargar video» (MediaRecorder)');
  else {
    const t0 = Date.now();
    await page.getByTestId('descargar-video').click();
    if (!(await page.getByTestId('exportando').isVisible())) fail('no muestra el progreso del video');
    await page.getByTestId('exportacion-lista').waitFor({ timeout: 120000 }).catch(() => fail('el video nunca terminó'));
    const r = page.getByTestId('exportacion-lista');
    const bytes = Number(await r.getAttribute('data-bytes').catch(() => '0'));
    const mime = (await r.getAttribute('data-mime').catch(() => '')) ?? '';
    const frames = await r.getAttribute('data-frames').catch(() => '');
    const size = await r.getAttribute('data-size').catch(() => '');
    if (!(bytes > 3000) || !/^video\//.test(mime)) fail(`video vacío o de tipo raro (${bytes} B, ${mime})`);
    if (Number(frames) !== 5) fail(`el video no tiene un cuadro por día del rango (${frames} cuadros, esperaba 5)`);
    const vw = await page.evaluate(async () => { const v = document.querySelector('[data-testid=exportacion-lista] video'); if (!v) return -1; await new Promise((res) => { if (v.readyState >= 1) res(); else { v.onloadedmetadata = () => res(); v.onerror = () => res(); setTimeout(res, 8000); } }); return v.videoWidth; });
    if (!(vw > 0)) fail(`el navegador no pudo leer el video generado (videoWidth=${vw})`);
    const href = await r.locator('a[download]').getAttribute('href');
    if (!(await r.locator('a[download]').getAttribute('download'))?.match(/^simulacion-.*\.(webm|mp4)$/)) fail('nombre del video');
    answersLog.push(`@${width} video: ${mime}, ${size}, ${frames} cuadros, ${(bytes / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(1)} s en generarse (${href ? 'enlace ok' : 'sin enlace'})`);
    const after = { url: await page.evaluate(() => window.location.search), shown: (await page.getByTestId('fecha-mostrada').textContent()) ?? '' };
    if (after.url !== before.url || after.shown !== before.shown) fail(`la exportación no restauró la fecha mostrada: ${before.shown} → ${after.shown}`);
    await page.screenshot({ path: join(shots, `ux-video-listo-${width}.png`), fullPage: true });
  }
  // GIF
  await page.getByTestId('descargar-gif').click();
  await page.waitForFunction(() => document.querySelector('[data-testid=exportacion-lista]')?.getAttribute('data-kind') === 'gif', null, { timeout: 120000 }).catch(() => fail('el GIF nunca terminó'));
  const g = page.getByTestId('exportacion-lista');
  const gb = Number(await g.getAttribute('data-bytes').catch(() => '0'));
  if (!(gb > 3000) || (await g.getAttribute('data-mime').catch(() => '')) !== 'image/gif') fail(`GIF vacío o inválido (${gb} B)`);
  answersLog.push(`@${width} GIF: ${await g.getAttribute('data-size')}, ${await g.getAttribute('data-frames')} cuadros, ${(gb / 1024).toFixed(0)} KB`);
  // Cancelar
  await page.getByTestId('descargar-gif').click();
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click({ timeout: 8000 }).catch(() => fail('no hay botón «Cancelar» durante la exportación'));
  await page.waitForFunction(() => !document.querySelector('[data-testid=exportando]'), null, { timeout: 20000 }).catch(() => fail('tras cancelar sigue «exportando»'));
  if (!/Cancelado/.test((await page.getByTestId('compartir-aviso').textContent().catch(() => '')) ?? '')) fail('no avisa que se canceló');
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  await assertButtonContrast(page, `compartir/descargar @${width}`, { hover: false });
  for (const e of errors) consoleNotes.push(`ux compartir @${width}: ${e}`);
  await ctx.close();
}

async function e2eUxShareEscenarios(width) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  await ctx.addInitScript(() => { navigator.share = async (d) => { window.__shared = d; }; });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `ux escenarios @${width}`);
  const fail = (m) => failures.push(`UX /escenarios compartir @${width}: ${m}`);
  await page.goto(`${origin}${BASE}/escenarios/?fuente=historico&fecha=2026-12-19&desde=2026-12-15&hasta=2026-12-19`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.est-ok', { timeout: 20000 }).catch(() => fail('no calculó'));
  try { await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 }); await page.waitForTimeout(2500); } catch { fail('sin mapa'); }
  await page.getByTestId('compartir-nativo').click();
  const shared = await page.evaluate(() => window.__shared);
  if (!shared?.text || !/desde=2026-12-15/.test(shared.text) || !/hasta=2026-12-19/.test(shared.text)) fail(`el enlace compartido no lleva el rango: ${shared?.text?.slice(0, 200)}`);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByTestId('descargar-imagen').click()]);
  const png = await readDownload(dl);
  if (png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || png.length < 10000) fail(`PNG inválido (${png.length} B)`);
  answersLog.push(`/escenarios @${width} PNG: ${png.readUInt32BE(16)}×${png.readUInt32BE(20)}, ${(png.length / 1024).toFixed(0)} KB`);
  await page.getByTestId('descargar-gif').click();
  await page.waitForFunction(() => document.querySelector('[data-testid=exportacion-lista]')?.getAttribute('data-kind') === 'gif', null, { timeout: 120000 }).catch(() => fail('el GIF nunca terminó'));
  const g = page.getByTestId('exportacion-lista');
  const gb = Number(await g.getAttribute('data-bytes').catch(() => '0'));
  if (!(gb > 3000)) fail(`GIF vacío (${gb} B)`);
  answersLog.push(`/escenarios @${width} GIF: ${await g.getAttribute('data-size')}, ${await g.getAttribute('data-frames')} cuadros, ${(gb / 1024).toFixed(0)} KB`);
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  for (const e of errors) consoleNotes.push(`ux /escenarios @${width}: ${e}`);
  await ctx.close();
}
for (const w of [390, 1440]) await e2eUxCollapsed(w);
for (const w of [390, 1440]) await e2eUxTour(w);
await e2eUxShare(390);
await e2eUxShare(1440);
await e2eUxShareEscenarios(390);
// S25 — contexto ciudadano: estado del río en la portada, barra de períodos de retorno, familias, ciudades, emergencia y comparar años.
async function e2eContexto(width, scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, colorScheme: scheme, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `contexto @${width}${scheme === 'dark' ? ' dark' : ''}`);
  const fail = (m) => failures.push(`CONTEXTO @${width}${scheme === 'dark' ? ' dark' : ''}: ${m}`);
  await mockRain(page);
  await page.goto(`${origin}${BASE}/`, { waitUntil: 'networkidle' });
  const tag = `${scheme === 'dark' ? 'dark-' : ''}${width}`;
  // Hero: nivel grande con fecha, estado del río y atajos
  const hero = ((await page.locator('.hero').first().textContent()) ?? '').replace(/\s+/g, ' ');
  if (!/Río Paraguay · Asunción/.test(hero) || !/Lectura del \d{2}-\d{2}-\d{4}/.test(hero)) fail('el hero no muestra el nivel de Asunción con su fecha');
  const estado = (await page.getByTestId('estado-rio').first().textContent().catch(() => '')) ?? '';
  if (!/(Nivel habitual|Crecida)/.test(estado) || !/BID/.test(estado)) fail(`estado del río ausente o sin fuente: «${estado}»`);
  if (!/máximo histórico/.test((await page.getByTestId('vs-maximo').textContent().catch(() => '')) ?? '')) fail('el hero no compara con el máximo histórico');
  if ((await page.locator('.hero a.btn', { hasText: '¿Me llega el agua?' }).count()) < 1 || (await page.locator('.hero a.btn', { hasText: 'ubicación' }).count()) < 1) fail('faltan los atajos a «¿Me llega el agua?» y al mapa en el hero');
  // Barra de períodos de retorno
  const gauge = page.getByTestId('barra-periodos');
  if (!(await gauge.isVisible())) fail('no se ve la barra de períodos de retorno');
  const label = (await gauge.getAttribute('aria-label')) ?? '';
  if (!/1 en 100 años a 8,70 m/.test(label) || !/Nivel de hoy/.test(label)) fail(`aria-label de la barra incompleto: ${label.slice(0, 120)}`);
  const box = await page.evaluate(() => {
    const g = document.querySelector('[data-testid=barra-periodos]').getBoundingClientRect();
    const l = document.querySelector('.rp-today-label').getBoundingClientRect();
    return { gl: g.left, gr: g.right, ll: l.left, lr: l.right, iw: window.innerWidth };
  });
  if (box.ll < 0 || box.lr > box.iw) fail(`la etiqueta «Hoy» se sale de la pantalla (${Math.round(box.ll)}–${Math.round(box.lr)} de ${box.iw})`);
  const tickBoxes = await page.evaluate(() => [...document.querySelectorAll('.rp-ticks-bid .rp-tick-t, .rp-ticks-own .rp-tick-t')].map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: r.left, r: r.right, row: e.closest('.rp-ticks').className }; }));
  for (const row of ['rp-ticks-bid', 'rp-ticks-own']) {
    const xs = tickBoxes.filter((b) => b.row.includes(row)).sort((a, b) => a.l - b.l);
    for (let i = 1; i < xs.length; i++) if (xs[i].l < xs[i - 1].r - 1) fail(`etiquetas de la barra superpuestas (${row}): ${xs[i - 1].t} y ${xs[i].t}`);
  }
  await page.locator('#periodos-de-retorno details summary').click();
  const trs = await page.locator('#periodos-de-retorno details table').first().locator('tbody tr').count();
  if (trs !== 7) fail(`la tabla BID vs. propio tiene ${trs} filas (esperaba 7)`);
  const rpText = ((await page.locator('#periodos-de-retorno').textContent()) ?? '').replace(/\s+/g, ' ');
  if (!/IDB-TN-02494/.test(rpText) || !/página 74/.test(rpText) || !/Tabla 4/.test(rpText)) fail('falta la cita del BID (código, tabla y página)');
  if (!/1 % de probabilidad cada año/.test(rpText)) fail('falta la explicación «1 % de probabilidad cada año»');
  // Familias
  for (const id of ['familias-asuncion', 'familias-pais']) {
    const t = ((await page.getByTestId(id).textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
    if (!/\d\.\d{3}/.test(t) || !/Fuente:/.test(t) || !/\d{2}-12-2026/.test(t)) fail(`tarjeta ${id} sin cifra, fecha o fuente: «${t.slice(0, 100)}»`);
  }
  if ((await page.locator('#familias-afectadas a[href^="https://"]').count()) < 2) fail('las cifras de familias no enlazan a su fuente');
  // Otras ciudades
  const cities = await page.locator('[data-testid=ciudades] li.city').count();
  if (cities < 10) fail(`el panel de ciudades tiene ${cities} filas`);
  const cText = ((await page.getByTestId('ciudades').textContent()) ?? '').replace(/\s+/g, ' ');
  if (!/No compares los números entre ciudades/.test(cText) || !/cm en 7 días|sin lectura de hace 7 días/.test(cText)) fail('el panel de ciudades no avisa que las escalas no son comparables o no muestra el cambio a 7 días');
  if ((await page.locator('[data-testid=ciudades] .city-highlight').count()) !== 1) fail('Asunción no está resaltada en el panel de ciudades');
  // Emergencia
  const em = ((await page.getByTestId('emergencia').textContent()) ?? '').replace(/\s+/g, ' ');
  if (!/911/.test(em) || !/no es una alerta oficial/i.test(em) || (await page.locator('[data-testid=emergencia] a[href^="https://"]').count()) < 2) fail('el bloque de emergencia no cita sus fuentes oficiales ni el aviso de no oficialidad');
  await page.screenshot({ path: join(shots, `contexto-inicio-${tag}.png`), fullPage: true });
  await assertButtonContrast(page, `contexto / @${width}${scheme === 'dark' ? ' dark' : ''}`, { hover: width === 1440 });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  if (sw > width) fail(`desborde horizontal en la portada: ${sw} > ${width}`);
  // Ficha de Asunción: períodos de retorno y comparar años
  await page.goto(`${origin}${BASE}/estaciones/dmh-2000086218/`, { waitUntil: 'networkidle' });
  if (!(await page.getByTestId('barra-periodos').isVisible())) fail('la ficha de Asunción no muestra la barra de períodos de retorno');
  await page.getByRole('button', { name: /Cargar comparador/ }).click();
  await page.getByTestId('grafico-comparar').waitFor({ timeout: 20000 }).catch(() => fail('el comparador no mostró el gráfico'));
  await page.waitForTimeout(800);
  if ((await page.locator('[data-testid=grafico-comparar] canvas').count()) < 1) fail('el gráfico del comparador no dibujó el canvas');
  const rowsBefore = await page.locator('[data-testid=comparar-anios] tbody tr').count();
  if (rowsBefore < 2) fail(`la tabla de picos tiene ${rowsBefore} filas (esperaba al menos 2 años por defecto)`);
  await page.locator('#comparar-anio').selectOption('1998');
  const rowsAfter = await page.locator('[data-testid=comparar-anios] tbody tr').count();
  if (rowsAfter !== rowsBefore + 1) fail(`al agregar 1998 la tabla pasó de ${rowsBefore} a ${rowsAfter} filas`);
  const peakText = ((await page.getByTestId('comparar-anios').textContent()) ?? '').replace(/\s+/g, ' ');
  if (!/reconstruido/.test(peakText) || !/observado \(DMH\)/.test(peakText)) fail('la tabla de picos no distingue observado de reconstruido');
  await page.getByRole('button', { name: /crecidas más altas/ }).click();
  if ((await page.locator('[data-testid=comparar-anios] tbody tr').count()) !== 5) fail('«las 5 crecidas más altas» no dejó 5 años');
  await page.getByTestId('comparar-anios').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(shots, `contexto-comparar-${tag}.png`), fullPage: false });
  const sw2 = await page.evaluate(() => document.documentElement.scrollWidth);
  if (sw2 > width) fail(`desborde horizontal en la ficha de Asunción: ${sw2} > ${width}`);
  for (const e of errors) consoleNotes.push(`contexto @${width}: ${e}`);
  await ctx.close();
}
for (const w of [360, 390, 768, 1440]) await e2eContexto(w);
await e2eContexto(390, 'dark');
await e2eContexto(1440, 'dark');
// S27 — perspectiva por estación (selector en /pronostico y ficha de estación) y búsqueda nacional de lugares (Pilar / Concepción / Encarnación) con la respuesta fuera del piloto
async function e2eS27(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `S27 @${width}`);
  const fail = (m) => failures.push(`S27 @${width}: ${m}`);
  await mockRain(page);
  // 1) selector de estación de la perspectiva
  await page.goto(`${origin}${BASE}/pronostico/`, { waitUntil: 'networkidle' });
  const sel = page.locator('#perspectiva-estacion');
  await sel.waitFor({ timeout: 20000 }).catch(() => fail('/pronostico sin selector de estación de la perspectiva'));
  const opts = await sel.locator('option').allTextContents().catch(() => []);
  if (opts.length < 9) fail(`el selector ofrece ${opts.length} estaciones (se esperaban 9): ${opts.join(', ')}`);
  for (const name of ['Pilar', 'Concepción', 'Bahía Negra']) {
    await sel.selectOption({ label: name });
    await page.waitForFunction((n) => (document.querySelector('#perspectiva')?.textContent ?? '').includes(n), name, { timeout: 15000 }).catch(() => fail(`al elegir ${name} el título de la perspectiva no cambió`));
    await page.waitForTimeout(400);
    const txt = ((await page.getByTestId('perspectiva-selector').textContent()) ?? '').replace(/\s+/g, ' ');
    if (!/no oficial/i.test(txt) || !/puede fallar/i.test(txt)) fail(`${name}: sin el aviso «no oficial / puede fallar»`);
    if (/Perspectiva retenida hoy/.test(txt)) {
      // retenida: tiene que decir por qué en palabras simples y no mostrar cifras de fechas clave
      if (!/no fue confiable|referencia simple|demasiado pobre/.test(txt)) fail(`${name}: retenida sin motivo claro`);
      if (/Lo más probable:/.test(txt)) fail(`${name}: retenida pero muestra cifras`);
    } else {
      try { await page.waitForSelector('[data-testid=perspectiva-selector] canvas', { timeout: 20000 }); } catch { fail(`${name}: sin gráfico de perspectiva`); }
      if (!/Lo más probable/.test(txt)) fail(`${name}: sin fechas clave de la perspectiva`);
      if (!/reconstru/i.test(txt)) fail(`${name}: no aclara que la historia es reconstruida`);
    }
  }
  await page.screenshot({ path: join(shots, `s27-pronostico-selector-${width}.png`) });
  const swP = await page.evaluate(() => document.documentElement.scrollWidth);
  if (swP > width) fail(`desborde horizontal en /pronostico: ${swP} > ${width}`);
  // 2) ficha de estación con su perspectiva
  await page.goto(`${origin}${BASE}/estaciones/dmh-2000086134/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#perspectiva', { timeout: 20000 }).catch(() => fail('la ficha de Concepción no muestra su perspectiva'));
  if (!/Concepción/.test((await page.locator('#perspectiva').textContent().catch(() => '')) ?? '')) fail('la perspectiva de la ficha no nombra la estación');
  // 3) búsqueda nacional y respuesta fuera del piloto
  const CASES = [
    // S31: Pilar, Concepción y Encarnación ya tienen mapa; acá van lugares que siguen sin él
    { q: 'Bahía Negra', name: /Bah[ií]a Negra/, lat: [-20.4, -20.0], river: /Paraguay|Bah[ií]a Negra/ },
    { q: 'Ciudad del Este', name: /Ciudad del Este/, lat: [-25.7, -25.3], river: /Paraná/ },
  ];
  for (const c of CASES) {
    await page.goto(`${origin}${BASE}/me-llega-el-agua/`, { waitUntil: 'networkidle' });
    const input = page.locator('#loc');
    await input.waitFor({ timeout: 20000 });
    await input.fill(c.q);
    const hits = page.getByTestId('place-hits');
    await hits.waitFor({ timeout: 15000 }).catch(() => fail(`«${c.q}»: sin sugerencias del índice de lugares`));
    const hitsTxt = (await hits.textContent().catch(() => '')) ?? '';
    if (!c.name.test(hitsTxt)) fail(`«${c.q}»: las sugerencias no incluyen el lugar (${hitsTxt.slice(0, 120)})`);
    await hits.getByRole('button').first().click();
    await page.waitForFunction(() => /lat=/.test(window.location.search), null, { timeout: 10000 }).catch(() => fail(`«${c.q}»: elegir el resultado no puso el punto en la URL`));
    const lat = Number(/lat=(-?[\d.]+)/.exec(await page.evaluate(() => window.location.search))?.[1]);
    if (!(lat >= c.lat[0] && lat <= c.lat[1])) fail(`«${c.q}»: el punto quedó en lat ${lat}, fuera de ${c.lat.join('…')}`);
    const out = page.getByTestId('fuera-del-mapa');
    await out.waitFor({ timeout: 20000 }).catch(() => fail(`«${c.q}»: sin la respuesta de «fuera del mapa»`));
    const t = ((await out.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
    if (!/todavía no cubre esta zona/.test(t)) fail(`«${c.q}»: no dice que el mapa del río no cubre la zona: ${t.slice(0, 160)}`);
    if (!c.name.test(((await out.locator('h3').first().textContent().catch(() => '')) ?? ''))) fail(`«${c.q}»: el título no lleva el nombre del lugar elegido`);
    if (!/Estación más cercana/.test(t) || !/Último nivel|Sin lectura/.test(t)) fail(`«${c.q}»: sin estación más cercana ni su nivel: ${t.slice(0, 200)}`);
    if (!c.river.test(t)) fail(`«${c.q}»: el texto no menciona el río esperado ${c.river}: ${t.slice(0, 200)}`);
    if (c.q === 'Ciudad del Este') {
      // S29: el Paraná muestra su estación, la escala argentina vecina y el aviso de represas
      await out.getByTestId('escala-vecina').waitFor({ timeout: 15000 }).catch(() => fail('Ciudad del Este: sin la escala argentina vecina'));
      const tp = ((await out.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
      if (!/Estación más cercana: Ciudad del Este \(río Paraná/.test(tp)) fail(`Ciudad del Este: no muestra la estación del Paraná: ${tp.slice(0, 220)}`);
      if (!/Iguazú/.test(tp) || !/alerta/.test(tp)) fail(`Ciudad del Este: sin Puerto Iguazú y sus niveles oficiales: ${tp.slice(0, 400)}`);
      if (!/regulado por las represas/.test(tp)) fail('Ciudad del Este: no dice que el río está regulado por represas');
    }
    await page.getByTestId('lluvia-lugar').waitFor({ timeout: 15000 }).catch(() => fail(`«${c.q}»: sin la lluvia del lugar fuera del piloto`));
    const verdict = ((await page.locator('.answer').first().textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
    if (!/todavía no cubre esta zona/.test(verdict)) fail(`«${c.q}»: la tarjeta de respuesta no explica que no hay mapa del río`);
    if (/🟢|🔴/.test(verdict) || (await page.locator('.answer.tone-safe, .answer.tone-likely').count()) > 0) fail(`«${c.q}»: se inventó un veredicto de agua fuera del piloto`);
    answersLog.push(`@${width} S27 «${c.q}» → ${t.slice(0, 200)}`);
    await page.screenshot({ path: join(shots, `s27-fuera-${c.q.slice(0, 5)}-${width}.png`) });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw > width) fail(`«${c.q}»: desborde horizontal ${sw} > ${width}`);
  }
  // S29: un lugar del Chaco sobre el Pilcomayo muestra su estación; uno del Chaco central, ambas referencias
  for (const c of [{ tag: 'pozo-hondo', lat: -22.37, lon: -62.5, main: /Estación más cercana: Pozo Hondo \(río Pilcomayo/ }, { tag: 'filadelfia', lat: -22.35, lon: -60.03, main: /Río Pilcomayo: estación Pozo Hondo/ }]) {
    await page.goto(`${origin}${BASE}/me-llega-el-agua/?lat=${c.lat}&lon=${c.lon}`, { waitUntil: 'networkidle' });
    const out = page.getByTestId('fuera-del-mapa');
    await out.waitFor({ timeout: 20000 }).catch(() => fail(`Chaco ${c.tag}: sin la respuesta de «fuera del mapa»`));
    const t = ((await out.textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
    if (!c.main.test(t)) fail(`Chaco ${c.tag}: no muestra la estación del Pilcomayo: ${t.slice(0, 300)}`);
    answersLog.push(`@${width} S29 ${c.tag} → ${t.slice(0, 200)}`);
    await page.screenshot({ path: join(shots, `s29-${c.tag}-${width}.png`) });
  }
  // S29: estaciones agrupadas por río y perspectiva del Paraná
  await page.goto(`${origin}${BASE}/estaciones/`, { waitUntil: 'networkidle' });
  for (const h of ['Río Paraguay', 'Río Paraná', 'Río Pilcomayo']) {
    if ((await page.getByRole('heading', { name: h, exact: true }).count()) !== 1) fail(`/estaciones: falta el grupo «${h}»`);
  }
  await page.goto(`${origin}${BASE}/pronostico/`, { waitUntil: 'networkidle' });
  const selPr = page.locator('#perspectiva-estacion-parana');
  await selPr.waitFor({ timeout: 20000 }).catch(() => fail('/pronostico sin selector del río Paraná'));
  if ((await selPr.locator('option').count()) < 6) fail('el selector del Paraná ofrece menos de 6 estaciones');
  await selPr.selectOption({ label: 'Ayolas' });
  const prTxt = ((await page.getByTestId('perspectiva-selector-parana').textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
  if (!/regulan las represas|regulado por/.test((await page.locator('main').textContent().catch(() => '')) ?? '') || !/Lo más probable|Perspectiva retenida hoy/.test(prTxt) || !/puede fallar/i.test(prTxt)) fail(`perspectiva del Paraná (Ayolas) incompleta: ${prTxt.slice(0, 300)}`);
  const swS29 = await page.evaluate(() => document.documentElement.scrollWidth);
  if (swS29 > width) fail(`desborde horizontal en /pronostico (Paraná): ${swS29} > ${width}`);
  // 4) un lugar DENTRO del piloto sigue dando su veredicto (el índice no lo rompe)
  await page.goto(`${origin}${BASE}/me-llega-el-agua/?lat=${CIUDADANO.lat}&lon=${CIUDADANO.lon}`, { waitUntil: 'networkidle' });
  await waitCitizenReady(page, fail);
  if ((await page.getByTestId('fuera-del-mapa').count()) !== 0) fail('un lugar del piloto muestra la respuesta de «fuera del mapa»');
  for (const e of errors) consoleNotes.push(`S27 @${width}: ${e}`);
  await ctx.close();
}
for (const w of [390, 1440]) await e2eS27(w);
// S33 — estaciones automáticas: buscar «Liberación» muestra la del Jejuí; listado y ficha
async function e2eS33(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `S33 @${width}`);
  const fail = (m) => failures.push(`S33 @${width}: ${m}`);
  await mockRain(page);
  await page.goto(`${origin}${BASE}/me-llega-el-agua/`, { waitUntil: 'networkidle' });
  await page.locator('#loc').fill('Liberación');
  const hits = page.getByTestId('place-hits');
  await hits.waitFor({ timeout: 15000 }).catch(() => fail('«Liberación»: sin sugerencias'));
  await hits.getByRole('button').first().click();
  const auto = page.getByTestId('estacion-automatica');
  await auto.waitFor({ timeout: 20000 }).catch(() => fail('«Liberación»: no muestra la estación automática'));
  const t = ((await page.getByTestId('fuera-del-mapa').textContent().catch(() => '')) ?? '').replace(/\s+/g, ' ');
  if (!/Río Jejuí/.test(t) || !/Liberación \(automática\)/.test(t) || !/Nivel: \d+,\d{2} m/.test(t)) fail(`«Liberación»: respuesta sin la automática del Jejuí: ${t.slice(0, 300)}`);
  if ((await page.locator('.answer.tone-safe, .answer.tone-likely, .answer.tone-near').count()) > 0) fail('«Liberación»: inventa un veredicto');
  answersLog.push(`@${width} S33 «Liberación» → ${t.slice(0, 220)}`);
  await page.screenshot({ path: join(shots, `s33-liberacion-${width}.png`) });
  await page.goto(`${origin}${BASE}/estaciones/`, { waitUntil: 'networkidle' });
  const list = (await page.getByTestId('estaciones-automaticas').textContent().catch(() => '')) ?? '';
  for (const r of ['Río Jejuí', 'Río Aguaray', 'Río Ypané', 'Río Tebicuary', 'Lago Ypacaraí', 'Río Yhaguy']) if (!list.includes(r)) fail(`/estaciones: falta el grupo ${r}`);
  await page.goto(`${origin}${BASE}/estaciones/dmh-auto-jejui-liberacion/`, { waitUntil: 'networkidle' });
  if (!/niveles de alerta/.test((await page.locator('main').textContent().catch(() => '')) ?? '')) fail('la ficha automática no avisa que no hay niveles de alerta');
  await page.waitForSelector('main canvas', { timeout: 20000 }).catch(() => fail('la ficha automática no tiene gráfico'));
  await page.screenshot({ path: join(shots, `s33-ficha-${width}.png`), fullPage: true });
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  if (sw > width) fail(`desborde horizontal: ${sw} > ${width}`);
  for (const e of errors) consoleNotes.push(`S33 @${width}: ${e}`);
  await ctx.close();
}
for (const w of [390, 1440]) await e2eS33(w);
// Tema elegido a mano (encabezado): se impone al del sistema, persiste al recargar y las calles cercanas se leen.
async function e2eTema(width, tema) {
  const contrario = tema === 'oscuro' ? 'light' : 'dark';
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, colorScheme: contrario, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `tema ${tema} @${width}`);
  const fail = (m) => failures.push(`TEMA ${tema} @${width}: ${m}`);
  await mockRain(page);
  await page.goto(`${origin}${BASE}${UX_URL}`, { waitUntil: 'networkidle' });
  await waitCitizenReady(page, fail);
  const sel = page.getByTestId('tema');
  if (!(await sel.isVisible())) fail('no se ve el selector de tema');
  const opciones = (await sel.locator('option').allTextContents()).join(',');
  if (opciones !== 'Sistema,Claro,Oscuro' || (await sel.inputValue()) !== 'sistema') fail(`opciones ${opciones}, elegido ${await sel.inputValue()}`);
  await sel.selectOption(tema);
  await page.reload({ waitUntil: 'networkidle' });
  await waitCitizenReady(page, fail);
  if ((await page.getByTestId('tema').inputValue()) !== tema) fail('la elección no persiste tras recargar');
  if ((await page.evaluate(() => document.documentElement.dataset.theme)) !== tema) fail('<html> sin data-theme tras recargar');
  await page.getByTestId('calles-cerca').first().waitFor({ timeout: 30000 }).catch(() => fail('no apareció el bloque de calles cercanas'));
  const r = await page.evaluate(() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const rgb = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const box = document.querySelector('[data-testid=calles-cerca]');
    if (!box) return null;
    const bg = rgb(getComputedStyle(box).backgroundColor);
    const texts = [box, ...box.querySelectorAll('p, strong')];
    return { min: Math.min(...texts.map((e) => ratio(rgb(getComputedStyle(e).color), bg))), pageLum: lum(rgb(getComputedStyle(document.body).backgroundColor)) };
  });
  if (r) {
    if (r.min < 4.5) fail(`calles cercanas: contraste ${r.min.toFixed(2)}:1 < 4.5`);
    if ((r.pageLum < 0.2) !== (tema === 'oscuro')) fail(`el fondo no sigue el tema elegido (luminancia ${r.pageLum.toFixed(2)})`);
    answersLog.push(`tema ${tema} @${width}: calles cercanas ${r.min.toFixed(1)}:1`);
    await page.getByTestId('calles-cerca').first().screenshot({ path: join(shots, `tema-calles-${tema}-${width}.png`) });
  }
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  await assertButtonContrast(page, `tema ${tema} @${width}`, { hover: false });
  await page.screenshot({ path: join(shots, `tema-${tema}-${width}.png`) });
  for (const e of errors) consoleNotes.push(`tema ${tema} @${width}: ${e}`);
  await ctx.close();
}
for (const w of [360, 1440]) for (const t of ['claro', 'oscuro']) await e2eTema(w, t);
async function overlayPixels(page, selector) {
  const buf = await page.locator(selector).first().screenshot();
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data;
    let blue = 0, amber = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      // azul de la capa (rgb 0,03/0,25/0,60 con opacidad 0,8); los íconos de escuela son azul vivo (g < 90, b > 190) y se excluyen
      if (r < 90 && g > 55 && g < 125 && b > 130 && b < 190 && b - g > 55) blue++;
      else if (r > 215 && g > 130 && g < 200 && b < 90) amber++;
    }
    return { blue, amber };
  }, buf.toString('base64'));
}
// S28/S31 — lugares de referencia (capa y búsqueda), casilla de calles naranjas, ciudades activadas y corredor de 90 m.
// [nombre, lat, lon, testid de la aclaración, área cuya capa debe cargarse]. Puntos en zonas bajas junto al río.
const S31_POINTS = [
  ['Concepción', -23.406, -57.437, 'nota-zona', 'concepcion'],
  ['Pilar', -26.858, -58.303, 'nota-zona', 'pilar'],
  ['Encarnación', -27.335, -55.875, 'nota-corredor', 'pr-embalse'],
];
async function e2eS28(width, scheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 800 : 900 }, colorScheme: scheme, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  watch(page, errors, `s28 @${width} ${scheme}`);
  const fail = (m) => failures.push(`S28 @${width} ${scheme}: ${m}`);
  const tag = `${scheme === 'dark' ? 'dark-' : ''}${width}`;
  await mockRain(page);
  const mapSel = '.citizen-map';
  const open = async (lat, lon) => {
    await page.goto(`${origin}${BASE}/me-llega-el-agua/?lat=${lat}&lon=${lon}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('canvas.maplibregl-canvas', { timeout: 20000 });
    await page.waitForFunction(() => { const x = document.querySelector('.answer .answer-title'); return x && !/Calculando/.test(x.textContent ?? ''); }, null, { timeout: 20000 }).catch(() => fail('la respuesta quedó en «Calculando…»'));
    await page.getByRole('button', { name: 'Ver en el mapa' }).first().click();
    await page.locator(mapSel).scrollIntoViewIfNeeded();
    await page.waitForTimeout(2500);
  };
  // Lugares de referencia: visibles al acercar, con casilla
  await open(CIUDADANO.lat, CIUDADANO.lon);
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=poi-panel]')?.getAttribute('data-poi-applied') ?? 0) > 100, null, { timeout: 20000 }).catch(() => fail('la capa de lugares de referencia no se cargó'));
  await page.waitForTimeout(1500);
  const withPoi = await page.locator(mapSel).screenshot();
  await page.screenshot({ path: join(shots, `s28-lugares-${tag}.png`), fullPage: false });
  await page.locator('#ciud-poi').uncheck();
  await page.waitForTimeout(1500);
  const poiDiff = await pixelDiff(page, withPoi, await page.locator(mapSel).screenshot());
  answersLog.push(`@${width} S28 lugares de referencia: ${poiDiff} px cambian con la casilla`);
  if (poiDiff < 300) fail(`la capa de lugares casi no se ve a zoom alto (${poiDiff} px)`);
  await page.locator('#ciud-poi').check();
  // Casilla naranja independiente del rayado ámbar
  const orange = page.getByTestId('toggle-calles-peor');
  const amber = page.getByLabel(/rayado ámbar/);
  if (!(await orange.isChecked()) || !(await amber.isChecked())) fail('ámbar y naranja deben arrancar encendidos');
  const leg = async () => ((await page.getByTestId('leyenda-calles').textContent()) ?? '');
  if (!/naranja/.test(await leg())) fail('la leyenda no menciona las calles naranjas');
  await orange.uncheck();
  if (/naranja/.test(await leg()) || !(await amber.isChecked())) fail('apagar las naranjas debe quitar solo las naranjas');
  await orange.check();
  await amber.uncheck();
  if (!(await orange.isChecked()) || !/naranja/.test(await leg())) fail('apagar el ámbar no debe apagar las calles naranjas');
  await amber.check();
  // Búsqueda por nombre
  await page.getByLabel(/Dirección, coordenadas/).fill('Biggie');
  const found = page.getByTestId('lugares-referencia').locator('li button');
  await found.first().waitFor({ timeout: 10000 }).catch(() => fail('buscar «Biggie» no devuelve lugares de referencia'));
  const n = await found.count();
  answersLog.push(`@${width} S28 búsqueda «Biggie»: ${n} resultados`);
  if (n > 0) {
    await page.screenshot({ path: join(shots, `s28-busqueda-${tag}.png`), fullPage: false });
    await found.first().click();
    if ((await page.getByTestId('lugares-referencia').count()) !== 0) fail('la lista sigue abierta tras elegir un lugar');
  }
  // Villeta (zona activa): responde con veredicto y aviso de estimación más incierta; nunca «fuera del mapa»
  const VILLETA = [-25.5096, -57.561];
  const uncertain = /Estimación más incierta/;
  await open(...VILLETA);
  await page.getByTestId('nota-zona').first().waitFor({ timeout: 30000 }).catch(() => fail('Villeta: la respuesta no trae el aviso de estimación más incierta'));
  if (!uncertain.test((await page.getByTestId('nota-zona').first().textContent().catch(() => '')) ?? '')) fail('Villeta: el aviso de la respuesta no dice «Estimación más incierta»');
  if ((await page.getByTestId('fuera-del-mapa').count()) !== 0) fail('Villeta: dice «fuera del mapa»');
  if ((await page.locator('.answer.tone-safe, .answer.tone-likely, .answer.tone-near').count()) === 0) fail('Villeta: no da respuesta');
  await page.getByTestId('aviso-zona-mapa').waitFor({ timeout: 30000 }).catch(() => fail('Villeta: el mapa no lleva el aviso'));
  await page.waitForFunction(() => (document.querySelector('[data-testid=zonas-mapa]')?.getAttribute('data-zones') ?? '').includes('villeta'), null, { timeout: 30000 }).catch(() => fail('Villeta: no cargó su capa de agua'));
  await page.screenshot({ path: join(shots, `s28-villeta-${tag}.png`), fullPage: false });
  {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.getByRole('button', { name: /Descargar imagen/ }).click()]).catch(() => [null]);
    if (!dl) fail('Villeta: no se pudo descargar la imagen');
    else writeFileSync(join(shots, `s28-export-villeta-${tag}.png`), await readDownload(dl));
  }
  await page.goto(`${origin}${BASE}/escenarios/?fuente=combinada&lat=${VILLETA[0]}&lon=${VILLETA[1]}`, { waitUntil: 'networkidle' });
  await page.getByTestId('nota-zona').first().waitFor({ timeout: 30000 }).catch(() => fail('/escenarios: Villeta sin aviso de estimación más incierta'));
  await page.goto(`${origin}${BASE}/mapa/?lat=${VILLETA[0]}&lon=${VILLETA[1]}`, { waitUntil: 'networkidle' });
  await page.getByTestId('nota-zona').first().waitFor({ state: 'attached', timeout: 30000 }).catch(() => fail('/mapa: la ficha de Villeta no trae el aviso'));
  if ((await page.getByText(/Sin mapa de agua para este punto/).count()) !== 0) fail('/mapa: Villeta dice «sin mapa»');
  // Villeta no tiene calles: ni la leyenda (ni la imagen, que sale de ella) muestran líneas de calles
  await open(...VILLETA);
  await page.waitForTimeout(1500);
  if ((await page.getByTestId('leyenda-calles').count()) + (await page.getByTestId('leyenda-lluvia').count()) !== 0) fail('Villeta: la leyenda muestra líneas de calles que no hay');
  await page.screenshot({ path: join(shots, `s31-villeta-leyenda-${tag}.png`), fullPage: false });
  // S31: ciudades activadas y corredor. Respuesta, aclaración, agua dibujada y exportación
  const downloadImage = async (name, file) => {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 90000 }), page.getByRole('button', { name: /Descargar imagen/ }).click()]).catch(() => [null]);
    if (!dl) fail(`${name}: no se pudo descargar la imagen`);
    else writeFileSync(join(shots, file), await readDownload(dl));
  };
  for (const [name, lat, lon, note, area] of S31_POINTS) {
    await open(lat, lon);
    await page.getByTestId(note).first().waitFor({ timeout: 40000 }).catch(() => fail(`${name}: la respuesta no trae la aclaración`));
    const text = (await page.getByTestId(note).first().textContent().catch(() => '')) ?? '';
    if (!(note === 'nota-zona' ? /muy incierta/ : /gruesa e incierta/).test(text) || !/cota/.test(text)) fail(`${name}: aclaración incompleta`);
    if ((await page.getByTestId('fuera-del-mapa').count()) !== 0) fail(`${name}: dice «fuera del mapa»`);
    await page.waitForFunction(() => document.querySelector('.answer.tone-safe, .answer.tone-likely, .answer.tone-near'), null, { timeout: 40000 }).catch(() => fail(`${name}: no da respuesta`));
    await page.waitForFunction((a) => (document.querySelector('[data-testid=zonas-mapa]')?.getAttribute('data-zones') ?? '').includes(a), area, { timeout: 60000 }).catch(() => fail(`${name}: no cargó la capa de agua ${area}`));
    await page.getByTestId('aviso-zona-mapa').waitFor({ timeout: 30000 }).catch(() => fail(`${name}: el mapa no lleva el aviso`));
    await page.waitForTimeout(2500);
    const px = await overlayPixels(page, mapSel);
    const title = (await page.locator('.answer .answer-title').first().textContent().catch(() => '')) ?? '';
    answersLog.push(`@${width} S31 ${name}: azul ${px.blue} px, ámbar ${px.amber} px · ${title}`);
    if (px.blue < 500) fail(`${name}: el mapa casi no muestra agua (${px.blue} px)`);
    if ((await page.getByTestId('leyenda-calles').count()) !== 0) fail(`${name}: leyenda con calles que no hay`);
    await page.screenshot({ path: join(shots, `s31-${name.slice(0, 5)}-${tag}.png`), fullPage: false });
    await page.getByTestId('respuesta').screenshot({ path: join(shots, `s31-respuesta-${name.slice(0, 5)}-${tag}.png`) });
    if (name === 'Pilar' || name === 'Encarnación') await downloadImage(name, `s31-export-${name.slice(0, 5)}-${tag}.png`);
    await page.goto(`${origin}${BASE}/escenarios/?fuente=combinada&lat=${lat}&lon=${lon}`, { waitUntil: 'networkidle' });
    await page.getByTestId(note).first().waitFor({ timeout: 40000 }).catch(() => fail(`/escenarios ${name}: sin aclaración`));
    await page.getByTestId('veredicto-lugar').first().waitFor({ timeout: 40000 }).catch(() => fail(`/escenarios ${name}: sin veredicto`));
    await page.goto(`${origin}${BASE}/mapa/?lat=${lat}&lon=${lon}`, { waitUntil: 'networkidle' });
    await page.getByTestId(note).first().waitFor({ state: 'attached', timeout: 40000 }).catch(() => fail(`/mapa ${name}: la ficha no trae la aclaración`));
    await page.waitForFunction((a) => (document.querySelector('[data-testid=agua-mapa] [data-testid=zonas-mapa]')?.getAttribute('data-zones') ?? '').includes(a), area, { timeout: 60000 }).catch(() => fail(`/mapa ${name}: no pintó el agua`));
  }
  // Fuera del corredor sigue «sin mapa», sin veredicto inventado
  await open(-22.5, -55.7);
  await page.getByTestId('fuera-del-mapa').waitFor({ timeout: 20000 }).catch(() => fail('fuera del corredor: sin la respuesta de «fuera del mapa»'));
  if ((await page.locator('.answer.tone-safe, .answer.tone-likely, .answer.tone-near').count()) > 0) fail('fuera del corredor: da un veredicto sin mapa');
  await page.goto(`${origin}${BASE}/escenarios/?fuente=combinada&lat=-22.5&lon=-55.7`, { waitUntil: 'networkidle' });
  await page.getByText(/Sin mapa de agua para este punto: solo calculamos Gran Asunción, Limpio, Villeta, Concepción, Alberdi y Pilar, y una franja/).waitFor({ timeout: 20000 }).catch(() => fail('/escenarios: fuera del corredor no dice «sin mapa» con las áreas publicadas'));
  await page.goto(`${origin}${BASE}/mapa/?lat=-22.5&lon=-55.7`, { waitUntil: 'networkidle' });
  await page.getByText(/Sin mapa de agua para este punto/).first().waitFor({ timeout: 20000 }).catch(() => fail('/mapa: fuera del corredor no dice «sin mapa»'));
  await page.waitForFunction(() => Number(document.querySelector('[data-testid=poi-panel]')?.getAttribute('data-poi-applied') ?? 0) > 100, null, { timeout: 20000 }).catch(() => fail('/mapa: sin capa de lugares'));
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) fail('desborde horizontal');
  for (const e of errors) consoleNotes.push(`s28 @${width}: ${e}`);
  await ctx.close();
}
for (const w of [390, 1440]) await e2eS28(w);
await e2eS28(390, 'dark');
await browser.close();
server.close();
if (answersLog.length) console.log('\nRespuestas del flujo e2e (centro de Asunción, coordenadas genéricas):\n  ' + answersLog.join('\n  '));

console.log('\nRuta | ancho | tema | scrollWidth | mapa | errores');
for (const r of rows) console.log(`${r.path} | ${r.width} | ${r.scheme} | ${r.scrollWidth} ${r.overflow ? 'DESBORDE' : 'ok'} | ${r.mapState || '-'} | ${r.errors}`);
console.log(`\nBotones verificados (contraste): ${stats.buttons}; peor contraste de texto ${stats.minText.toFixed(2)}:1 (mín. 4.5); peor borde/relleno ${stats.minBoundary.toFixed(2)}:1 (mín. 3)`);
if (consoleNotes.length) {
  console.log(`\nErrores de consola / red (${consoleNotes.length}):`);
  for (const n of [...new Set(consoleNotes)]) console.log(`  - ${n}`);
}
if (failures.length) {
  console.error(`\nFALLÓ (${failures.length}):`);
  for (const f of failures) console.error(`  x ${f}`);
  process.exit(1);
}
console.log(`\nOK: ${rows.length} verificaciones sin desborde. Capturas en ${shots}`);
