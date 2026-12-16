/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef } from 'react';
import {
  SHARP_BLUR_LIMIT,
  blurAmount,
  createNodes,
  distance3d,
  linkAlpha,
  nodeCountFor,
  projectNode,
  stepNodes,
  type SceneLayout,
  type SceneNode,
} from '@mmgia/shared/networkScene';

interface NetworkBackgroundProps {
  /** "side": rede à direita (texto à esquerda). "center": rede espalhada (texto centralizado). */
  layout?: SceneLayout;
  /** Multiplica a quantidade de pontos (1 = padrão). */
  density?: number;
}

interface Dust {
  x: number;
  y: number;
  r: number;
  a: number;
  v: number;
}

/** Resolve uma cor CSS (incl. var(--token)) para "r, g, b" via um elemento fora de tela. */
function resolveRgb(value: string): string {
  const probe = document.createElement('span');
  probe.style.color = value;
  document.body.appendChild(probe);
  const rgb = getComputedStyle(probe).color;
  document.body.removeChild(probe);
  const match = rgb.match(/\d+/g);
  return match ? match.slice(0, 3).join(', ') : '255, 255, 255';
}

/**
 * Fundo decorativo das seções escuras (var(--ink)): rede de pontos em 3D
 * girando devagar, com profundidade de campo (pontos no foco nítidos, os
 * demais desfocados). Substitui o antigo PlexusBackground.
 *
 * Robustez em celular (motivo da troca):
 * - o contêiner `.mg-network-bg` tem um fundo de reserva em CSS (degradês da
 *   marca), visível mesmo se o canvas falhar ou o JS não rodar;
 * - se o canvas nascer com tamanho 0 (comum em navegadores embutidos de apps),
 *   tenta medir de novo a cada quadro até conseguir, em vez de desistir;
 * - menos pontos em tela pequena e resolução limitada; pausa fora da tela e
 *   com a aba oculta.
 * Com prefers-reduced-motion: um quadro estático, sem animação.
 * Cores sempre via token (--brand-accent, --on-ink-muted, --ink).
 * Lógica da cena (testada): packages/shared/src/lib/networkScene.ts.
 */
export default function NetworkBackground({ layout = 'side', density = 1 }: NetworkBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return; // sem canvas: fica só o fundo de reserva

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nodeRgb = resolveRgb('var(--brand-accent)');
    const dustRgb = resolveRgb('var(--on-ink-muted)');
    const inkRgb = resolveRgb('var(--ink)');

    let width = 0;
    let height = 0;
    let nodes: SceneNode[] = [];
    let dust: Dust[] = [];
    let angle = 0;
    let raf = 0;
    let startRaf = 0;
    let onScreen = true;
    let disposed = false;

    /** Mede e (re)cria a cena. Falso se o layout ainda não tem tamanho. */
    const build = (): boolean => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return false;
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, width < 700 ? 1.5 : 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      nodes = createNodes(nodeCountFor(width, density, layout), layout);
      dust = Array.from({ length: Math.round(nodes.length * 0.6) }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        r: 0.6 + Math.random() * 1.2,
        a: 0.15 + Math.random() * 0.35,
        v: 0.05 + Math.random() * 0.15,
      }));
      return true;
    };

    const draw = () => {
      ctx.clearRect(0, 0, width, height);
      const projected = nodes.map((n) => projectNode(n, angle, width, height, layout));
      const focusZ = 0.05 * Math.sin(angle * 0.7); // o foco "respira" devagar

      // Linhas entre vizinhos próximos no espaço 3D
      ctx.lineWidth = 1;
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const meanBlur = (Math.abs(projected[i].z - focusZ) + Math.abs(projected[j].z - focusZ)) / 2;
          const alpha = linkAlpha(distance3d(nodes[i], nodes[j]), meanBlur);
          if (alpha <= 0) continue;
          ctx.strokeStyle = `rgba(${nodeRgb}, ${alpha})`;
          ctx.beginPath();
          ctx.moveTo(projected[i].sx, projected[i].sy);
          ctx.lineTo(projected[j].sx, projected[j].sy);
          ctx.stroke();
        }
      }

      // Pontos: do mais distante para o mais perto
      ctx.globalCompositeOperation = 'lighter';
      const order = projected.map((_, i) => i).sort((a, b) => projected[b].z - projected[a].z);
      for (const i of order) {
        const p = projected[i];
        const blur = blurAmount(p.z, focusZ);
        if (blur < SHARP_BLUR_LIMIT) {
          // No foco: núcleo sólido e nítido + brilho curto
          const r = 3.8 + 3.4 * p.f;
          const glow = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, r * 3);
          glow.addColorStop(0, `rgba(${nodeRgb}, 0.35)`);
          glow.addColorStop(1, `rgba(${nodeRgb}, 0)`);
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r * 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = `rgba(${nodeRgb}, ${0.95 - blur * 0.6})`;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Fora do foco: mancha suave (bokeh)
          const r = 10 + blur * 26;
          const bokeh = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, r);
          bokeh.addColorStop(0, `rgba(${nodeRgb}, ${0.22 - blur * 0.1})`);
          bokeh.addColorStop(0.7, `rgba(${nodeRgb}, 0.08)`);
          bokeh.addColorStop(1, `rgba(${nodeRgb}, 0)`);
          ctx.fillStyle = bokeh;
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Poeira fina
      for (const d of dust) {
        ctx.fillStyle = `rgba(${dustRgb}, ${d.a})`;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';

      // Vinheta onde fica o texto: à esquerda (side) ou no centro (center)
      const vignette = layout === 'side'
        ? ctx.createLinearGradient(0, 0, width, 0)
        : ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.max(width, height) * 0.55);
      vignette.addColorStop(0, `rgba(${inkRgb}, ${layout === 'side' ? 0.55 : 0.6})`);
      vignette.addColorStop(layout === 'side' ? 0.45 : 1, `rgba(${inkRgb}, 0)`);
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, width, height);
    };

    const step = () => {
      angle += 0.0012;
      stepNodes(nodes);
      for (const d of dust) {
        d.y -= d.v;
        if (d.y < -4) {
          d.y = height + 4;
          d.x = Math.random() * width;
        }
      }
      draw();
      raf = requestAnimationFrame(step);
    };

    const sync = () => {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      if (!prefersReducedMotion && onScreen && !document.hidden && width > 0) {
        raf = requestAnimationFrame(step);
      }
    };

    const show = () => {
      draw();
      canvas.dataset.ready = 'true'; // CSS faz o fade-in
      sync();
    };

    // Tenta até o layout ter tamanho (navegadores embutidos de apps às vezes
    // entregam 0 no primeiro momento e não disparam evento de redimensionar).
    const start = () => {
      if (disposed) return;
      if (build()) show();
      else startRaf = requestAnimationFrame(start);
    };

    const resizeObserver = new ResizeObserver(() => {
      if (build()) show();
    });
    resizeObserver.observe(canvas);

    const intersectionObserver = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      sync();
    });
    intersectionObserver.observe(canvas);
    document.addEventListener('visibilitychange', sync);

    start();

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', sync);
      if (raf) cancelAnimationFrame(raf);
      if (startRaf) cancelAnimationFrame(startRaf);
    };
  }, [layout, density]);

  return (
    <div className="mg-network-bg" data-layout={layout} aria-hidden="true">
      <canvas ref={canvasRef} />
    </div>
  );
}
