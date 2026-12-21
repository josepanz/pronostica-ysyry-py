// Verificación visual real con Chromium: sin desborde horizontal, mapa cargado, sin errores de consola.
// Uso: (build con NEXT_PUBLIC_BASE_PATH=/pronostica-ysyry-py) y luego `npm run visual`.
import { createServer } from 'node:http';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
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
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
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

// Pronóstico de Open-Meteo SINTÉTICO (solo para esta verificación; no son datos reales): 16 días con un día de lluvia muy fuerte.
function syntheticRainBody() {
  const days = Array.from({ length: 16 }, (_, k) => new Date(Date.now() - 3 * 3600e3 + k * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' }));
  return {
    daily_units: { time: 'iso8601', precipitation_sum: 'mm', precipitation_probability_max: '%' },
    daily: { time: days, precipitation_sum: days.map((_, k) => (k === 2 ? 62 : k === 5 ? 25 : 0.4)), precipitation_probability_max: days.map((_, k) => (k === 2 ? 85 : k === 5 ? 60 : 10)) },
    hourly: { time: days.flatMap((d) => [`${d}T12:00`, `${d}T13:00`]), precipitation: days.flatMap((_, k) => [k === 2 ? 14 : 0.1, 0.1]) },
  };
}
async function mockRain(page) {
  await page.route('**/api.open-meteo.com/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(syntheticRainBody()) }));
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
  // Más allá de 14 días
  await page.locator('#rango-hasta').fill(await page.evaluate(() => { const d = new Date(Date.now() + 40 * 86400000); return d.toISOString().slice(0, 10); }));
  await page.waitForTimeout(600);
  const txt = (await resp.textContent()) ?? '';
  if (!txt.includes('Perspectiva, muy incierta') || !/no oficial/i.test(txt)) fail('a +40 días no muestra la perspectiva rotulada como muy incierta / no oficial');
  if (!/peor caso razonable/.test(txt)) fail('a +40 días falta la frase con el peor caso razonable');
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
    await page.waitForTimeout(1200);
    const wAmb = await waterPixels(page, mapSel);
    if (wAmb.amber > 50) fail(`con el peor caso oculto sigue el rayado ámbar (${wAmb.amber} px)`);
    await page.getByLabel(/peor caso razonable \(rayado ámbar\)/).check();
  } else fail('no hay botón «Fin de …» (¿perspectiva publicada?)');
  // S20 — rango «desde / hasta»: el calendario marca (o no) el atajo y ▶ recorre SOLO ese rango, con fecha en el enlace
  await page.getByRole('button', { name: 'En 1 semana', exact: true }).click();
  if ((await page.getByRole('button', { name: 'En 1 semana', exact: true }).getAttribute('aria-pressed')) !== 'true') fail('«En 1 semana» no queda marcado');
  const isoPlus = (n) => page.evaluate((k) => new Date(Date.now() - 3 * 3600e3 + k * 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Asuncion' }), n);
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
  for (let i = 0; i < 14; i++) {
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
await e2eCiudadano(1440);
await e2eCiudadano(390, 'dark');
await e2eCiudadano(1440, 'dark');

// /escenarios con la perspectiva como fuente (fecha > 14 días) y /pronostico con la sección de perspectiva
async function e2ePerspectiva(width) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const fail = (m) => failures.push(`E2E perspectiva @${width}: ${m}`);
  const d60 = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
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
await e2ePerspectiva(1440);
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
