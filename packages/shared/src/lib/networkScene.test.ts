/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import {
  LINK_DISTANCE,
  SCENE_BOUNDS,
  blurAmount,
  createNodes,
  distance3d,
  linkAlpha,
  nodeCountFor,
  projectNode,
  stepNodes,
} from './networkScene';

/** Gerador determinístico (LCG) para os testes não dependerem de Math.random. */
function seeded(seed = 42): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe('nodeCountFor', () => {
  it('usa menos pontos no celular do que no computador', () => {
    expect(nodeCountFor(375)).toBeLessThan(nodeCountFor(1440));
  });

  it('nunca fica abaixo de 8 pontos', () => {
    expect(nodeCountFor(320, 0.1)).toBe(8);
  });

  it('o layout centralizado usa menos pontos que o lateral', () => {
    expect(nodeCountFor(1440, 1, 'center')).toBeLessThan(nodeCountFor(1440, 1, 'side'));
  });
});

describe('createNodes', () => {
  it('cria todos os pontos dentro do volume da cena', () => {
    const nodes = createNodes(200, 'center', seeded());
    expect(nodes).toHaveLength(200);
    for (const n of nodes) {
      expect(Math.abs(n.x)).toBeLessThanOrEqual(SCENE_BOUNDS.x);
      expect(n.y).toBeGreaterThanOrEqual(SCENE_BOUNDS.yMin);
      expect(n.y).toBeLessThanOrEqual(SCENE_BOUNDS.yMax);
      expect(Math.abs(n.z)).toBeLessThanOrEqual(SCENE_BOUNDS.z);
    }
  });

  it('no layout lateral, a rede fica concentrada à direita (longe do texto)', () => {
    const nodes = createNodes(400, 'side', seeded(7));
    const meanX = nodes.reduce((sum, n) => sum + n.x, 0) / nodes.length;
    expect(meanX).toBeGreaterThan(0.1);
  });
});

describe('stepNodes', () => {
  it('mantém os pontos dentro do volume por muito tempo (rebate nas bordas)', () => {
    const nodes = createNodes(60, 'side', seeded(3));
    for (let i = 0; i < 20000; i++) stepNodes(nodes);
    for (const n of nodes) {
      expect(Math.abs(n.x)).toBeLessThanOrEqual(SCENE_BOUNDS.x);
      expect(n.y).toBeGreaterThanOrEqual(SCENE_BOUNDS.yMin);
      expect(n.y).toBeLessThanOrEqual(SCENE_BOUNDS.yMax);
      expect(Math.abs(n.z)).toBeLessThanOrEqual(SCENE_BOUNDS.z);
    }
  });
});

describe('projectNode', () => {
  const origin = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

  it('no layout lateral, o centro da rede fica à direita do meio da tela', () => {
    expect(projectNode(origin, 0, 1000, 600, 'side').sx).toBeGreaterThan(500);
  });

  it('no layout centralizado, o centro da rede fica no meio da tela', () => {
    const p = projectNode(origin, 0, 1000, 600, 'center');
    expect(p.sx).toBe(500);
    expect(p.sy).toBe(300);
  });

  it('pontos mais perto (z menor) são desenhados maiores', () => {
    const perto = projectNode({ ...origin, z: -0.8 }, 0, 1000, 600);
    const longe = projectNode({ ...origin, z: 0.8 }, 0, 1000, 600);
    expect(perto.f).toBeGreaterThan(longe.f);
  });

  it('dá números finitos mesmo com área de tamanho zero', () => {
    const p = projectNode(origin, 1, 0, 0);
    expect(Number.isFinite(p.sx) && Number.isFinite(p.sy)).toBe(true);
  });
});

describe('blurAmount e linkAlpha', () => {
  it('desfoque é 0 no plano de foco e limitado a 1', () => {
    expect(blurAmount(0.2, 0.2)).toBe(0);
    expect(blurAmount(5, 0)).toBe(1);
  });

  it('pontos além da distância máxima não são ligados', () => {
    expect(linkAlpha(LINK_DISTANCE + 0.01, 0)).toBe(0);
  });

  it('linhas curtas e em foco são mais visíveis que longas ou desfocadas', () => {
    expect(linkAlpha(0.1, 0)).toBeGreaterThan(linkAlpha(0.5, 0));
    expect(linkAlpha(0.1, 0)).toBeGreaterThan(linkAlpha(0.1, 0.9));
    expect(linkAlpha(0, 0)).toBeLessThanOrEqual(0.7);
  });

  it('distance3d mede a distância euclidiana', () => {
    const a = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    expect(distance3d(a, { ...a, x: 3, y: 4 })).toBe(5);
  });
});
