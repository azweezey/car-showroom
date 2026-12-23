// Canvas-texture panels: "glass" dark panels with large readable text (ReRoom-MR / Uniphony idea).
import * as THREE from 'three';

export interface Btn { id: string; label: string; x: number; y: number; w: number; h: number; active?: boolean; disabled?: boolean; accent?: boolean; }
export interface TextLine { text: string; x: number; y: number; size?: number; color?: string; align?: CanvasTextAlign; bold?: boolean; }

export class Panel {
  readonly mesh: THREE.Mesh;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  buttons: Btn[] = [];
  hover: string | null = null;
  pxPerM: number;

  constructor(public wM: number, public hM: number, pxPerM = 640) {
    this.pxPerM = pxPerM;
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round(wM * pxPerM);
    this.canvas.height = Math.round(hM * pxPerM);
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, toneMapped: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(wM, hM), mat);
  }

  clear(bg = 'rgba(14,16,22,0.88)') {
    const { ctx, canvas } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(0, 0, canvas.width, canvas.height, 28);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  text(t: TextLine) {
    const { ctx } = this, s = this.pxPerM;
    ctx.font = `${t.bold ? '700' : '500'} ${Math.round((t.size ?? 0.07) * s)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    ctx.fillStyle = t.color ?? '#f2f4f8';
    ctx.textAlign = t.align ?? 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.text, t.x * s, t.y * s);
  }

  // buttons are in metres from the panel's top-left
  drawButtons(buttons: Btn[]) {
    this.buttons = buttons;
    const { ctx } = this, s = this.pxPerM;
    for (const b of buttons) {
      const hov = this.hover === b.id;
      ctx.fillStyle = b.disabled ? 'rgba(255,255,255,0.06)' : b.active ? '#2fbf71' : b.accent ? '#e8b23a' : hov ? 'rgba(255,255,255,0.30)' : 'rgba(255,255,255,0.14)';
      ctx.beginPath();
      ctx.roundRect(b.x * s, b.y * s, b.w * s, b.h * s, 16);
      ctx.fill();
      if (hov) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.stroke(); }
      ctx.fillStyle = b.disabled ? 'rgba(255,255,255,0.35)' : b.accent ? '#1a1406' : '#ffffff';
      ctx.font = `600 ${Math.round(Math.min(b.h * 0.42, 0.075) * s)}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.label, (b.x + b.w / 2) * s, (b.y + b.h / 2) * s + 1);
    }
    this.texture.needsUpdate = true;
  }

  // uv from a raycast -> button id
  hit(uv: THREE.Vector2): Btn | null {
    const x = uv.x * this.wM, y = (1 - uv.y) * this.hM;
    for (const b of this.buttons) if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b.disabled ? null : b;
    return null;
  }

  setHover(id: string | null) { this.hover = id; }
}
