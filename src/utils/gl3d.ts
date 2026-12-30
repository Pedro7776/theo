/**
 * gl3d.ts — renderizador WebGL2 mínimo (sem bibliotecas): malhas com cor por vértice ou textura,
 * chão com grade, sombras em "blob" e sprites 2D (o cachorro) em billboard.
 */
import type { MeshData } from './glb';

export type Mat4 = Float32Array;
export type Vec3 = [number, number, number];

/* ------------------------------ matemática ------------------------------ */

export const mat4 = {
  identity(): Mat4 {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  },
  multiply(a: Mat4, b: Mat4): Mat4 {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    }
    return o;
  },
  perspective(fovY: number, aspect: number, near: number, far: number): Mat4 {
    const f = 1 / Math.tan(fovY / 2);
    const m = new Float32Array(16);
    m[0] = f / aspect;
    m[5] = f;
    m[10] = (far + near) / (near - far);
    m[11] = -1;
    m[14] = (2 * far * near) / (near - far);
    return m;
  },
  lookAt(eye: Vec3, target: Vec3, up: Vec3 = [0, 1, 0]): Mat4 {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    const zl = Math.hypot(zx, zy, zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    const xl = Math.hypot(xx, xy, xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    const m = new Float32Array(16);
    m[0] = xx; m[1] = yx; m[2] = zx;
    m[4] = xy; m[5] = yy; m[6] = zy;
    m[8] = xz; m[9] = yz; m[10] = zz;
    m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    m[15] = 1;
    return m;
  },
  /** T * Ry * S * T(-pivot) */
  compose(pos: Vec3, rotY: number, scale: Vec3, pivot: Vec3 = [0, 0, 0]): Mat4 {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const m = new Float32Array(16);
    m[0] = c * scale[0]; m[2] = -s * scale[0];
    m[5] = scale[1];
    m[8] = s * scale[2]; m[10] = c * scale[2];
    m[15] = 1;
    // translação = pos - R*S*pivot
    const px = pivot[0], py = pivot[1], pz = pivot[2];
    m[12] = pos[0] - (m[0] * px + m[4] * py + m[8] * pz);
    m[13] = pos[1] - (m[1] * px + m[5] * py + m[9] * pz);
    m[14] = pos[2] - (m[2] * px + m[6] * py + m[10] * pz);
    return m;
  },
};

/** Projeta um ponto do mundo para pixels CSS do canvas. Retorna null se estiver atrás da câmera. */
export function project(vp: Mat4, p: Vec3, cssW: number, cssH: number): { x: number; y: number } | null {
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
  const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
  const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  if (w <= 0.0001) return null;
  return { x: (x / w * 0.5 + 0.5) * cssW, y: (1 - (y / w * 0.5 + 0.5)) * cssH };
}

/* -------------------------------- shaders -------------------------------- */

const VS = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUv;
layout(location=3) in vec4 aColor;
uniform mat4 uVP;
uniform mat4 uModel;
uniform int uMode;
out vec3 vN;
out vec3 vW;
out vec2 vUv;
out vec4 vC;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vW = w.xyz;
  vN = mat3(uModel) * aNormal;
  vUv = aUv;
  vC = aColor;
  gl_Position = uVP * w;
  if (uMode == 6) { gl_Position = vec4(aPos.xy, 0.9999, 1.0); vUv = aPos.xy * 0.5 + 0.5; }
}`;

const FS = `#version 300 es
precision highp float;
precision highp int;
in vec3 vN;
in vec3 vW;
in vec2 vUv;
in vec4 vC;
uniform sampler2D uTex;
uniform int uMode;      // 0 cor por vértice, 1 textura, 2 sprite, 3 sombra, 4 chão
uniform vec3 uCam;
uniform vec3 uFog;
uniform float uFogK;
uniform float uBright;
uniform vec3 uGroundBase;
uniform vec3 uGroundLine;
uniform float uCell;
uniform vec3 uSkyTop;
uniform vec3 uSkyBot;
uniform vec3 uSun;
out vec4 outColor;

