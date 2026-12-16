/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useMemo, useLayoutEffect, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Table2, Map as MapIcon } from 'lucide-react';
import brazilMapData from '@svg-maps/brazil';
import { REGIAO_POR_UF } from '../../lib/taxonomy';
import { countLabel, countSortValue, evaluationsLabel, type MaskedCount } from '../../lib/observatory';
import { Button } from './Button';
import { DataTable, type Column } from './Data';
import { LEVEL_LABELS, cx, formatNumber, type Level } from '../tokens';

export interface UfAgg {
  score: number | null;
  level: number | null;
  /** null = de 1 a 4 avaliações (mascarada por sigilo). */
  n: MaskedCount;
}

interface BrazilMapProps {
  /** 'select': escolha simples de UF, sem heatmap nem legenda (Onboarding). 'heatmap': painel do Observatório. */
  mode: 'select' | 'heatmap';
  /** Obrigatório em `mode="heatmap"` — uma entrada por UF, já resolvida (por UF ou por região) pelo chamador. */
  data?: Record<string, UfAgg>;
  selectedUf?: string | null;
  onSelectUf?: (uf: string | null) => void;
  /** Nome da métrica ativa, para o aria-label e o balão ("Score global" ou o nome curto de uma dimensão). */
  metricLabel?: string;
  /** 'maturidade' (padrão): cor pelo nível. 'participacao': cor pela quantidade de avaliações. */
  variant?: 'maturidade' | 'participacao';
  /** Mapa ou tabela controlados pela página (sem isso, o próprio componente alterna). */
  view?: 'map' | 'table';
  onViewChange?: (view: 'map' | 'table') => void;
}

/** Faixas de participação (quantas avaliações), da mais clara para a mais escura da rampa. */
const PART_FAIXAS: { min: number; max: number | null; label: string; level: Level }[] = [
  { min: 1, max: 4, label: '1 a 4', level: 5 },
  { min: 5, max: 19, label: '5 a 19', level: 3 },
  { min: 20, max: 99, label: '20 a 99', level: 1 },
  { min: 100, max: null, label: '100 ou mais', level: 0 },
];
function partLevel(n: MaskedCount): Level | null {
  if (n === null) return 5; // de 1 a 4 (mascarada)
  const f = PART_FAIXAS.find((x) => n >= x.min && (x.max === null || n <= x.max));
  return f ? f.level : null;
}

/** Estados geograficamente pequenos — ganham atalho porque são difíceis de clicar no mapa. */
const SMALL_UF_SHORTCUTS = ['DF', 'SE', 'AL', 'ES', 'RJ', 'RN', 'PB'];

const LEVELS: Level[] = [0, 1, 2, 3, 4, 5];

interface TableRow {
  uf: string;
  nome: string;
  regiao: string;
  n: MaskedCount;
  score: number | null;
  level: number | null;
}

type SortKey = 'uf' | 'regiao' | 'n' | 'score';

