'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { playbackStep, type DateRange } from '@/lib/citizen/range';
import { shortDate } from '@/lib/citizen/simple';
import { diffDays } from '@/lib/scenarios/trend';
import { GIF_LIMIT_BYTES, LONG_EXPORT_MS, VIDEO_LIMIT_BYTES, durationMs, formatDuration, formatMB, gifBytes, gifSettings, outputSize, planFrames, shortenRange, videoBytes } from '@/lib/share/frames';
import { useSpeed } from '@/lib/ux/speed';
import { exportFileName, whatsappUrl } from '@/lib/share/text';
import type { FrameInfo, LegendItem } from '@/lib/share/overlay';
import type { ExportResult } from '@/lib/share/export';

type Kind = 'imagen' | 'video' | 'gif';

interface Props {
  idPrefix: string;
  map: MapLibreMap | null;
  range: DateRange;
  date: string;
  /** Enlace que reproduce lugar + rango + fecha + caso (el de la barra de direcciones). */
  shareLink: () => string;
  /** Mensaje en español sencillo, con el aviso y el enlace. */
  shareMessage: () => string;
  /** Pone la simulación en esa fecha (el mismo estado que mueve ▶) y resuelve cuando el mapa ya la muestra. */
  setFrame: (date: string) => Promise<void>;
  /** Datos de cada cuadro (cálculo puro). */
  frameInfo: (date: string) => FrameInfo;
  /** Leyendas visibles del mapa (la principal y las de las capas encendidas): se copian tal cual a la imagen/video. */
  legendSelectors: readonly string[];
  /** Corta ▶ antes de exportar. */
  stopPlayback: () => void;
  /** Hay un rango con varios días para el video/GIF (si no, solo imagen). */
  animatable: boolean;
  /** Acciones extra (por ejemplo, exportar JSON en /escenarios). */
  extra?: ReactNode;
  tour?: string;
  /** Aplica un rango más corto (se ofrece cuando el video/GIF sería muy largo). */
  onShorten: (r: DateRange) => void;
}

/** Lee la leyenda que se ve en pantalla (colores incluidos) para dibujarla igual en la imagen. */
export function legendFromDom(selectors: readonly string[]): LegendItem[] {
  const out: LegendItem[] = [];
  document.querySelectorAll<HTMLElement>(selectors.map((x) => `${x} > span`).join(', ')).forEach((s) => {
    if (s.offsetParent === null) return;
    const sw = s.querySelector<HTMLElement>('i.sw');
    if (!sw) return;
    const cs = getComputedStyle(sw);
    const label = (s.textContent ?? '').trim();
    if (!label) return;
    if (sw.classList.contains('sw-today')) {
      out.push({ color: '#121a1f', kind: 'line', label });
      return;
    }
    if (cs.backgroundImage.includes('gradient')) {
      const m = /(rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-fA-F]{3,8})/.exec(cs.backgroundImage);
      out.push({ color: m?.[1] ?? '#f59e0b', kind: 'hatch', label });
      return;
    }
    out.push({ color: cs.backgroundColor, kind: 'fill', label });
  });
  return out;
}

function saveBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function ShareSimulation({ idPrefix, map, range, date, shareLink, shareMessage, setFrame, frameInfo, legendSelectors, stopPlayback, animatable, extra, tour, onShorten }: Props) {
  const [busy, setBusy] = useState<{ kind: Kind; done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ kind: Kind; url: string; res: ExportResult; name: string } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [caps, setCaps] = useState({ share: false, video: false });
  const ctl = useRef<AbortController | null>(null);
  const speed = useSpeed();
  /** Exportación larga pendiente de confirmar (vale solo para el rango en el que se pidió). */
  const [ask, setAsk] = useState<{ kind: 'video' | 'gif'; key: string } | null>(null);
  const rangeKey = `${range.from}_${range.to}`;
  const frames = animatable ? planFrames(range).length : 1;
  const duration = durationMs(frames, speed.ms);
  const unit = playbackStep(diffDays(range.from, range.to)).unit === 'day' ? 'día' : 'fecha';
  /** Tamaño aproximado del GIF, a partir del tamaño del mapa en pantalla (más la cabecera y el pie). */
  const gifEstimate = (): number => {
    const canvas = map?.getCanvas();
    const size = outputSize(canvas?.width || 640, canvas?.height || 480, gifSettings(frames).maxWidth);
    return gifBytes(frames, size.w, size.h + Math.round(size.w * 0.5));
  };
  const isHeavy = (kind: 'video' | 'gif') => duration > LONG_EXPORT_MS || (kind === 'gif' && gifEstimate() > GIF_LIMIT_BYTES);

  useEffect(() => {
    void import('@/lib/share/export').then((m) => setCaps({ share: typeof navigator.share === 'function', video: m.canRecordVideo() }));
  }, []);
  useEffect(() => () => { ctl.current?.abort(); }, []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const share = async () => {
    setNote(null);
    try {
      await navigator.share({ title: 'Pronostica Ysyry PY', text: shareMessage() });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setNote('No se pudo abrir el menú de compartir. Probá con WhatsApp o copiá el link.');
    }
  };
  const copyLink = async () => {
    const url = shareLink();
    try {
      await navigator.clipboard.writeText(url);
      setNote('Link copiado.');
    } catch {
      setNote(url);
    }
  };

  const host = async () => {
    if (!map) throw new Error('El mapa todavía no está listo.');
    stopPlayback();
    const m = await import('@/lib/share/export');
    return { m, h: { map, range, date, setFrame, frameInfo, legend: () => legendFromDom(legendSelectors) } };
  };

  const request = (kind: 'video' | 'gif') => {
    if (isHeavy(kind)) setAsk({ kind, key: rangeKey });
    else void run(kind);
  };

  const run = async (kind: Kind) => {
    setAsk(null);
    setNote(null);
    setResult(null);
    const ac = new AbortController();
    ctl.current = ac;
    setBusy({ kind, done: 0, total: kind === 'imagen' ? 1 : 0 });
    try {
      const { m, h } = await host();
      const onProgress = (done: number, total: number) => setBusy({ kind, done, total });
      if (kind === 'imagen') {
        const res = await m.exportPng(h);
        saveBlob(res.blob, exportFileName(range, 'png'));
        setNote('Imagen descargada.');
        return;
      }
      const res = kind === 'video' ? await m.exportVideo(h, { speedMs: speed.ms, onProgress, signal: ac.signal }) : await m.exportGif(h, { speedMs: speed.ms, onProgress, signal: ac.signal });
      const name = exportFileName(range, res.ext);
      setResult({ kind, url: URL.createObjectURL(res.blob), res, name });
      if (res.blob.size > (kind === 'video' ? VIDEO_LIMIT_BYTES : GIF_LIMIT_BYTES)) {
        setNote(kind === 'video' ? `El video pesa ${formatMB(res.blob.size)}: WhatsApp puede rechazarlo. Probá con un rango más corto.` : `El GIF pesa ${formatMB(res.blob.size)}, demasiado para compartir: probá con «Descargar video» o un rango más corto.`);
      }
    } catch (e) {
      setNote(e instanceof Error ? (e.message === 'Exportación cancelada' ? 'Cancelado.' : e.message) : 'No se pudo generar el archivo.');
    } finally {
      setBusy(null);
      ctl.current = null;
    }
  };

  const shareFile = async () => {
    if (!result) return;
    const file = new File([result.res.blob], result.name, { type: result.res.mime });
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'Pronostica Ysyry PY', text: shareMessage() });
      else saveBlob(result.res.blob, result.name);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) saveBlob(result.res.blob, result.name);
    }
  };
  const canShareFiles = (): boolean => {
    if (!result || typeof navigator.canShare !== 'function') return false;
    try {
      return navigator.canShare({ files: [new File([result.res.blob], result.name, { type: result.res.mime })] });
    } catch {
      return false;
    }
  };

  const ready = map !== null && busy === null;
  const msg = shareMessage();
  const asking = ask && ask.key === rangeKey && ready ? ask.kind : null;
  const shorter = asking ? shortenRange(range, speed.ms) : null;
  return (
    <div className="share-box" data-testid="compartir-simulacion" data-tour={tour}>
      <div className="actions">
        {caps.share ? (
          <button type="button" className="btn" onClick={() => void share()} data-testid="compartir-nativo">Compartir</button>
        ) : (
          <a className="btn" href={whatsappUrl(msg)} target="_blank" rel="noopener noreferrer" data-testid="compartir-wa-principal">Compartir por WhatsApp</a>
        )}
        {caps.share && <a className="btn btn-secondary" href={whatsappUrl(msg)} target="_blank" rel="noopener noreferrer" data-testid="compartir-wa">Compartir por WhatsApp</a>}
        <button type="button" className="btn btn-secondary" onClick={() => void copyLink()}>Copiar link</button>
      </div>
      <div className="actions" role="group" aria-label="Descargar la simulación">
        <button type="button" className="btn btn-secondary" disabled={!ready} onClick={() => void run('imagen')} data-testid="descargar-imagen">Descargar imagen</button>
        {animatable && caps.video && <button type="button" className="btn btn-secondary" disabled={!ready} onClick={() => request('video')} data-testid="descargar-video">Descargar video</button>}
        {animatable && <button type="button" className="btn btn-secondary" disabled={!ready} onClick={() => request('gif')} data-testid="descargar-gif">Descargar GIF</button>}
        {extra}
      </div>
      {!animatable && <p className="help">Para bajar un video o GIF de la simulación, elegí un rango de fechas («desde» antes de «hasta»).</p>}
      {animatable && (
        <p className="help" data-testid="estimacion-exportacion">
          Video o GIF: {frames} {unit === 'día' ? 'días' : 'fechas'}, duran {formatDuration(duration)}.
          {caps.video ? ` Video: hasta ${formatMB(videoBytes(duration))}, tarda ${formatDuration(duration)} en grabarse.` : ''}
          {map ? ` GIF: unos ${formatMB(gifEstimate())}.` : ''}
        </p>
      )}
      {asking && (
        <div className="msg msg-warn" role="group" aria-label="Antes de grabar" data-testid="exportacion-larga">
          <p>
            {asking === 'video' ? `El video va a durar ${formatDuration(duration)} (hasta ${formatMB(videoBytes(duration))}) y tarda lo mismo en grabarse.` : `El GIF va a durar ${formatDuration(duration)} y pesar unos ${formatMB(gifEstimate())}.`}
            {asking === 'gif' && gifEstimate() > GIF_LIMIT_BYTES ? ' Es demasiado para compartir: conviene el video o un rango más corto.' : ' Podés seguir así o elegir un rango más corto.'}
          </p>
          <div className="actions">
            <button type="button" className="btn" onClick={() => void run(asking)} data-testid="exportar-igual">{asking === 'video' ? 'Grabar el video completo' : 'Armar el GIF completo'}</button>
            {shorter && <button type="button" className="btn btn-secondary" onClick={() => { setAsk(null); onShorten(shorter); }} data-testid="acortar-rango">Acortar el rango: {shortDate(shorter.from)} a {shortDate(shorter.to)}</button>}
            {asking === 'gif' && caps.video && gifEstimate() > GIF_LIMIT_BYTES && <button type="button" className="btn btn-secondary" onClick={() => request('video')}>Mejor un video</button>}
            <button type="button" className="btn btn-secondary" onClick={() => setAsk(null)}>No, volver</button>
          </div>
        </div>
      )}
      {busy && (
        <div className="share-progress" role="status" aria-live="polite" data-testid="exportando">
          <span>{busy.kind === 'imagen' ? 'Armando la imagen…' : !busy.total ? 'Preparando…' : busy.kind === 'video' ? `Grabando ${unit} ${busy.done} de ${busy.total}…` : `Armando el GIF: ${unit} ${busy.done} de ${busy.total}…`}</span>
          <progress max={busy.total || 1} value={busy.done} />
          {busy.kind !== 'imagen' && <button type="button" className="btn btn-secondary" onClick={() => ctl.current?.abort()}>Cancelar</button>}
          <span className="help">No cambies de pantalla hasta que termine.</span>
        </div>
      )}
      {result && (
        <div className="share-result" data-testid="exportacion-lista" data-kind={result.kind} data-bytes={result.res.blob.size} data-mime={result.res.mime} data-frames={result.res.frames} data-size={`${result.res.width}x${result.res.height}`}>
          <strong>{result.kind === 'video' ? 'Video listo' : 'GIF listo'} ({(result.res.blob.size / 1024).toFixed(0)} KB, {result.res.frames} cuadros, .{result.res.ext})</strong>
          {result.kind === 'video' ? <video src={result.url} controls muted playsInline /> : <GifPreview src={result.url} />}
          <div className="actions">
            {canShareFiles() && <button type="button" className="btn" onClick={() => void shareFile()}>Compartir {result.kind === 'video' ? 'el video' : 'el GIF'}</button>}
            <a className="btn btn-secondary" href={result.url} download={result.name}>Descargar {result.kind === 'video' ? 'el video' : 'el GIF'}</a>
          </div>
        </div>
      )}
      {note && <p className="help" role="status" data-testid="compartir-aviso">{note}</p>}
      <p className="help" id={`${idPrefix}-share-help`}>
        Las imágenes y videos llevan las fechas, el nivel del río, la leyenda y el aviso «experimental, no oficial». <strong>Ojo:</strong> el link incluye la ubicación del lugar elegido; compartilo solo con personas de confianza.
      </p>
    </div>
  );
}

/** Vista previa de un GIF local (blob:): `next/image` no aplica a una URL de objeto. */
function GifPreview({ src }: { src: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="Vista previa del GIF de la simulación" />;
}