vec3 toLin(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toSrgb(vec3 c) { return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2)); }

void main() {
  float dist = length(vW - uCam);
  float fog = 1.0 - exp(-dist * uFogK);

  if (uMode == 3) {
    float a = smoothstep(1.0, 0.0, length(vUv * 2.0 - 1.0)) * 0.5;
    outColor = vec4(0.0, 0.0, 0.0, a);
    return;
  }
  if (uMode == 6) {
    float t = clamp(vUv.y, 0.0, 1.0);
    vec3 col = mix(uSkyBot, uSkyTop, pow(t, 0.7));
    float sun = smoothstep(0.17, 0.0, length((vUv - vec2(uSun.x, uSun.y)) * vec2(1.0, 1.4)));
    col += vec3(1.0, 0.75, 0.45) * sun * uSun.z;
    outColor = vec4(toSrgb(col), 1.0);
    return;
  }
  if (uMode == 4) {
    vec2 g = vW.xz / uCell;
    vec2 gw = fwidth(g);
    vec2 l = abs(fract(g - 0.5) - 0.5) / max(gw, vec2(0.0001));
    float line = 1.0 - min(min(l.x, l.y), 1.0);
    vec3 col = mix(uGroundBase, uGroundLine, line * 0.55);
    float rad = length(vW.xz - uCam.xz);
    col = mix(col, uFog, clamp(fog + rad * 0.004, 0.0, 1.0));
    outColor = vec4(toSrgb(col), 1.0);
    return;
  }
  if (uMode == 2) {
    vec4 t = texture(uTex, vUv);
    if (t.a < 0.04) discard;
    vec3 rgb = t.rgb * uBright;
    rgb = mix(rgb, uFog * t.a, fog * 0.6);
    outColor = vec4(rgb, t.a);
    return;
  }

  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCam - vW);
  vec3 albedo = uMode == 1 ? toLin(texture(uTex, vUv).rgb) * vC.rgb : (uMode == 5 ? toLin(vC.rgb) : vC.rgb);
  vec3 L = normalize(vec3(0.45, 0.8, 0.6));
  float diff = max(dot(N, L), 0.0);
  float back = max(dot(N, -L), 0.0) * 0.25;
  vec3 hemi = mix(vec3(0.16, 0.14, 0.18), vec3(0.55, 0.6, 0.78), N.y * 0.5 + 0.5);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.35;
  vec3 col = albedo * (hemi + diff * vec3(1.0, 0.94, 0.86) * 1.05 + back * vec3(0.4, 0.5, 0.9)) + rim * vec3(0.45, 0.6, 1.0);
  col = mix(col, uFog, fog);
  outColor = vec4(toSrgb(col * uBright), 1.0);
}`;

/* ------------------------------- renderizador ------------------------------ */

export interface GpuMesh {
  vao: WebGLVertexArrayObject;
  /** buffers de posição e normal (só quando a malha é dinâmica). */
  posBuf?: WebGLBuffer;
  nrmBuf?: WebGLBuffer;
  count: number;
  indexType: number;
  doubleSided: boolean;
  hasUv: boolean;
  buffers: WebGLBuffer[];
}

export class Renderer3D {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement;
  private prog: WebGLProgram;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private quad: GpuMesh;
  private ground: GpuMesh;
  private sky: GpuMesh;
  private textures: WebGLTexture[] = [];
  private meshes: GpuMesh[] = [];
  lost = false;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 indisponível');
    this.gl = gl;
    this.canvas = canvas;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    this.prog = this.link(VS, FS);
    for (const n of ['uVP', 'uModel', 'uTex', 'uMode', 'uCam', 'uFog', 'uFogK', 'uBright', 'uGroundBase', 'uGroundLine', 'uCell', 'uSkyTop', 'uSkyBot', 'uSun']) {
      this.u[n] = gl.getUniformLocation(this.prog, n);
    }
    // quad vertical (sprites): base em y=0, centro em x=0, uv com v=0 no topo
    this.quad = this.makeRaw(
      [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0],
      [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
      [0, 1, 1, 1, 1, 0, 0, 0],
      [0, 1, 2, 0, 2, 3],
    );
    this.sky = this.makeRaw([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3]);
    // quad horizontal (chão e sombras)
    this.ground = this.makeRaw(
      [-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5],
      [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
      [0, 1, 1, 1, 1, 0, 0, 0],
      [0, 1, 2, 0, 2, 3],
    );
  }

  private link(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const mk = (type: number, src: string) => {
      const s = gl.createShader(type);
      if (!s) throw new Error('shader');
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
      return s;
    };
    const p = gl.createProgram();
    if (!p) throw new Error('program');
    gl.attachShader(p, mk(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error');
    return p;
  }

  private makeRaw(pos: number[], nrm: number[], uv: number[], idx: number[]): GpuMesh {
    return this.createMesh({
      positions: new Float32Array(pos),
      normals: new Float32Array(nrm),
      uvs: new Float32Array(uv),
      colors: null,
      indices: new Uint16Array(idx),
      min: [0, 0, 0],
      max: [0, 0, 0],
      image: null,
      doubleSided: true,
    });
  }

  createMesh(d: MeshData, dynamic = false): GpuMesh {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    if (!vao) throw new Error('vao');
    gl.bindVertexArray(vao);
    const buffers: WebGLBuffer[] = [];
    const attr = (loc: number, data: ArrayBufferView, size: number, type: number, normalized: boolean, dyn = false) => {
      const b = gl.createBuffer();
      if (!b) throw new Error('buffer');
      buffers.push(b);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, normalized, 0, 0);
    };
    attr(0, d.positions, 3, gl.FLOAT, false, dynamic);
    const posBuf = buffers[0];
    attr(1, d.normals, 3, gl.FLOAT, false, dynamic);
    const nrmBuf = buffers[1];
    if (d.uvs) attr(2, d.uvs, 2, gl.FLOAT, false);
    else gl.vertexAttrib2f(2, 0, 0);
    if (d.colors) attr(3, d.colors, 4, gl.UNSIGNED_BYTE, true);
    else gl.vertexAttrib4f(3, 0.7, 0.7, 0.75, 1);
    const ib = gl.createBuffer();
    if (!ib) throw new Error('ibuffer');
    buffers.push(ib);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    const mesh: GpuMesh = {
      vao,
      count: d.indices.length,
      indexType: d.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
      doubleSided: d.doubleSided,
      hasUv: !!d.uvs,
      buffers,
      posBuf: dynamic ? posBuf : undefined,
      nrmBuf: dynamic ? nrmBuf : undefined,
    };
    this.meshes.push(mesh);
    return mesh;
  }

  /** Reenvia posições/normais de uma malha dinâmica. */
  updateMesh(mesh: GpuMesh, positions: Float32Array, normals: Float32Array): void {
    const gl = this.gl;
    if (!mesh.posBuf || !mesh.nrmBuf) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, positions);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.nrmBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, normals);
  }

  createTexture(src: TexImageSource, premultiply: boolean, repeat = false): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture();
    if (!t) throw new Error('texture');
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    this.textures.push(t);
    return t;
  }

  /** Ajusta o tamanho do backing store ao tamanho CSS (retorna o tamanho CSS). */
  resize(maxDpr = 2): { w: number; h: number } {
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    return { w, h };
  }

  begin(vp: Mat4, cam: Vec3, fog: Vec3, fogK: number): void {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(fog[0] ** (1 / 2.2), fog[1] ** (1 / 2.2), fog[2] ** (1 / 2.2), 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(this.u.uVP, false, vp);
    gl.uniform3f(this.u.uCam, cam[0], cam[1], cam[2]);
    gl.uniform3f(this.u.uFog, fog[0], fog[1], fog[2]);
    gl.uniform1f(this.u.uFogK, fogK);
    gl.uniform1f(this.u.uBright, 1);
    gl.uniform1i(this.u.uTex, 0);
    gl.uniform3f(this.u.uGroundBase, 0.1, 0.11, 0.16);
    gl.uniform3f(this.u.uGroundLine, 0.32, 0.38, 0.62);
    gl.uniform1f(this.u.uCell, 2);
  }

  setGround(base: Vec3, line: Vec3, cell: number): void {
    const gl = this.gl;
    gl.uniform3f(this.u.uGroundBase, base[0], base[1], base[2]);
    gl.uniform3f(this.u.uGroundLine, line[0], line[1], line[2]);
    gl.uniform1f(this.u.uCell, cell);
  }

  /** Céu em degradê (desenhado primeiro, no fundo). sun = [x, y (0..1 na tela), força]. */
  drawSky(top: Vec3, bottom: Vec3, sun: Vec3): void {
    const gl = this.gl;
    gl.uniform3f(this.u.uSkyTop, top[0], top[1], top[2]);
    gl.uniform3f(this.u.uSkyBot, bottom[0], bottom[1], bottom[2]);
    gl.uniform3f(this.u.uSun, sun[0], sun[1], sun[2]);
    gl.disable(gl.BLEND);
    gl.depthMask(false);
    this.draw(this.sky, mat4.identity(), 6, null, false);
    gl.depthMask(true);
  }

  private draw(mesh: GpuMesh, model: Mat4, mode: number, tex: WebGLTexture | null, cull: boolean): void {
    const gl = this.gl;
    gl.uniformMatrix4fv(this.u.uModel, false, model);
    gl.uniform1i(this.u.uMode, mode);
    if (tex) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
    }
    if (cull) gl.enable(gl.CULL_FACE);
    else gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(mesh.vao);
    gl.drawElements(gl.TRIANGLES, mesh.count, mesh.indexType, 0);
  }

  drawModel(mesh: GpuMesh, model: Mat4, tex: WebGLTexture | null, bright = 1, srgbColors = false): void {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.uniform1f(this.u.uBright, bright);
    this.draw(mesh, model, tex ? 1 : srgbColors ? 5 : 0, tex, !mesh.doubleSided);
    gl.uniform1f(this.u.uBright, 1);
  }

  drawFloor(size: number): void {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    this.draw(this.ground, mat4.compose([0, 0, 0], 0, [size, 1, size]), 4, null, false);
  }

  drawShadow(x: number, z: number, radius: number, y = 0.02): void {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    this.draw(this.ground, mat4.compose([x, y, z], 0, [radius * 2, 1, radius * 2]), 3, null, false);
    gl.depthMask(true);
  }

  /** Sprite em billboard cilíndrico (gira só em Y para olhar para a câmera). */
  drawSprite(tex: WebGLTexture, pos: Vec3, w: number, h: number, faceYaw: number, flip: boolean, squash = 1, bright = 1, additive = false): void {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(!additive);
    gl.uniform1f(this.u.uBright, bright);
    const m = mat4.compose(pos, faceYaw, [flip ? -w : w, h * squash, 1]);
    this.draw(this.quad, m, 2, tex, false);
    gl.uniform1f(this.u.uBright, 1);
  }

  dispose(): void {
    const gl = this.gl;
    this.meshes.forEach((m) => {
      m.buffers.forEach((b) => gl.deleteBuffer(b));
      gl.deleteVertexArray(m.vao);
    });
    this.textures.forEach((t) => gl.deleteTexture(t));
    gl.deleteProgram(this.prog);
    this.meshes = [];
    this.textures = [];
  }
}
