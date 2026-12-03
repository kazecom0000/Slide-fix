export type Point = { x: number; y: number };
export type Quad = [Point, Point, Point, Point];
export type Aspect = 'auto' | '16:9' | '4:3' | 'custom';
export type Format = 'png' | 'jpeg' | 'webp';
export type Settings = {
  aspect: Aspect; ratioW: number; ratioH: number; angle: number;
  brightness: number; contrast: number; sharpness: number; denoise: boolean;
};
export const defaults: Settings = {
  aspect: 'auto', ratioW: 16, ratioH: 9, angle: 0,
  brightness: 0, contrast: 0, sharpness: 20, denoise: true,
};
export const fullQuad: Quad = [
  { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 },
];
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
export const distance = (a: Point, b: Point) => Math.hypot(a.x-b.x, a.y-b.y);
export function area(q: Point[]) {
  return Math.abs(q.reduce((sum, p, i) => {
    const next = q[(i+1) % q.length];
    return sum + p.x*next.y - p.y*next.x;
  }, 0)) / 2;
}
export function validQuad(q: Point[]): q is Quad {
  return q.length === 4 && q.every((p, i) => {
    const b = q[(i+1)%4], c = q[(i+2)%4];
    return Number.isFinite(p.x+p.y) && (b.x-p.x)*(c.y-b.y)-(b.y-p.y)*(c.x-b.x) > 0.00001;
  }) && area(q) > 0.0004;
}
export function orderQuad(points: Point[]): Quad {
  const center = points.reduce((p, a) => ({ x: p.x+a.x/4, y: p.y+a.y/4 }), {x:0,y:0});
  const sorted = [...points].sort((a,b) =>
    Math.atan2(a.y-center.y,a.x-center.x)-Math.atan2(b.y-center.y,b.x-center.x));
  const first = sorted.reduce((best,p,i) => p.x+p.y < sorted[best].x+sorted[best].y ? i : best, 0);
  return [...sorted.slice(first), ...sorted.slice(0,first)] as Quad;
}
export function fitSize(width: number, height: number, edge: number, megapixels: number) {
  const scale = Math.min(1, edge / Math.max(width,height), Math.sqrt(megapixels*1e6 / (width*height)));
  return { width: Math.max(1, Math.round(width*scale)), height: Math.max(1, Math.round(height*scale)) };
}
export function outputSize(q: Quad, w: number, h: number, settings: Settings) {
  const [a,b,c,d] = q.map(p => ({ x:p.x*w, y:p.y*h }));
  const width = Math.max(distance(a,b),distance(c,d));
  const height = Math.max(distance(a,d),distance(b,c));
  const measured = width/height;
  const match = [16/9,4/3,16/10].sort((x,y) => Math.abs(Math.log(x/measured))-Math.abs(Math.log(y/measured)))[0];
  const auto = Math.abs(Math.log(match/measured)) < 0.11 ? match : measured;
  const custom = clamp(settings.ratioW || 1,1,100)/clamp(settings.ratioH || 1,1,100);
  const ratio = { auto, '16:9': 16/9, '4:3': 4/3, custom }[settings.aspect];
  return fitSize(Math.max(width,height*ratio), Math.max(height,width/ratio), 4096, 12);
}
export type Job = {
  file: File; operation: 'detect' | 'render'; settings: Settings; quad?: Quad;
  format?: Format; quality?: number; full?: boolean;
};
export type JobResult = {
  image: Blob; original?: Blob; quad: Quad; settings: Settings;
  width: number; height: number; confidence: number; found: boolean;
};
export type WorkerMessage =
  | { type: 'progress'; value: number }
  | { type: 'result'; result: JobResult }
  | { type: 'error'; message: string };

