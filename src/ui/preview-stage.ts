import { CARD_ASPECT, CARD_PAD, cardBack } from '@/art/card';
import { skyTheme, SKY_THEMES, type CrossEffect } from '@/art/cosmetics';
import { Starfield } from '@/game/starfield';
import { dpr } from './dom';

const SUIT_COLORS = ['#f6c25b', '#8fd0ff', '#c39bff', '#ff7f62'];

function sparklePath(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, n = 4, waist = 0.26, rot = 0): void {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2 + rot;
    const b = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2 + rot;
    const m = (a + b) / 2;
    if (i === 0) ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    ctx.quadraticCurveTo(x + Math.cos(m) * r * waist, y + Math.sin(m) * r * waist, x + Math.cos(b) * r, y + Math.sin(b) * r);
  }
  ctx.closePath();
}

/**
 * Миниатюра Вспышки Креста на canvas (MN.6): ночная сетка поля, два перекрещивающихся
 * световых луча, кольцо ударной волны и звёздное ядро в цветах эффекта.
 */
export function drawCrossSwatchCanvas(fx: CrossEffect, w = 50, h = 70, scale = dpr()): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext('2d')!;
  ctx.scale(scale, scale);

  ctx.fillStyle = '#090a22';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = 'rgba(195,155,255,0.14)';
  ctx.lineWidth = 0.7;
  for (let i = 1; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo((w / 3) * i, 5);
    ctx.lineTo((w / 3) * i, h - 5);
    ctx.moveTo(5, (h / 3) * i);
    ctx.lineTo(w - 5, (h / 3) * i);
    ctx.stroke();
  }

  const cx = w / 2;
  const cy = h / 2;
  const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, Math.min(w, h) * 0.48);
  g.addColorStop(0, `${fx.primary}aa`);
  g.addColorStop(0.5, `${fx.secondary}44`);
  g.addColorStop(1, 'transparent');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const gh = ctx.createLinearGradient(4, cy, w - 4, cy);
  gh.addColorStop(0, 'transparent');
  gh.addColorStop(0.5, fx.primary);
  gh.addColorStop(1, 'transparent');
  ctx.fillStyle = gh;
  ctx.fillRect(4, cy - 2, w - 8, 4);

  const gv = ctx.createLinearGradient(cx, 6, cx, h - 6);
  gv.addColorStop(0, 'transparent');
  gv.addColorStop(0.5, fx.secondary);
  gv.addColorStop(1, 'transparent');
  ctx.fillStyle = gv;
  ctx.fillRect(cx - 2, 6, 4, h - 12);

  ctx.strokeStyle = `${fx.primary}99`;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.min(w, h) * 0.28, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  sparklePath(ctx, cx, cy, Math.min(w, h) * 0.15, 4, 0.26);
  ctx.fill();
  return c;
}

interface Spark {
  ang: number;
  dist: number;
  size: number;
  pick: 0 | 1 | 2;
}

function makeSparks(): Spark[] {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  return Array.from({ length: 28 }, (_, i) => ({
    ang: (i / 28) * Math.PI * 2 + (rnd() - 0.5) * 0.25,
    dist: 0.22 + rnd() * 0.42,
    size: 1.5 + rnd() * 2.5,
    pick: (i % 3) as 0 | 1 | 2,
  }));
}

/**
 * Живая витрина внешнего вида: настоящее небо выбранной темы (с её созвездиями и
 * эффектом), веер из трёх карт с выбранной рубашкой ИЛИ живое мини-поле 4×4 с
 * космической Вспышкой Креста ×2 (MN.6). `destroy()` останавливает цикл.
 */
export class PreviewStage {
  readonly el: HTMLCanvasElement;
  private readonly sky = new Starfield();
  private back = 'classic';
  /** Прежняя рубашка — до середины переворота карт. */
  private prevBack = 'classic';
  private flipT = 1;
  /** Если задано — вместо веера карт показываем мини-поле 4×4 с Вспышкой Креста ×2. */
  private crossFx: CrossEffect | null = null;
  private crossT = 1;
  private readonly sparks = makeSparks();
  /** Сколько снизу занимает подпись поверх сцены: веер/поле встаёт по центру неба над ней. */
  bottomInset = 0;
  private raf = 0;
  private last = 0;
  private time = 0;
  private w = 0;
  private h = 0;
  private scale = 1;
  private readonly ro: ResizeObserver;