export default function BrazilMap({ mode, data, selectedUf = null, onSelectUf, metricLabel = 'Score global', variant = 'maturidade', view, onViewChange }: BrazilMapProps) {
  const isHeatmap = mode === 'heatmap';
  const isPart = isHeatmap && variant === 'participacao';
  const prefersReducedMotion = useReducedMotion();

  const [hoveredUf, setHoveredUf] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
  const [adjustedPos, setAdjustedPos] = useState({ x: 0, y: 0 });
  const [highlightLevel, setHighlightLevel] = useState<Level | null>(null);
  const [showTableLocal, setShowTableLocal] = useState(false);
  const showTable = view ? view === 'table' : showTableLocal;
  const toggleView = () => {
    const next = !showTable;
    if (onViewChange) onViewChange(next ? 'table' : 'map');
    else setShowTableLocal(next);
  };
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'score', dir: 'desc' });

  const containerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!hoveredUf) return;
    const hide = () => setHoveredUf(null);
    window.addEventListener('scroll', hide, { capture: true, passive: true });
    return () => window.removeEventListener('scroll', hide, true);
  }, [hoveredUf]);

  useLayoutEffect(() => {
    if (!hoveredUf || !tooltipRef.current) {
      setAdjustedPos(tooltipPos);
      return;
    }
    const rect = tooltipRef.current.getBoundingClientRect();
    const margin = 12;
    let x = tooltipPos.x;
    let y = tooltipPos.y;
    if (x + rect.width + margin > window.innerWidth) x = tooltipPos.x - rect.width - 30;
    if (y + rect.height + margin > window.innerHeight) y = tooltipPos.y - rect.height - 10;
    x = Math.max(margin, x);
    y = Math.max(margin, y);
    setAdjustedPos({ x, y });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hoveredUf, tooltipPos]);

  const handlePointerMove = (e: React.PointerEvent) => {
    setTooltipPos({ x: e.clientX + 15, y: e.clientY - 15 });
  };

  const locations = useMemo(() => brazilMapData.locations.map((loc) => ({ ...loc, uf: loc.id.toUpperCase() })), []);

  const selectState = (uf: string) => {
    if (!onSelectUf) return;
    if (isHeatmap && selectedUf === uf) onSelectUf(null);
    else onSelectUf(uf);
  };

  const handleKeyDown = (e: React.KeyboardEvent, uf: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      selectState(uf);
    }
  };

  // Ordem de renderização sempre fixa — nunca reordena por hover/seleção. Reordenar moveria o
  // <path> no DOM no meio do próprio gesto de clique (pointerenter dispara antes do click) e o
  // navegador cancela o clique quando o alvo sai do lugar entre mousedown e mouseup. O destaque de
  // borda por cima dos vizinhos vem de um <path> extra, sem interação, desenhado depois de todos.
  const highlightUf = selectedUf ?? hoveredUf;
  const highlightLoc = highlightUf ? locations.find((l) => l.uf === highlightUf) : undefined;

  const fillFor = (uf: string): string => {
    if (!isHeatmap) return selectedUf === uf ? 'var(--brand)' : hoveredUf === uf ? 'var(--brand-soft)' : 'var(--surface-deep)';
    const agg = data?.[uf];
    if (isPart) {
      const lvl = agg ? partLevel(agg.n) : null;
      return lvl === null ? 'url(#obs-hatch)' : `var(--level-${lvl})`;
    }
    if (!agg || agg.score === null || agg.level === null) return 'url(#obs-hatch)';
    return `var(--level-${agg.level})`;
  };

  // O destaque de borda do hover/seleção vem do <path> extra (highlightLoc) — aqui fica só o
  // separador neutro entre estados. No heatmap, as cores de nível já são escuras, então o
  // separador branco (--surface-raised) funciona; no modo de seleção as cores de preenchimento
  // são claras, então o separador precisa de mais contraste para o mapa não sumir na página.
  const strokeFor = (): string => (isHeatmap ? 'var(--surface-raised)' : 'var(--border-control)');
  const strokeWidthFor = (): number => 1;

  const opacityFor = (uf: string): number => {
    if (selectedUf && selectedUf !== uf) return 0.45;
    if (!selectedUf && highlightLevel !== null && !isPart) {
      const agg = data?.[uf];
      if (!agg || agg.level !== highlightLevel) return 0.3;
    }
    return 1;
  };

  const ariaLabelFor = (uf: string, nome: string): string => {
    if (!isHeatmap) return `${nome}${selectedUf === uf ? ' (selecionado)' : ''}`;
    const agg = data?.[uf];
    if (isPart) return `${nome}: ${agg && agg.n !== 0 ? evaluationsLabel(agg.n) : 'nenhuma avaliação'}`;
    if (!agg || agg.score === null || agg.level === null) return `${nome}: sem média (menos de 5 avaliações)`;
    return `${nome}: ${formatNumber(agg.score)}, nível ${agg.level}, ${evaluationsLabel(agg.n)}`;
  };

  const mapSvg = (
    <svg
      viewBox={brazilMapData.viewBox}
      style={{ width: '100%', height: '100%' }}
      preserveAspectRatio="xMidYMid meet"
      onPointerLeave={() => setHoveredUf(null)}
    >
      <defs>
        {/* Suaviza levemente os vértices do contorno de destaque, sem alterar a geometria dos estados. */}
        <filter id="map-soften" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="0.6" />
        </filter>
        {isHeatmap && (
          <pattern id="obs-hatch" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
            <rect width="6" height="6" fill="var(--surface-sunken)" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="var(--text-muted)" strokeWidth="2" />
          </pattern>
        )}
      </defs>
      {locations.map((loc) => {
        const agg = data?.[loc.uf];
        const insuficiente = isHeatmap && (!agg || agg.score === null);
        return (
          <path
            key={loc.id}
            d={loc.path}
            role="button"
            tabIndex={0}
            aria-label={ariaLabelFor(loc.uf, loc.name)}
            aria-pressed={selectedUf === loc.uf}
            fill={fillFor(loc.uf)}
            stroke={strokeFor()}
            strokeWidth={strokeWidthFor()}
            strokeLinejoin="round"
            opacity={opacityFor(loc.uf)}
            style={{ cursor: 'pointer', transition: 'opacity .2s, fill .2s', outline: 'none' }}
            onPointerEnter={() => !insuficiente && setHoveredUf(loc.uf)}
            onPointerLeave={() => setHoveredUf((h) => (h === loc.uf ? null : h))}
            onFocus={() => !insuficiente && setHoveredUf(loc.uf)}
            onBlur={() => setHoveredUf((h) => (h === loc.uf ? null : h))}
            onClick={() => selectState(loc.uf)}
            onKeyDown={(e) => handleKeyDown(e, loc.uf)}
          />
        );
      })}
      <AnimatePresence>
        {highlightLoc && (
          <motion.path
            key={highlightLoc.uf}
            d={highlightLoc.path}
            fill="none"
            stroke="var(--surface-raised)"
            strokeLinejoin="round"
            strokeLinecap="round"
            filter="url(#map-soften)"
            pointerEvents="none"
            aria-hidden="true"
            initial={prefersReducedMotion ? { opacity: 1, strokeWidth: selectedUf === highlightLoc.uf ? 2.5 : 1.5 } : { opacity: 0, strokeWidth: 1.5 }}
            animate={{ opacity: 1, strokeWidth: selectedUf === highlightLoc.uf ? 2.5 : 1.5 }}
            exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>
    </svg>
  );

  // Portal para fora do fluxo normal (precisa de posição fixa relativa à janela, sem ser
  // cortado por overflow de ancestrais) — mas ainda dentro do landmark <main> da página, não
  // direto em <body>, para não deixar conteúdo visível fora de qualquer landmark.
  const tooltipPortal = typeof document !== 'undefined' && createPortal(
    hoveredUf ? (
      <div
        ref={tooltipRef}
        className="mg-obs-tip"
        role="tooltip"
        style={{ top: adjustedPos.y, left: adjustedPos.x }}
      >
        {(() => {
          const loc = locations.find((l) => l.uf === hoveredUf);
          const nome = loc?.name ?? hoveredUf;
          const agg = data?.[hoveredUf];
          if (!isHeatmap) {
            return (
              <>
                <b>{nome} ({hoveredUf})</b>
                <span>Clique para selecionar</span>
              </>
            );
          }
          if (isPart) {
            return (
              <>
                <b>{nome} ({hoveredUf})</b>
                <span>{agg && agg.n !== 0 ? evaluationsLabel(agg.n) : 'Nenhuma avaliação'} · clique para filtrar</span>
              </>
            );
          }
          if (!agg || agg.score === null || agg.level === null) {
            return (
              <>
                <b>{nome} ({hoveredUf})</b>
                <span>{agg && agg.n !== 0 ? `${evaluationsLabel(agg.n)} · média a partir de 5` : 'Nenhuma avaliação'}</span>
              </>
            );
          }
          return (
            <>
              <b>{nome} ({hoveredUf})</b>
              <span>{metricLabel}: {formatNumber(agg.score)} / 3 · Nível {agg.level} · {LEVEL_LABELS[agg.level as Level]}</span>
              <span>{evaluationsLabel(agg.n)} · clique para filtrar</span>
            </>
          );
        })()}
      </div>
    ) : null,
    document.querySelector('main') ?? document.body
  );

  const tableRows: TableRow[] = useMemoTableRows(data, locations);
  const sortedRows = useMemo(() => sortRows(tableRows, sort), [tableRows, sort]);

  if (!isHeatmap) {
    return (
      <div ref={containerRef} onPointerMove={handlePointerMove} style={{ position: 'relative', width: '100%', aspectRatio: '1 / 1' }}>
        {mapSvg}
        {tooltipPortal}
      </div>
    );
  }

  const handleSort = (key: SortKey) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'uf' || key === 'regiao' ? 'asc' : 'desc' }));
  };

  const columns: Column<TableRow>[] = [
    // Larguras fixas: a tabela fica igual no score global e em cada dimensão.
    { key: 'uf', header: 'UF', width: '33%', render: (r) => `${r.nome} (${r.uf})` },
    { key: 'regiao', header: 'Região', width: '19%', render: (r) => r.regiao },
    { key: 'n', header: 'Avaliações', numeric: true, width: '16%', render: (r) => countLabel(r.n) },
    { key: 'score', header: 'Score', numeric: true, width: '11%', render: (r) => (r.score !== null ? formatNumber(r.score) : '—') },
    { key: 'level', header: 'Nível', width: '21%', render: (r) => (r.level !== null ? `${r.level} · ${r.level === 4 ? 'Ger. Quant.' : LEVEL_LABELS[r.level as Level]}` : '—') },
  ];

  return (
    <div className="mg-stack" style={{ gap: 16 }}>
      <div className="mg-row" style={{ justifyContent: 'flex-end' }}>
        <Button variant="ghost" size="sm" icon={showTable ? MapIcon : Table2} onClick={toggleView}>
          {showTable ? 'Ver como mapa' : 'Ver como tabela'}
        </Button>
      </div>

      {showTable ? (
        <div className="mg-row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }} role="group" aria-label="Ordenar tabela">
          {(['uf', 'regiao', 'n', 'score'] as SortKey[]).map((key) => (
            <Button key={key} variant="secondary" size="sm" onClick={() => handleSort(key)}>
              {{ uf: 'UF', regiao: 'Região', n: 'Avaliações', score: 'Score' }[key]}
              {sort.key === key ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
            </Button>
          ))}
        </div>
      ) : null}

      {showTable ? (
        <div className="mg-obs-uftable">
          <DataTable<TableRow> caption="Maturidade por estado" rowKey={(r) => r.uf} columns={columns} rows={sortedRows} />
        </div>
      ) : (
        <>
          <div ref={containerRef} onPointerMove={handlePointerMove} className="mg-obs-map" style={{ aspectRatio: '1 / 1' }}>
            {mapSvg}
            {tooltipPortal}
          </div>

          <div className="mg-obs-small">
            <span className="mg-small mg-muted">Estados pequenos:</span>
            {SMALL_UF_SHORTCUTS.map((uf) => {
              const agg = data?.[uf];
              const suficiente = agg && agg.score !== null && !isPart;
              return (
                <button
                  key={uf}
                  type="button"
                  className={cx('mg-obs-uf', selectedUf === uf && 'is-on')}
                  onClick={() => selectState(uf)}
                >
                  <b>{uf}</b> {suficiente ? formatNumber(agg!.score!) : ''}
                </button>
              );
            })}
          </div>

          {isPart ? (
          <div className="mg-obs-legend">
            {PART_FAIXAS.map((f) => (
              <span key={f.label} className="mg-obs-lg">
                <i style={{ background: `var(--level-${f.level})` }} />
                <b>{f.label}</b>
                <small>avaliações</small>
              </span>
            ))}
            <span className="mg-obs-lg is-na">
              <i className="hatch" />
              <b>Nenhuma</b>
              <small>avaliação</small>
            </span>
          </div>
          ) : (
          <div className="mg-obs-legend">
            {LEVELS.map((lvl) => (
              <button
                key={lvl}
                type="button"
                className="mg-obs-lg"
                aria-pressed={highlightLevel === lvl}
                onClick={() => setHighlightLevel((h) => (h === lvl ? null : lvl))}
              >
                <i style={{ background: `var(--level-${lvl})` }} />
                <b title={LEVEL_LABELS[lvl]}>{lvl} {lvl === 4 ? 'Ger. Quant.' : LEVEL_LABELS[lvl]}</b>
                <small>{levelRange(lvl)}</small>
              </button>
            ))}
            <span className="mg-obs-lg is-na">
              <i className="hatch" />
              <b>Sem média</b>
              <small>menos de 5 avaliações</small>
            </span>
          </div>
          )}
        </>
      )}
    </div>
  );
}

