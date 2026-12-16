/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Lógica pura da cena do fundo animado (rede de pontos em 3D com
 * profundidade de campo). Sem DOM e sem canvas, para poder ser testada; o
 * desenho fica em apps/web/src/components/NetworkBackground.tsx.
 *
 * Espaço da cena: x ∈ [-1.1, 1.1], y ∈ [-0.95, 0.55], z ∈ [-0.85, 0.85].
 */

export interface SceneNode {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface ProjectedNode {
  /** Posição na tela, em pixels CSS. */
  sx: number;
  sy: number;
  /** Profundidade depois da rotação (negativo = mais perto). */
  z: number;
  /** Fator de perspectiva (maior = mais perto = desenhado maior). */
  f: number;
}

/** "side": rede à direita, texto à esquerda. "center": rede espalhada, texto no centro. */
export type SceneLayout = 'side' | 'center';

export const SCENE_BOUNDS = { x: 1.1, yMin: -0.95, yMax: 0.55, z: 0.85 } as const;

/** Distância 3D máxima para dois pontos serem ligados por uma linha. */
export const LINK_DISTANCE = 0.62;

/** Abaixo deste desfoque o ponto é desenhado nítido; acima, como mancha (bokeh). */
export const SHARP_BLUR_LIMIT = 0.5;

/**
 * Quantidade de pontos para a largura disponível: menos em telas pequenas
 * (celular), que têm menos CPU e onde a rede ocupa menos área.
 */
export function nodeCountFor(width: number, density = 1, layout: SceneLayout = 'side'): number {
  const base = width < 700 ? 24 : 46;
  const layoutFactor = layout === 'center' ? 0.8 : 1;
  return Math.max(8, Math.round(base * density * layoutFactor));
}

/**
 * Cria os pontos. No layout "side" a distribuição é puxada para a direita
 * (onde não há texto); no "center" fica espalhada por toda a largura.
 * `random` é injetável para os testes serem determinísticos.
 */
export function createNodes(count: number, layout: SceneLayout = 'side', random: () => number = Math.random): SceneNode[] {
  const speed = 0.0006;
  return Array.from({ length: count }, () => {
    const x = layout === 'side'
      ? (Math.pow(random(), 0.55) - 0.35) * 1.6
      : (random() - 0.5) * 2 * SCENE_BOUNDS.x;
    return {
      x: clamp(x, -SCENE_BOUNDS.x, SCENE_BOUNDS.x),
      y: SCENE_BOUNDS.yMin + random() * (SCENE_BOUNDS.yMax - SCENE_BOUNDS.yMin),
      z: (random() - 0.5) * 2 * SCENE_BOUNDS.z,
      vx: (random() - 0.5) * speed,
      vy: (random() - 0.5) * speed,
      vz: (random() - 0.5) * speed,
    };
  });
}

/** Move os pontos um passo, rebatendo nas bordas do volume (nunca escapam). */
export function stepNodes(nodes: SceneNode[]): void {
  for (const n of nodes) {
    n.x += n.vx;
    n.y += n.vy;
    n.z += n.vz;
    if (Math.abs(n.x) > SCENE_BOUNDS.x) { n.vx = -n.vx; n.x = clamp(n.x, -SCENE_BOUNDS.x, SCENE_BOUNDS.x); }
    if (n.y < SCENE_BOUNDS.yMin || n.y > SCENE_BOUNDS.yMax) { n.vy = -n.vy; n.y = clamp(n.y, SCENE_BOUNDS.yMin, SCENE_BOUNDS.yMax); }
    if (Math.abs(n.z) > SCENE_BOUNDS.z) { n.vz = -n.vz; n.z = clamp(n.z, -SCENE_BOUNDS.z, SCENE_BOUNDS.z); }
  }
}

/**
 * Projeta um ponto na tela: gira em torno do eixo vertical pelo ângulo
 * `angle` e aplica perspectiva. No layout "side" o centro da rede fica à
 * direita e acima do meio da área; no "center", no meio.
 */
export function projectNode(node: SceneNode, angle: number, width: number, height: number, layout: SceneLayout = 'side'): ProjectedNode {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const x = node.x * c - node.z * s;
  const z = node.x * s + node.z * c;
  const f = 1.6 / (z + 2.6);
  const scale = Math.max(width, height) * 0.55;
  const cx = layout === 'side' ? 0.62 : 0.5;
  const cy = layout === 'side' ? 0.42 : 0.5;
  return { sx: width * cx + x * scale * f, sy: height * cy + node.y * scale * f, z, f };
}

/** Desfoque de 0 (no plano de foco) a 1 (totalmente desfocado). */
export function blurAmount(z: number, focusZ: number): number {
  return Math.min(1, Math.abs(z - focusZ));
}

/**
 * Opacidade da linha entre dois pontos: some com a distância e com o
 * desfoque médio das pontas, sem nunca passar de 0.7. Zero se não ligam.
 */
export function linkAlpha(distance: number, meanBlur: number): number {
  if (distance > LINK_DISTANCE) return 0;
  return (1 - distance / LINK_DISTANCE) * 0.7 * Math.max(0.2, 1 - meanBlur * 0.9);
}

export function distance3d(a: SceneNode, b: SceneNode): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
