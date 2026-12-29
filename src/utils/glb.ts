/**
 * glb.ts — leitor mínimo de GLB (glTF binário) para as malhas geradas por tools/convert_*.py:
 * 1 malha, 1 primitiva, atributos POSITION / NORMAL / TEXCOORD_0 / COLOR_0 sem "stride",
 * índices uint16 ou uint32 e (opcional) uma textura baseColor embutida (JPEG/PNG).
 */

export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array | null;
  /** RGBA normalizado (0..255), 4 bytes por vértice. */
  colors: Uint8Array | null;
  indices: Uint16Array | Uint32Array;
  min: [number, number, number];
  max: [number, number, number];
  image: ImageBitmap | null;
  doubleSided: boolean;
}

interface Accessor {
  bufferView: number;
  componentType: number;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
}
interface BufferView {
  byteOffset?: number;
  byteLength: number;
}
interface GltfJson {
  accessors: Accessor[];
  bufferViews: BufferView[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number; material?: number }[] }[];
  materials?: { doubleSided?: boolean }[];
  images?: { bufferView: number; mimeType: string }[];
}

const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export async function parseGlb(buffer: ArrayBuffer): Promise<MeshData> {
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Arquivo não é um GLB');
  let offset = 12;
  let json: GltfJson | null = null;
  let bin: ArrayBuffer | null = null;
  while (offset < buffer.byteLength) {
    const len = dv.getUint32(offset, true);
    const type = dv.getUint32(offset + 4, true);
    const start = offset + 8;
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, start, len))) as GltfJson;
    else if (type === 0x004e4942) bin = buffer.slice(start, start + len);
    offset = start + len;
  }
  if (!json || !bin) throw new Error('GLB incompleto');
  const g = json;
  const blob = bin;

  const view = (ai: number) => {
    const a = g.accessors[ai];
    const bv = g.bufferViews[a.bufferView];
    return { a, start: bv.byteOffset ?? 0, n: a.count * COMPONENTS[a.type] };
  };
  const floats = (ai: number): Float32Array => {
    const { start, n } = view(ai);
    return new Float32Array(blob.slice(start, start + n * 4));
  };

  const prim = g.meshes[0].primitives[0];
  const attrs = prim.attributes;
  const positions = floats(attrs.POSITION);
  const normals = floats(attrs.NORMAL);
  const uvs = attrs.TEXCOORD_0 !== undefined ? floats(attrs.TEXCOORD_0) : null;
  let colors: Uint8Array | null = null;
  if (attrs.COLOR_0 !== undefined) {
    const { start, n } = view(attrs.COLOR_0);
    colors = new Uint8Array(blob.slice(start, start + n));
  }
  const ia = view(prim.indices);
  const indices =
    ia.a.componentType === 5125
      ? new Uint32Array(blob.slice(ia.start, ia.start + ia.n * 4))
      : new Uint16Array(blob.slice(ia.start, ia.start + ia.n * 2));

  const pa = g.accessors[attrs.POSITION];
  const min = (pa.min ?? [0, 0, 0]) as [number, number, number];
  const max = (pa.max ?? [0, 0, 0]) as [number, number, number];

  let image: ImageBitmap | null = null;
  if (g.images && g.images.length) {
    const im = g.images[0];
    const bv = g.bufferViews[im.bufferView];
    const s = bv.byteOffset ?? 0;
    const bytes = blob.slice(s, s + bv.byteLength);
    image = await createImageBitmap(new Blob([bytes], { type: im.mimeType }), {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
  }
  const doubleSided = !!(g.materials && g.materials[0] && g.materials[0].doubleSided);
  return { positions, normals, uvs, colors, indices, min, max, image, doubleSided };
}

const cache = new Map<string, Promise<MeshData>>();

/** Baixa e interpreta um GLB (com cache — trocar de tela e voltar não baixa de novo). */
export function loadGlb(url: string, post?: (d: MeshData) => void): Promise<MeshData> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`Falha ao baixar ${url} (${r.status})`);
        return r.arrayBuffer();
      })
      .then(parseGlb)
      .then((d) => {
        if (post) post(d);
        return d;
      });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}