function levelRange(lvl: Level): string {
  const ranges: Record<Level, string> = { 0: '< 0,50', 1: '0,50–0,99', 2: '1,00–1,49', 3: '1,50–1,99', 4: '2,00–2,49', 5: '≥ 2,50' };
  return ranges[lvl];
}

function useMemoTableRows(data: Record<string, UfAgg> | undefined, locations: { uf: string; name: string }[]): TableRow[] {
  return useMemo(() => {
    if (!data) return [];
    return locations.map((loc) => {
      const agg = data[loc.uf];
      return {
        uf: loc.uf,
        nome: loc.name,
        regiao: REGIAO_POR_UF[loc.uf] ?? '—',
        n: agg ? agg.n : 0, // null = "menos de 5": não trocar por 0
        score: agg?.score ?? null,
        level: agg?.level ?? null,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, locations]);
}

function sortRows(rows: TableRow[], sort: { key: SortKey; dir: 'asc' | 'desc' }): TableRow[] {
  const sorted = [...rows].sort((a, b) => {
    let cmp = 0;
    if (sort.key === 'uf') cmp = a.nome.localeCompare(b.nome);
    else if (sort.key === 'regiao') cmp = a.regiao.localeCompare(b.regiao);
    else if (sort.key === 'n') cmp = countSortValue(a.n) - countSortValue(b.n);
    else cmp = (a.score ?? -1) - (b.score ?? -1);
    return sort.dir === 'asc' ? cmp : -cmp;
  });
  return sorted;
}