  constructor(
    private readonly opts: { cards?: number; reduceMotion?: boolean } = {},
  ) {
    this.el = document.createElement('canvas');
    this.el.className = 'preview-stage';
    this.el.setAttribute('aria-hidden', 'true');
    if (import.meta.env.DEV) (this.el as unknown as { stage: PreviewStage }).stage = this;
    // Примерка: небо сменяется за треть секунды, а не за две, как между созвездиями
    this.sky.fadeRate = 3;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.el);
    this.raf = requestAnimationFrame(this.frame);
  }

  setSky(id: string): void {
    this.sky.setTheme(id, skyTheme(id).palette, SKY_THEMES.findIndex((t) => t.id === id));
  }

  setBack(id: string): void {
    if (id === this.back) return;
    this.prevBack = this.back;
    this.back = id;
    this.flipT = this.opts.reduceMotion || !this.w ? 1 : 0;
  }

  setCrossEffect(fx: CrossEffect | null): void {
    const changed = fx?.id !== this.crossFx?.id;
    this.crossFx = fx;
    if (fx && changed) this.replayCross();
  }

  replayCross(): void {
    this.crossT = this.opts.reduceMotion ? 0.52 : 0.14;
  }

  /** Точные экранные координаты центра Креста ×2 и границ его двух линий для WebGL2-удара. */
  crossGeometry(): { x: number; y: number; left: number; right: number; top: number; bottom: number; radius: number } | null {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const avail = Math.max(100, r.height - Math.max(44, this.bottomInset));
    const cellH = Math.min(avail / 4.5, (r.width - 32) / 5.2);
    const cellW = cellH * 0.74;
    const gap = Math.max(3, cellW * 0.14);
    const gridW = cellW * 4 + gap * 3;
    const gridH = cellH * 4 + gap * 3;
    const gx0 = (r.width - gridW) / 2;
    const gy0 = Math.max(8, (avail - gridH) / 2 + 2);
    const ix = r.left + gx0 + (cellW + gap) + cellW / 2;
    const iy = r.top + gy0 + (cellH + gap) + cellH / 2;
    return {
      x: ix,
      y: iy,
      left: r.left + gx0,
      right: r.left + gx0 + gridW,
      top: r.top + gy0,
      bottom: r.top + gy0 + gridH,
      radius: Math.min(gridW, gridH) * 0.55,
    };
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
  }

  private resize(): void {
    const r = this.el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    this.w = r.width;
    this.h = r.height;
    this.scale = dpr();
    this.el.width = Math.round(r.width * this.scale);
    this.el.height = Math.round(r.height * this.scale);
    this.sky.resize(r.width, r.height, this.scale);
  }

  private frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    if (!this.w || !this.el.isConnected) return;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    const still = !!this.opts.reduceMotion;
    this.time += still ? 0 : dt;
    this.flipT = Math.min(1, this.flipT + dt / 0.5);
    if (this.crossFx && !still) {
      this.crossT += dt / 1.15;
      if (this.crossT >= 2.25) this.crossT = 0;
    }
    this.sky.update(still ? 0 : dt);
    const ctx = this.el.getContext('2d')!;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.sky.draw(ctx, this.time);
    if (this.crossFx) this.drawCrossPreview(ctx, this.crossFx, still);
    else this.drawCards(ctx);
  };

  private drawCrossPreview(ctx: CanvasRenderingContext2D, fx: CrossEffect, still: boolean): void {
    const avail = Math.max(100, this.h - Math.max(44, this.bottomInset));
    const cellH = Math.min(avail / 4.5, (this.w - 32) / 5.2);
    const cellW = cellH * 0.74;
    const gap = Math.max(3, cellW * 0.14);
    const gridW = cellW * 4 + gap * 3;
    const gridH = cellH * 4 + gap * 3;
    const gx0 = (this.w - gridW) / 2;
    const gy0 = Math.max(8, (avail - gridH) / 2 + 2);

    const crossRow = 1;
    const crossCol = 1;
    const ix = gx0 + crossCol * (cellW + gap) + cellW / 2;
    const iy = gy0 + crossRow * (cellH + gap) + cellH / 2;
    const tRaw = still ? 0.52 : Math.min(1, this.crossT);
    const resting = !still && this.crossT > 1;

    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const x = gx0 + c * (cellW + gap);
        const y = gy0 + r * (cellH + gap);
        const inCross = r === crossRow || c === crossCol;
        const isCenter = r === crossRow && c === crossCol;
        if (!inCross) {
          ctx.beginPath();
          ctx.roundRect(x, y, cellW, cellH, 5);
          ctx.fillStyle = 'rgba(14,12,38,0.44)';
          ctx.strokeStyle = 'rgba(195,155,255,0.16)';
          ctx.lineWidth = 1;
          ctx.fill();
          ctx.stroke();
        } else {
          const dropScale = isCenter && !still && tRaw < 0.16 ? 1.22 - (tRaw / 0.16) * 0.22 : 1;
          ctx.save();
          ctx.translate(x + cellW / 2, y + cellH / 2);
          ctx.scale(dropScale, dropScale);
          ctx.beginPath();
          ctx.roundRect(-cellW / 2, -cellH / 2, cellW, cellH, 5);
          ctx.fillStyle = '#17153d';
          ctx.fill();
          const col = isCenter ? fx.primary : SUIT_COLORS[(r + c) % 4]!;
          ctx.strokeStyle = tRaw > 0.14 ? col : 'rgba(246,194,91,0.45)';
          ctx.lineWidth = isCenter ? 1.8 : 1.2;
          ctx.stroke();
          ctx.fillStyle = col;
          sparklePath(ctx, 0, 0, cellW * 0.24, 4, 0.28);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    if (tRaw < 0.14) return;
    const p = Math.min(1, (tRaw - 0.14) / 0.86);
    const easeOut = 1 - Math.pow(1 - p, 3);
    const breath = resting ? 0.52 + 0.12 * Math.sin((this.crossT - 1) * Math.PI * 2) : 0;
    const fade = still ? 0.72 : resting ? breath : (p < 0.35 ? p / 0.35 : Math.max(0.52, 1 - (p - 0.35) * 0.72));

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    const gh = ctx.createLinearGradient(gx0 - 16, iy, gx0 + gridW + 16, iy);
    gh.addColorStop(0, 'transparent');
    gh.addColorStop(0.5, fx.primary);
    gh.addColorStop(1, 'transparent');
    ctx.globalAlpha = fade * 0.9;
    ctx.fillStyle = gh;
    const lw = (gridW + 32) * easeOut;
    ctx.fillRect(ix - lw / 2, iy - 3, lw, 6);

    const gv = ctx.createLinearGradient(ix, gy0 - 14, ix, gy0 + gridH + 14);
    gv.addColorStop(0, 'transparent');
    gv.addColorStop(0.5, fx.secondary);
    gv.addColorStop(1, 'transparent');
    ctx.fillStyle = gv;
    const lh = (gridH + 28) * easeOut;
    ctx.fillRect(ix - 3, iy - lh / 2, 6, lh);

    const nebR = Math.max(18, Math.min(this.w, avail) * 0.36 * (0.4 + easeOut * 0.6));
    const cg = ctx.createRadialGradient(ix, iy, 2, ix, iy, nebR);
    cg.addColorStop(0, '#ffffff');
    cg.addColorStop(0.24, `${fx.primary}cc`);
    cg.addColorStop(0.6, `${fx.secondary}44`);
    cg.addColorStop(1, 'transparent');
    ctx.globalAlpha = fade * 0.85;
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.arc(ix, iy, nebR, 0, Math.PI * 2);
    ctx.fill();

    const maxR = Math.hypot(gridW, gridH) * 0.56;
    const r1 = maxR * (still ? 0.52 : easeOut);
    ctx.globalAlpha = still ? 0.55 : Math.max(0, (1 - p) * 0.95);
    ctx.strokeStyle = fx.primary;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(ix, iy, r1, 0, Math.PI * 2);
    ctx.stroke();

    if (p > 0.1) {
      const p2 = Math.min(1, (p - 0.1) / 0.9);
      const r2 = maxR * 0.78 * (still ? 0.36 : 1 - Math.pow(1 - p2, 3));
      ctx.globalAlpha = still ? 0.45 : Math.max(0, (1 - p2) * 0.85);
      ctx.strokeStyle = fx.secondary;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ix, iy, r2, 0, Math.PI * 2);
      ctx.stroke();
    }

    const sparkP = still ? 0.55 : easeOut;
    const sparkA = still ? 0.65 : Math.max(0, 1 - p * 1.05);
    const span = Math.min(this.w, avail);
    for (const sp of this.sparks) {
      const dist = sp.dist * span;
      const sx = ix + Math.cos(sp.ang) * dist * sparkP;
      const sy = iy + Math.sin(sp.ang) * dist * sparkP;
      ctx.globalAlpha = sparkA;
      ctx.fillStyle = sp.pick === 0 ? '#ffffff' : sp.pick === 1 ? fx.primary : fx.secondary;
      sparklePath(ctx, sx, sy, sp.size * (1.2 - sparkP * 0.4), 4, 0.3);
      ctx.fill();
    }
    ctx.restore();

    const badgeScale = still ? 1 : (p < 0.22 ? 0.5 + (p / 0.22) * 0.6 : 1.1 - Math.min(0.1, (p - 0.22) * 0.4));
    ctx.save();
    ctx.translate(ix, iy);
    ctx.scale(badgeScale, badgeScale);
    ctx.fillStyle = '#ff6b8b';
    ctx.beginPath();
    ctx.roundRect(-18, -11, 36, 22, 11);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 12.5px Manrope, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('×2', 0, 0.5);
    ctx.restore();
  }

  private drawCards(ctx: CanvasRenderingContext2D): void {
    const n = this.opts.cards ?? 3;
    if (!n) return;
    const avail = this.h - this.bottomInset;
    const cw = Math.min(this.w * 0.3, (this.w * 0.82) / 2.5, avail * 0.6 * CARD_ASPECT);
    const ch = cw / CARD_ASPECT;
    const flip = this.flipT < 1 ? Math.abs(Math.cos(Math.PI * this.flipT)) : 1;
    const img = cardBack(Math.round(cw), this.scale, this.flipT < 0.5 ? this.prevBack : this.back);
    const pad = Math.ceil(cw * CARD_PAD);
    const cx = this.w / 2;
    const cy = avail / 2 - cw * 0.04;
    const float = Math.sin(this.time * 1.1) * 4;
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, cw * 1.9);
    const a = 0.22 + 0.1 * Math.sin(this.time * 1.3);
    glow.addColorStop(0, `rgba(246,194,91,${a})`);
    glow.addColorStop(0.55, `rgba(246,194,91,${a * 0.3})`);
    glow.addColorStop(1, 'rgba(246,194,91,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(cx - cw * 2, cy - cw * 2, cw * 4, cw * 4);
    for (let i = 0; i < n; i++) {
      const k = i - (n - 1) / 2;
      ctx.save();
      ctx.translate(cx + k * cw * 0.55, cy + Math.abs(k) * cw * 0.12 + float * (i === 1 ? 1 : 0.6));
      ctx.rotate(k * 0.22);
      if (flip < 1) ctx.scale(Math.max(0.04, flip), 1);
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 10;
      ctx.drawImage(img, -cw / 2 - pad, -ch / 2 - pad, cw + pad * 2, ch + pad * 2);
      ctx.shadowColor = 'transparent';
      const phase = ((this.time * 0.35 + i * 0.12) % 1.6) - 0.3;
      if (phase > -0.3 && phase < 1.3) {
        ctx.beginPath();
        ctx.roundRect(-cw / 2, -ch / 2, cw, ch, cw * 0.09);
        ctx.clip();
        const x = -cw / 2 + phase * cw * 1.6;
        const g = ctx.createLinearGradient(x - cw * 0.3, 0, x + cw * 0.3, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,0.28)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalCompositeOperation = 'lighter';
        ctx.rotate(0.35);
        ctx.fillStyle = g;
        ctx.fillRect(-cw * 1.5, -ch, cw * 3, ch * 2);
      }
      ctx.restore();
    }
  }
}
