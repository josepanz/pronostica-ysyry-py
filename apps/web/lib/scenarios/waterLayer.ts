import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as MapLibreMap } from 'maplibre-gl';
import { encodeRgba8 } from './encode';
import { KM_PER_DEG_LAT } from './model';

/**
 * Parámetros de dibujo (uniforms). Todo el cálculo por píxel ocurre en el fragment shader.
 * Semántica (S20): AZUL = agua del nivel central (más probable) de la fecha; RAYADO ÁMBAR opcional = peor caso razonable
 * (nivel alto + incertidumbre vertical); LÍNEA oscura opcional = hasta dónde llega el agua hoy.
 */
export interface WaterParams {
  /** Cota (m s.n.m.) del agua central en la latitud del puerto y pendiente media (m/km) hacia el norte. */
  central0: number;
  sMid: number;
  /** Cota del peor caso razonable en el puerto y pendientes mínima/máxima (m/km) de esa banda. */
  worst0: number;
  slopeMin: number;
  slopeMax: number;
  /** Cota del agua de hoy en el puerto (línea de comparación). */
  today0: number;
  showWorst: boolean;
  showToday: boolean;
  portLat: number;
  /** true: colorea por clases anchas de profundidad (solo escenario hipotético). */
  depth: boolean;
  opacity: number;
}

/** Sin agua en ningún lado (cota muy baja). */
export const NO_WATER: Partial<WaterParams> = { central0: -1e4, sMid: 0, worst0: -1e4, slopeMin: 0, slopeMax: 0, today0: -1e4, showWorst: false, showToday: false, depth: false };

export interface RasterField {
  width: number;
  height: number;
  bbox: readonly [number, number, number, number];
  /** connect_level (m EGM2008), nodata = `nodata`. */
  connect: Float32Array;
  elevation: Float32Array;
  nodata: number;
}

export type TextureMode = 'float' | 'rgba8';

const VERT = `#version 300 es
in vec2 a_merc;
in vec2 a_uv;
uniform mat4 u_matrix;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = u_matrix * vec4(a_merc, 0.0, 1.0);
}`;

// Colores: azul = agua del nivel más probable; ámbar con rayado = peor caso razonable (opcional); línea oscura = agua de hoy (opcional).
// Azul vs ámbar se distingue con deuteranopía/protanopía; además cada clase tiene textura distinta.
const FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_conn;
uniform sampler2D u_elev;
uniform int u_enc;
uniform vec2 u_connRange;
uniform vec2 u_elevRange;
uniform vec2 u_texel;
uniform float u_cen0;
uniform float u_sMid;
uniform float u_worst0;
uniform float u_sMin;
uniform float u_sMax;
uniform float u_today0;
uniform float u_portLat;
uniform float u_north;
uniform float u_south;
uniform float u_opacity;
uniform int u_depth;
uniform int u_showWorst;
uniform int u_showToday;

bool fetchValue(sampler2D t, vec2 uv, vec2 range, out float v) {
  vec4 s = texture(t, uv);
  if (u_enc == 0) {
    v = s.r;
    return v > -9000.0;
  }
  if (s.a < 0.5) { v = 0.0; return false; }
  v = range.x + ((s.r * 255.0 * 65536.0 + s.g * 255.0 * 256.0 + s.b * 255.0) / 16777215.0) * (range.y - range.x);
  return true;
}

vec4 paint(vec3 rgb, float a) { return vec4(rgb * a, a); }

float kmNorth(vec2 uv) {
  float lat = u_north - uv.y * (u_north - u_south);
  return (lat - u_portLat) * ${KM_PER_DEG_LAT.toFixed(2)};
}

// 0 = sin dato, 1 = seco, 2 = con agua (nivel de hoy) en esa celda.
int todayState(vec2 uv) {
  float c;
  if (!fetchValue(u_conn, uv, u_connRange, c)) return 0;
  return c <= u_today0 + u_sMid * kmNorth(uv) ? 2 : 1;
}

void main() {
  float conn;
  if (!fetchValue(u_conn, v_uv, u_connRange, conn)) { outColor = vec4(0.0); return; }
  float d = kmNorth(v_uv);
  float central = u_cen0 + u_sMid * d;
  float e1 = u_sMin * d;
  float e2 = u_sMax * d;
  float worst = u_worst0 + max(e1, e2);
  float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 7.0));
  if (u_depth == 1) {
    if (conn > central) { outColor = vec4(0.0); return; }
    float elev;
    if (!fetchValue(u_elev, v_uv, u_elevRange, elev)) { outColor = vec4(0.0); return; }
    float depth = central - elev;
    if (depth <= 0.5) { outColor = paint(vec3(0.62, 0.79, 0.93), u_opacity * mix(0.35, 0.9, stripe)); return; }
    if (depth <= 1.5) { outColor = paint(vec3(0.26, 0.55, 0.80), u_opacity); return; }
    outColor = paint(vec3(0.03, 0.25, 0.55), u_opacity);
    return;
  }
  vec4 col = vec4(0.0);
  if (conn <= central) col = paint(vec3(0.03, 0.25, 0.60), u_opacity);
  else if (u_showWorst == 1 && conn <= worst) col = paint(vec3(0.96, 0.62, 0.04), u_opacity * mix(0.15, 0.85, stripe));
  if (u_showToday == 1 && todayState(v_uv) == 2) {
    bool edge = todayState(v_uv + vec2(u_texel.x, 0.0)) == 1 || todayState(v_uv - vec2(u_texel.x, 0.0)) == 1
             || todayState(v_uv + vec2(0.0, u_texel.y)) == 1 || todayState(v_uv - vec2(0.0, u_texel.y)) == 1;
    if (edge) col = vec4(0.07, 0.09, 0.12, 1.0);
  }
  outColor = col;
}`;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('No se pudo crear el shader.');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`Error de shader: ${log ?? 'desconocido'}`);
  }
  return sh;
}

const MESH_ROWS = 32;

/** Capa personalizada de MapLibre: dibuja el raster de conexión como un quad en Mercator con textura float (R32F) o RGBA8. */
export class WaterLayer implements CustomLayerInterface {
  readonly id = 'scenario-water';
  readonly type = 'custom' as const;
  readonly renderingMode = '2d' as const;
  /** Modo de textura efectivo (se decide al subir los datos). */
  textureMode: TextureMode | null = null;
  onTextureMode?: (m: TextureMode) => void;

  private map: MapLibreMap | null = null;
  private program: WebGLProgram | null = null;
  private vao: WebGLVertexArrayObject | null = null;
  private buf: WebGLBuffer | null = null;
  private tex: { conn: WebGLTexture; elev: WebGLTexture } | null = null;
  private count = 0;
  private uniforms = new Map<string, WebGLUniformLocation | null>();
  private field: RasterField | null = null;
  private dirty = false;
  private forceMode: TextureMode | null;
  private connRange: [number, number] = [0, 1];
  private elevRange: [number, number] = [0, 1];
  private params: WaterParams = { ...(NO_WATER as WaterParams), portLat: 0, opacity: 0.8 };

  constructor(forceMode: TextureMode | null = null) {
    this.forceMode = forceMode;
  }

  setField(field: RasterField): void {
    this.field = field;
    this.dirty = true;
    this.map?.triggerRepaint();
  }

  setParams(p: Partial<WaterParams>): void {
    this.params = { ...this.params, ...p };
    this.map?.triggerRepaint();
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.bindAttribLocation(prog, 0, 'a_merc');
    gl.bindAttribLocation(prog, 1, 'a_uv');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`Error al enlazar: ${gl.getProgramInfoLog(prog) ?? ''}`);
    this.program = prog;
    this.vao = gl.createVertexArray();
    this.buf = gl.createBuffer();
    if (this.field) this.dirty = true;
  }

  onRemove(_map: MapLibreMap, gl: WebGL2RenderingContext): void {
    if (this.program) gl.deleteProgram(this.program);
    if (this.buf) gl.deleteBuffer(this.buf);
    if (this.vao) gl.deleteVertexArray(this.vao);
    if (this.tex) {
      gl.deleteTexture(this.tex.conn);
      gl.deleteTexture(this.tex.elev);
    }
    this.program = null;
    this.tex = null;
    this.map = null;
  }

  private loc(gl: WebGL2RenderingContext, name: string): WebGLUniformLocation | null {
    if (!this.uniforms.has(name) && this.program) this.uniforms.set(name, gl.getUniformLocation(this.program, name));
    return this.uniforms.get(name) ?? null;
  }

  private makeTexture(gl: WebGL2RenderingContext, mode: TextureMode, data: Float32Array | Uint8Array, w: number, h: number): WebGLTexture | null {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    // Sin filtrado lineal: R32F no es filtrable sin extensión y, además, cada celda del DEM es un dato (no se suaviza).
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    while (gl.getError() !== gl.NO_ERROR) {
      /* limpiar errores previos */
    }
    if (mode === 'float') gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, w, h, 0, gl.RED, gl.FLOAT, data as Float32Array);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data as Uint8Array);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    if (gl.getError() !== gl.NO_ERROR) {
      gl.deleteTexture(t);
      return null;
    }
    return t;
  }

  private upload(gl: WebGL2RenderingContext): void {
    const f = this.field;
    if (!f) return;
    if (this.tex) {
      gl.deleteTexture(this.tex.conn);
      gl.deleteTexture(this.tex.elev);
      this.tex = null;
    }
    const tryMode = (mode: TextureMode) => {
      if (mode === 'float') {
        const conn = this.makeTexture(gl, 'float', f.connect, f.width, f.height);
        const elev = conn && this.makeTexture(gl, 'float', f.elevation, f.width, f.height);
        return conn && elev ? { conn, elev } : null;
      }
      const cr = rangeOf(f.connect, f.nodata);
      const er = rangeOf(f.elevation, f.nodata);
      this.connRange = cr;
      this.elevRange = er;
      const conn = this.makeTexture(gl, 'rgba8', encodeFieldRgba(f.connect, f.nodata, cr), f.width, f.height);
      const elev = conn && this.makeTexture(gl, 'rgba8', encodeFieldRgba(f.elevation, f.nodata, er), f.width, f.height);
      return conn && elev ? { conn, elev } : null;
    };
    const order: TextureMode[] = this.forceMode === 'rgba8' ? ['rgba8'] : ['float', 'rgba8'];
    for (const mode of order) {
      const t = tryMode(mode);
      if (t) {
        this.tex = t;
        this.textureMode = mode;
        this.onTextureMode?.(mode);
        break;
      }
    }
    this.uploadMesh(gl);
    this.dirty = false;
  }

  private uploadMesh(gl: WebGL2RenderingContext): void {
    const f = this.field;
    if (!f || !this.buf || !this.vao) return;
    const [w, s, e, n] = f.bbox;
    const verts: number[] = [];
    for (let i = 0; i <= MESH_ROWS; i++) {
      const t = i / MESH_ROWS;
      const lat = n - t * (n - s);
      const l = MercatorCoordinate.fromLngLat({ lng: w, lat });
      const r = MercatorCoordinate.fromLngLat({ lng: e, lat });
      verts.push(l.x, l.y, 0, t, r.x, r.y, 1, t);
    }
    this.count = (MESH_ROWS + 1) * 2;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
    gl.bindVertexArray(null);
  }

  render(gl: WebGL2RenderingContext, args: CustomRenderMethodInput): void {
    if (!this.program || !this.field) return;
    if (this.dirty || !this.tex) this.upload(gl);
    if (!this.tex) return;
    const f = this.field;
    const p = this.params;
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.conn);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, this.tex.elev);
    gl.uniform1i(this.loc(gl, 'u_conn'), 5);
    gl.uniform1i(this.loc(gl, 'u_elev'), 6);
    gl.uniform1i(this.loc(gl, 'u_enc'), this.textureMode === 'float' ? 0 : 1);
    gl.uniform2f(this.loc(gl, 'u_connRange'), this.connRange[0], this.connRange[1]);
    gl.uniform2f(this.loc(gl, 'u_elevRange'), this.elevRange[0], this.elevRange[1]);
    gl.uniformMatrix4fv(this.loc(gl, 'u_matrix'), false, new Float32Array(args.defaultProjectionData.mainMatrix));
    gl.uniform1f(this.loc(gl, 'u_cen0'), p.central0);
    gl.uniform1f(this.loc(gl, 'u_sMid'), p.sMid);
    gl.uniform1f(this.loc(gl, 'u_worst0'), p.worst0);
    gl.uniform1f(this.loc(gl, 'u_sMin'), p.slopeMin);
    gl.uniform1f(this.loc(gl, 'u_sMax'), p.slopeMax);
    gl.uniform1f(this.loc(gl, 'u_today0'), p.today0);
    gl.uniform2f(this.loc(gl, 'u_texel'), 1 / f.width, 1 / f.height);
    gl.uniform1f(this.loc(gl, 'u_portLat'), p.portLat);
    gl.uniform1f(this.loc(gl, 'u_north'), f.bbox[3]);
    gl.uniform1f(this.loc(gl, 'u_south'), f.bbox[1]);
    gl.uniform1f(this.loc(gl, 'u_opacity'), p.opacity);
    gl.uniform1i(this.loc(gl, 'u_depth'), p.depth ? 1 : 0);
    gl.uniform1i(this.loc(gl, 'u_showWorst'), p.showWorst ? 1 : 0);
    gl.uniform1i(this.loc(gl, 'u_showToday'), p.showToday ? 1 : 0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.count);
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }
}

function rangeOf(values: Float32Array, nodata: number): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i] as number;
    if (v === nodata || Number.isNaN(v)) continue;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return Number.isFinite(lo) ? [lo, hi > lo ? hi : lo + 1] : [0, 1];
}

function encodeFieldRgba(values: Float32Array, nodata: number, r: [number, number]): Uint8Array {
  return encodeRgba8(values, nodata, r[0], r[1]);
}
