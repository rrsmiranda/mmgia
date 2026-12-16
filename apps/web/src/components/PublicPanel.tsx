/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Check, ChevronDown, Clock, Database, Gauge, Grid3x3, Info, Link2, Lock, Map as MapIcon, SlidersHorizontal, UserRound, Cpu, X } from 'lucide-react';
import RadarChart, { type RadarAxis } from './RadarChart';
import { DimensionId, DIMENSIONS, LIST_PRACTICES, type ScoreLevel } from '@mmgia/shared/types';
import { getAllDimensionScores, getGlobalScore, getMaturityLevel } from '@mmgia/shared/scoring';
import { fetchPublicLegalRefs, type LegalRefsByPractice } from '@mmgia/shared/legalRefsApi';
import { Agg, K_MIN, ObsFilters, belowK, countLabel, countSortValue, evaluationsLabel, hasAny, insights, type MaskedCount } from '@mmgia/shared/observatory';
import {
  fetchAggregate,
  fetchByRegion,
  fetchByUf,
  fetchCompareBy,
  fetchFilterCounts,
  fetchLatestPeriodo,
  fetchLevelDistribution,
  fetchMonthly,
  fetchPractices,
  fetchIaGovernanca,
  fetchFundamentais,
  type IaGovernanca,
  type PracticeStat,
} from '@mmgia/shared/painelApi';
import {
  AREAS_PRIVADAS,
  AREAS_PUBLICAS,
  AREAS_TERCEIRO,
  Area,
  Esfera,
  ESFERAS,
  Poder,
  REGIAO_POR_UF,
  RELACOES_IA,
  RelacaoIA,
  Regiao,
  Setor,
  SETORES,
  UF_NOMES,
  rotuloArea,
} from '@mmgia/shared/taxonomy';
import {
  Banner,
  BrazilMap,
  Button,
  Card,
  CardBody,
  CardHeader,
  DIMENSION_ICONS,
  DIMENSION_ORDER,
  DataTable,
  DimensionTag,
  DsRoot,
  Field,
  KpiCard,
  LEVEL_LABELS,
  LevelBadge,
  NPLF,
  Page,
  PageHeader,
  RiskBadge,
  Segmented,
  Select,
  cx,
  formatNumber,
  type Column,
  type Level,
} from '@mmgia/shared/design-system';

type MapMetric = 'global' | DimensionId;
type Granularity = 'uf' | 'regiao';
type CompareTab = 'setor_porte' | 'esfera' | 'area' | 'relacaoIA';

const PODERES: { id: Poder; label: string }[] = [
  { id: 'executivo', label: 'Executivo' },
  { id: 'judiciario', label: 'Judiciário' },
  { id: 'legislativo', label: 'Legislativo' },
];
const PORTES = ['Micro', 'Pequena', 'Média', 'Grande'];

function areaOptionsFor(setor: Setor | undefined): { id: string; label: string }[] {
  if (setor === 'publico') return AREAS_PUBLICAS.map((a) => ({ id: a.id, label: a.label }));
  if (setor === 'privado') return AREAS_PRIVADAS.map((a) => ({ id: a.id, label: a.label }));
  if (setor === 'terceiro') return AREAS_TERCEIRO.map((a) => ({ id: a.id, label: a.label }));
  return [];
}

// ===== Estado <-> URL (seção 2 do prompt: compartilhável, sem poluir o histórico) =====

interface PanelState {
  filters: ObsFilters;
  uf: string | null;
  mapMetric: MapMetric;
  granularity: Granularity;
}

const FILTER_KEYS: (keyof ObsFilters)[] = ['setor', 'esfera', 'area', 'poder', 'relacaoIA', 'porte', 'regiao', 'periodo'];

function readUrlState(): PanelState {
  if (typeof window === 'undefined') return { filters: {}, uf: null, mapMetric: 'global', granularity: 'uf' };
  const params = new URLSearchParams(window.location.search);
  const filters: ObsFilters = {};
  for (const key of FILTER_KEYS) {
    const v = params.get(key);
    if (v) (filters as Record<string, string>)[key] = v;
  }
  const dim = params.get('dim');
  const mapMetric: MapMetric = dim && DIMENSION_ORDER.includes(dim as DimensionId) ? (dim as DimensionId) : 'global';
  return {
    filters,
    uf: params.get('uf'),
    mapMetric,
    granularity: params.get('g') === 'regiao' ? 'regiao' : 'uf',
  };
}

function writeUrlState(state: PanelState) {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const v = state.filters[key];
    if (v) params.set(key, v);
  }
  if (state.uf) params.set('uf', state.uf);
  if (state.mapMetric !== 'global') params.set('dim', state.mapMetric);
  if (state.granularity !== 'uf') params.set('g', state.granularity);
  const qs = params.toString();
  window.history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname);
}

function metricAgg(agg: Agg, metric: MapMetric): { score: number | null; level: number | null; n: MaskedCount } {
  if (agg.score === null || agg.dims === null) return { score: null, level: null, n: agg.n };
  if (metric === 'global') return { score: agg.score, level: agg.level, n: agg.n };
  const v = agg.dims[metric];
  return { score: v, level: getMaturityLevel(v).num, n: agg.n };
}

function recorteLabel(filters: ObsFilters): string {
  const parts: string[] = [];
  if (filters.setor) parts.push(SETORES.find((s) => s.id === filters.setor)?.label ?? filters.setor);
  if (filters.esfera) parts.push(ESFERAS.find((e) => e.id === filters.esfera)?.label ?? filters.esfera);
  if (filters.area) parts.push(rotuloArea(filters.setor ?? '', filters.area) ?? filters.area);
  if (filters.poder) parts.push(PODERES.find((p) => p.id === filters.poder)?.label ?? filters.poder);
  if (filters.relacaoIA) parts.push(RELACOES_IA.find((r) => r.id === filters.relacaoIA)?.label ?? filters.relacaoIA);
  if (filters.porte) parts.push(filters.porte);
  return parts.length > 0 ? parts.join(' · ') : 'Brasil';
}

export default function PublicPanel({ onStartAssessment }: { onStartAssessment?: () => void } = {}) {
  const initial = useMemo(readUrlState, []);
  const [filters, setFilters] = useState<ObsFilters>(initial.filters);
  const [uf, setUf] = useState<string | null>(initial.uf);
  const [mapMetric, setMapMetric] = useState<MapMetric>(initial.mapMetric);
  const [granularity, setGranularity] = useState<Granularity>(initial.granularity);
  const [showDetails, setShowDetails] = useState(false);
  const [compareTab, setCompareTab] = useState<CompareTab>('setor_porte');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [mapView, setMapView] = useState<'map' | 'table'>('map');
  const [mapVariant, setMapVariant] = useState<'maturidade' | 'participacao'>('maturidade');
  const [evoModo, setEvoModo] = useState<'score' | 'participacao'>('score');
  const [linkCopiado, setLinkCopiado] = useState(false);

  useEffect(() => {
    writeUrlState({ filters, uf, mapMetric, granularity });
  }, [filters, uf, mapMetric, granularity]);

  // ===== Dados — vêm sempre de painelApi.ts (RPCs no banco), nunca agregados aqui =====

  const emptyAgg: Agg = { n: 0, score: null, level: null, dims: null };
  const [totalNacional, setTotalNacional] = useState<MaskedCount>(0);
  const [atualizadoEm, setAtualizadoEm] = useState('—');
  const [scopedAgg, setScopedAgg] = useState<Agg>(emptyAgg);
  const [brasilAgg, setBrasilAgg] = useState<Agg>(emptyAgg);
  const [byUfAgg, setByUfAgg] = useState<Record<string, Agg>>({});
  const [byRegionAgg, setByRegionAgg] = useState<Record<string, Agg>>({});
  const [dist, setDist] = useState<number[] | null>(null);
  const [monthlyData, setMonthlyData] = useState<{ mes: string; n: MaskedCount; score: number | null }[]>([]);
  const [practices, setPractices] = useState<PracticeStat[]>([]);
  const [filterCounts, setFilterCounts] = useState<Record<string, Record<string, number>>>({});
  const [compareRows, setCompareRows] = useState<{ grupo: string; agg: Agg; section?: string }[]>([]);
  const [iaRows, setIaRows] = useState<IaGovernanca[]>([]);
  const [fundamentais, setFundamentais] = useState<number | null>(null);

  // Constantes do Brasil inteiro (sem filtro nenhum) — buscadas uma única vez.
  useEffect(() => {
    fetchAggregate({}).then((a) => setTotalNacional(a.n));
    fetchLatestPeriodo().then((p) => setAtualizadoEm(p ?? '—'));
  }, []);

  // Recorte sem UF (base do mapa, dos filtros desabilitados e do "Brasil" de comparação).
  useEffect(() => {
    fetchByUf(filters).then(setByUfAgg);
    fetchByRegion(filters).then(setByRegionAgg);
    fetchAggregate(filters).then(setBrasilAgg);
    fetchFilterCounts(filters).then(setFilterCounts);
  }, [JSON.stringify(filters)]);

  // Recorte com UF (se houver) — o que o painel lateral do mapa, a distribuição por nível e a evolução mensal mostram.
  useEffect(() => {
    const scopeFilters = uf ? { ...filters, uf } : filters;
    fetchAggregate(scopeFilters).then(setScopedAgg);
    fetchLevelDistribution(scopeFilters).then(setDist);
    fetchMonthly(scopeFilters, 12).then(setMonthlyData);
    fetchPractices(scopeFilters).then(setPractices);
    fetchIaGovernanca(scopeFilters).then(setIaRows);
    fetchFundamentais(scopeFilters).then(setFundamentais);
  }, [JSON.stringify(filters), uf]);

  // Comparativos — depende também de qual aba de agrupamento está selecionada.
  useEffect(() => {
    const scopeFilters = uf ? { ...filters, uf } : filters;
    if (compareTab === 'setor_porte') {
      Promise.all([
        fetchCompareBy(scopeFilters, 'setor').then((rows) => rows.map((r) => ({ ...r, section: 'Setor' }))),
        fetchCompareBy(scopeFilters, 'porte').then((rows) => rows.map((r) => ({ ...r, section: 'Porte' }))),
      ]).then(([a, b]) => setCompareRows([...a, ...b]));
    } else {
      fetchCompareBy(scopeFilters, compareTab).then((rows) => setCompareRows(rows.map((r) => ({ ...r, section: undefined }))));
    }
  }, [JSON.stringify(filters), uf, compareTab]);

  const mapData = useMemo(() => {
    const out: Record<string, { score: number | null; level: number | null; n: MaskedCount }> = {};
    for (const code of Object.keys(byUfAgg)) {
      const base = granularity === 'uf' ? byUfAgg[code] : byRegionAgg[REGIAO_POR_UF[code]];
      out[code] = metricAgg(base, mapMetric);
    }
    return out;
  }, [byUfAgg, byRegionAgg, granularity, mapMetric]);

  const ufsInsuficientes = Object.values(byUfAgg).filter((a) => a.score === null).length;
  const showLowDataWarning = granularity === 'uf' && !uf && ufsInsuficientes > 13 && mapVariant === 'maturidade';

  const label = recorteLabel(filters);
  const nomeUf = uf ? UF_NOMES[uf] : undefined;
  const regiaoUf = uf ? REGIAO_POR_UF[uf] : undefined;

  const frasesInsights = useMemo(() => {
    return insights(scopedAgg, {
      recorteLabel: label,
      uf: uf ?? undefined,
      nomeUf,
      brasil: brasilAgg,
      porUf: byUfAgg,
      nomeEstado: (code) => UF_NOMES[code] ?? code,
    });
  }, [scopedAgg, label, uf, nomeUf, brasilAgg, byUfAgg]);

  const dimensaoMaisBaixa = useMemo(() => {
    if (!scopedAgg.dims) return null;
    return DIMENSION_ORDER.reduce((a, b) => (scopedAgg.dims![b] < scopedAgg.dims![a] ? b : a));
  }, [scopedAgg]);

  const estadosComDados = Object.values(byUfAgg).filter((a) => hasAny(a.n)).length;

  // ===== Filtros =====

  const FILTER_COUNT_FIELD: Record<string, string> = { setor: 'setor', esfera: 'esfera', area: 'area', poder: 'poder', relacaoIA: 'relacao_ia', porte: 'porte', regiao: 'regiao' };

  const handleFilterChange = (key: keyof ObsFilters, value: string) => {
    setFilters((f) => {
      const next = { ...f };
      if (value) (next as Record<string, string>)[key] = value;
      else delete next[key];
      if (key === 'setor') {
        delete next.esfera;
        delete next.area;
        delete next.poder;
      }
      return next;
    });
  };

  const optionDisabled = (key: keyof ObsFilters, value: string): boolean => {
    const field = FILTER_COUNT_FIELD[key] ?? key;
    return (filterCounts[field]?.[value] ?? 0) < K_MIN;
  };

  const removeFilter = (key: keyof ObsFilters) => {
    setFilters((f) => {
      const next = { ...f };
      delete next[key];
      if (key === 'setor') {
        delete next.esfera;
        delete next.area;
        delete next.poder;
      }
      return next;
    });
  };

  const clearAll = () => {
    setFilters({});
    setUf(null);
  };

  const activeChips: { key: keyof ObsFilters; label: string }[] = [];
  if (filters.setor) activeChips.push({ key: 'setor', label: SETORES.find((s) => s.id === filters.setor)!.label });
  if (filters.esfera) activeChips.push({ key: 'esfera', label: ESFERAS.find((e) => e.id === filters.esfera)!.label });
  if (filters.area) activeChips.push({ key: 'area', label: rotuloArea(filters.setor ?? '', filters.area) ?? filters.area });
  if (filters.poder) activeChips.push({ key: 'poder', label: PODERES.find((p) => p.id === filters.poder)!.label });
  if (filters.relacaoIA) activeChips.push({ key: 'relacaoIA', label: RELACOES_IA.find((r) => r.id === filters.relacaoIA)!.label });
  if (filters.porte) activeChips.push({ key: 'porte', label: filters.porte });
  if (filters.regiao) activeChips.push({ key: 'regiao', label: `Região ${filters.regiao}` });

  const hasAnyFilter = activeChips.length > 0 || !!uf;
  const nFiltros = activeChips.length + (uf ? 1 : 0);
  // Com menos de 5 avaliações no país inteiro, nada além de contagens pode aparecer:
  // a página vira o estado "em formação" em vez de uma lista de "dados insuficientes".
  const emFormacao = belowK(totalNacional);
  const pctNivel3 = dist ? dist.slice(3).reduce((a, b) => a + b, 0) : null;
  const iaUso = iaRows.find((r) => r.grupo === 'usa_ou_desenvolve') ?? null;
  const copiarLink = () => {
    navigator.clipboard?.writeText(window.location.href).then(() => {
      setLinkCopiado(true);
      window.setTimeout(() => setLinkCopiado(false), 2000);
    });
  };
  const irPara = (id: string) => {
    const reduz = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduz ? 'auto' : 'smooth', block: 'start' });
  };

  return (
    <DsRoot>
      <Page>
        <div className="mg-obs">
          {/* CABEÇALHO */}
          <PageHeader
            eyebrow="Dados consolidados · Brasil"
            title="Observatório Nacional de Maturidade em Governança de IA"
            description="Como as organizações brasileiras se autoavaliam em governança de inteligência artificial."
            actions={
              <div className="mg-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                <Button variant="secondary" size="sm" icon={linkCopiado ? Check : Link2} onClick={copiarLink}>{linkCopiado ? 'Link copiado' : 'Copiar link deste recorte'}</Button>
                <Button variant="secondary" size="sm" icon={Info} onClick={() => { setShowDetails(true); irPara('obs-como-ler'); }}>Como ler</Button>
              </div>
            }
          />
          <p className="mg-obs-meta mg-small mg-muted" style={{ marginBottom: 'var(--space-3)' }}>
            <span>{evaluationsLabel(totalNacional, 'autoavaliação')}</span>
            <span>·</span>
            <span>Atualizado em {atualizadoEm}</span>
            <span>·</span>
            <span>Autoavaliação: não constitui certificação</span>
          </p>

          {emFormacao ? (
            <ObservatorioEmFormacao total={totalNacional} byRegion={byRegionAgg} onStart={onStartAssessment} />
          ) : (
          <>
          {/* NÚMEROS DO RECORTE — o que importa, logo no topo */}
          <div className="mg-obs-kpis4 mg-obs-kpis5">
            <KpiCard label="Avaliações" value={countLabel(scopedAgg.n)}
              meta={uf ? nomeUf : `${estadosComDados} ${estadosComDados === 1 ? 'estado' : 'estados'} com dados`} />
            <KpiCard label="Score médio" value={scopedAgg.score !== null ? formatNumber(scopedAgg.score) : '—'} unit={scopedAgg.score !== null ? '/ 3' : undefined}
              meta={scopedAgg.level !== null ? `Nível ${scopedAgg.level} · ${LEVEL_LABELS[scopedAgg.level as Level]}` : '—'} />
            <KpiCard label="No nível 3 ou acima" value={pctNivel3 !== null ? `${formatNumber(pctNivel3, 0)}%` : '—'}
              meta={pctNivel3 !== null ? 'Definido, Gerenciado Quant. ou Otimizado' : '—'} />
            <KpiCard label="Dimensão mais baixa" value={dimensaoMaisBaixa ? <span className="mg-row" style={{ gap: 6 }}><DimensionTag dimension={dimensaoMaisBaixa} short /></span> : '—'}
              meta={dimensaoMaisBaixa && scopedAgg.dims ? `${formatNumber(scopedAgg.dims[dimensaoMaisBaixa])} / 3` : '—'} />
            <KpiCard label="Usam IA sem governança" value={iaUso && iaUso.pct !== null ? `${formatNumber(iaUso.pct, 0)}%` : '—'}
              meta={iaUso && iaUso.pct !== null ? 'das que usam ou desenvolvem IA estão no nível 0 ou 1' : 'menos de 5 que usam IA neste recorte'} />
          </div>

          {/* FILTROS — recolhidos; no celular abrem numa gaveta */}
          <Card className="mg-obs-filters">
            <div className="mg-obs-frow mg-obs-frow--top">
              <Button variant="secondary" icon={SlidersHorizontal} onClick={() => setFiltersOpen((v) => !v)} aria-expanded={filtersOpen} aria-controls="obs-fpanel">
                Filtros{nFiltros > 0 && <span className="mg-badge mg-badge--neutral" style={{ height: 20, marginLeft: 4 }}>{nFiltros}</span>}
              </Button>
              {hasAnyFilter ? (
                <>
                  {activeChips.map((c) => (
                    <span className="mg-obs-chip" key={c.key}>
                      {c.label}
                      <button type="button" aria-label={`Remover filtro ${c.label}`} onClick={() => removeFilter(c.key)}><X size={14} aria-hidden="true" /></button>
                    </span>
                  ))}
                  {uf && (
                    <span className="mg-obs-chip">
                      Estado: {UF_NOMES[uf] ?? uf}
                      <button type="button" aria-label="Remover filtro de estado" onClick={() => setUf(null)}><X size={14} aria-hidden="true" /></button>
                    </span>
                  )}
                  <button type="button" className="mg-obs-count" style={{ background: 'none', border: 0, cursor: 'pointer', textDecoration: 'underline', color: 'var(--brand)' }} onClick={clearAll}>Limpar filtros</button>
                </>
              ) : (
                <span className="mg-small mg-muted">Nenhum filtro aplicado.</span>
              )}
              <label className="mg-obs-inlinesel">
                <span>Região</span>
                <select value={filters.regiao ?? ''} onChange={(e) => handleFilterChange('regiao', e.target.value)}>
                  <option value="">Todas</option>
                  {(['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'] as Regiao[]).map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
              </label>
              <Segmented<'12m' | 'ano' | 'tudo'>
                label="Período"
                value={filters.periodo ?? 'tudo'}
                onChange={(v) => handleFilterChange('periodo', v === 'tudo' ? '' : v)}
                options={[{ value: '12m', label: '12 meses' }, { value: 'ano', label: 'Ano' }, { value: 'tudo', label: 'Desde o início' }]}
              />
              <span className="mg-spacer" />
              <span className="mg-obs-count"><b>{countLabel(scopedAgg.n)}</b> {scopedAgg.n === 1 ? 'avaliação' : 'avaliações'} neste recorte</span>
              <Button variant="secondary" size="sm" onClick={() => irPara('obs-comparar')}>Comparar com outro recorte</Button>
            </div>

            {filtersOpen && (
            <>
            <div className="mg-obs-fbackdrop" aria-hidden="true" onClick={() => setFiltersOpen(false)} />
            <div id="obs-fpanel" className="mg-obs-fpanel" role="group" aria-label="Filtros do observatório">
            <div className="mg-obs-fpanel-head">
              <p className="mg-title">Filtros</p>
              <Button variant="ghost" size="sm" onClick={clearAll}>Limpar</Button>
            </div>
            <div className="mg-obs-fgrid">
              <FilterSelect label="Setor" value={filters.setor ?? ''} onChange={(v) => handleFilterChange('setor', v)}
                options={SETORES.map((s) => ({ id: s.id, label: s.label }))} optionDisabled={(v) => optionDisabled('setor', v)} />
              <FilterSelect label="Esfera" value={filters.esfera ?? ''} onChange={(v) => handleFilterChange('esfera', v)}
                disabled={filters.setor !== 'publico'}
                options={ESFERAS.map((e) => ({ id: e.id, label: e.label }))} optionDisabled={(v) => optionDisabled('esfera', v)} />
              <FilterSelect label="Área" value={filters.area ?? ''} onChange={(v) => handleFilterChange('area', v)}
                disabled={!filters.setor || filters.setor === 'outro'}
                options={areaOptionsFor(filters.setor)} optionDisabled={(v) => optionDisabled('area', v)} />
              <FilterSelect label="Poder" value={filters.poder ?? ''} onChange={(v) => handleFilterChange('poder', v)}
                disabled={filters.setor !== 'publico'}
                options={PODERES.map((p) => ({ id: p.id, label: p.label }))} optionDisabled={(v) => optionDisabled('poder', v)} />
              <FilterSelect label="Relação com IA" value={filters.relacaoIA ?? ''} onChange={(v) => handleFilterChange('relacaoIA', v)}
                options={RELACOES_IA.map((r) => ({ id: r.id, label: r.label }))} optionDisabled={(v) => optionDisabled('relacaoIA', v)} />
              <FilterSelect label="Porte" value={filters.porte ?? ''} onChange={(v) => handleFilterChange('porte', v)}
                options={PORTES.map((p) => ({ id: p, label: p }))} optionDisabled={(v) => optionDisabled('porte', v)} />
            </div>

            <div className="mg-obs-fpanel-foot">
              <Button variant="primary" fullWidth onClick={() => setFiltersOpen(false)}>Ver {evaluationsLabel(scopedAgg.n)}</Button>
            </div>
            </div>
            </>
            )}
          </Card>

          {/* MENU DE SEÇÕES */}
          <nav className="mg-obs-secnav" aria-label="Seções do observatório">
            <button type="button" onClick={() => irPara('obs-mapa')}><MapIcon size={16} aria-hidden="true" />Mapa</button>
            <button type="button" onClick={() => irPara('obs-voce')}><UserRound size={16} aria-hidden="true" />Sua organização</button>
            <button type="button" onClick={() => irPara('obs-ia')}><Cpu size={16} aria-hidden="true" />Uso de IA</button>
            <button type="button" onClick={() => irPara('obs-evolucao')}><Clock size={16} aria-hidden="true" />Evolução</button>
            <button type="button" onClick={() => irPara('obs-comparar')}><BarChart3 size={16} aria-hidden="true" />Comparativos</button>
            <button type="button" onClick={() => irPara('obs-praticas')}><Grid3x3 size={16} aria-hidden="true" />Práticas</button>
            <button type="button" onClick={() => irPara('obs-dados')}><Database size={16} aria-hidden="true" />Sobre os dados</button>
          </nav>

          {/* MAPA */}
          <Card className="mg-obs-mapsec" id="obs-mapa">
            <div className="mg-obs-mhead">
              <div>
                <p className="mg-eyebrow">Mapa interativo</p>
                <h2 className="mg-h3" style={{ marginTop: 4 }}>{mapVariant === 'participacao' ? 'Participação por estado' : 'Maturidade por estado'}</h2>
              </div>
              <div className="mg-row" style={{ gap: 12, flexWrap: 'wrap' }}>
                <Segmented<'maturidade' | 'participacao'>
                  label="O que o mapa mostra"
                  value={mapVariant}
                  onChange={(v) => { setMapVariant(v); if (v === 'participacao') setMapView('map'); }}
                  options={[{ value: 'maturidade', label: 'Maturidade' }, { value: 'participacao', label: 'Participação' }]}
                />
                {mapVariant === 'maturidade' && (
                <Segmented<MapMetric>
                  label="Métrica do mapa"
                  value={mapMetric}
                  onChange={(m) => { setMapMetric(m); setMapView('table'); }}
                  options={[
                    { value: 'global', label: 'Score global', icon: Gauge },
                    ...DIMENSION_ORDER.map((id) => ({ value: id, label: DIMENSIONS[id].shortName, icon: DIMENSION_ICONS[id] })),
                  ]}
                />
                )}
                <Segmented<Granularity>
                  label="Granularidade do mapa"
                  value={granularity}
                  onChange={setGranularity}
                  options={[{ value: 'uf', label: 'Estados' }, { value: 'regiao', label: 'Regiões' }]}
                />
              </div>
            </div>

            {showLowDataWarning && (
              <div className="mg-row" style={{ gap: 10, alignItems: 'center', padding: '10px 14px', marginBottom: 16, background: 'var(--surface-sunken)', borderRadius: 'var(--radius-md)', border: '1px solid var(--surface-deep)' }}>
                <Lock className="mg-ico mg-ico-sm" aria-hidden="true" style={{ color: 'var(--text-muted)' }} />
                <span className="mg-small mg-muted">Poucos dados por estado neste recorte.</span>
                <Button variant="ghost" size="sm" onClick={() => setGranularity('regiao')}>Ver por região?</Button>
              </div>
            )}

            <div className="mg-obs-mgrid">
              <BrazilMap mode="heatmap" data={mapData} selectedUf={uf} onSelectUf={setUf} metricLabel={mapMetric === 'global' ? 'Score global' : DIMENSIONS[mapMetric].shortName}
                variant={mapVariant} view={mapView} onViewChange={setMapView} />

              <div className="mg-obs-panel" aria-live="polite">
                {uf ? (
                  <nav className="mg-an-crumb" aria-label="Navegação do recorte">
                    <a href="#" onClick={(e) => { e.preventDefault(); setUf(null); }}>Brasil</a>
                    {regiaoUf && <> › <span>{regiaoUf}</span></>}
                    {' › '}<span aria-current="page">{nomeUf}</span>
                    <Button variant="ghost" size="sm" iconOnly icon={X} aria-label="Limpar estado selecionado" onClick={() => setUf(null)} style={{ marginLeft: 8 }} />
                  </nav>
                ) : (
                  <p className="mg-eyebrow">Recorte atual</p>
                )}
                <p className="mg-title" style={{ marginTop: uf ? 8 : 4, fontSize: 20 }}>{uf ? `${nomeUf} (${uf})` : label}</p>

                {scopedAgg.score !== null && scopedAgg.level !== null ? (
                  <>
                    <div className="mg-row" style={{ gap: 12, alignItems: 'baseline', marginTop: 8 }}>
                      <span style={{ fontFamily: 'var(--mg-font-mono)', fontWeight: 800, fontSize: 36 }}>{formatNumber(scopedAgg.score)} <small style={{ fontSize: 16, color: 'var(--text-muted)' }}>/ 3</small></span>
                      <LevelBadge level={scopedAgg.level as Level} />
                    </div>
                    <p className="mg-small mg-muted" style={{ marginTop: 4 }}>{evaluationsLabel(scopedAgg.n, 'autoavaliação')} · {getMaturityLevel(scopedAgg.score).risk}</p>

                    <p className="mg-label" style={{ marginTop: 20 }}>Dimensões</p>
                    <div className="mg-bars" style={{ marginTop: 8 }}>
                      {DIMENSION_ORDER.map((id) => (
                        <DimensionBarRow key={id} id={id} value={scopedAgg.dims![id]} brasilValue={uf ? brasilAgg.dims?.[id] ?? null : null} />
                      ))}
                    </div>
                    {uf && <p className="mg-obs-leg2"><span className="r" /> Brasil</p>}

                    {dist && (
                      <>
                        <p className="mg-label" style={{ marginTop: 20 }}>Organizações por nível</p>
                        <div className="mg-obs-stack" style={{ marginTop: 8 }}>
                          {dist.map((pct, lvl) => <span key={lvl} style={{ width: `${pct}%`, background: `var(--level-${lvl})` }} />)}
                        </div>
                        <ul className="mg-obs-distlist">
                          {dist.map((pct, lvl) => (
                            <li key={lvl}>
                              <i style={{ background: `var(--level-${lvl})` }} />
                              <span title={LEVEL_LABELS[lvl as Level]}>{lvl} · {nivelCurto(lvl as Level)}</span>
                              <b>{formatNumber(pct, 0)}%</b>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}

                    {frasesInsights.length > 0 && (
                      <>
                        <p className="mg-label" style={{ marginTop: 20 }}>O que os dados mostram</p>
                        <ul className="mg-obs-ins" style={{ marginTop: 8 }}>
                          {frasesInsights.map((frase) => (
                            <li key={frase}>
                              <Info className="mg-ico mg-ico-sm" aria-hidden="true" />
                              <span dangerouslySetInnerHTML={{ __html: frase.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>') }} />
                            </li>
                          ))}
                        </ul>
                        <p className="mg-small mg-muted" style={{ marginTop: 8 }}>Frases geradas automaticamente a partir dos dados agregados.</p>
                      </>
                    )}
                  </>
                ) : (
                  <p className="mg-small mg-muted" style={{ marginTop: 12 }}>Dados insuficientes · menos de 5 avaliações neste recorte.</p>
                )}
              </div>
            </div>
          </Card>

          {/* SUA ORGANIZAÇÃO × RECORTE — comparação feita só no navegador */}
          <SuaOrganizacaoCard recorte={scopedAgg} dist={dist} recorteLabel={uf ? (nomeUf ?? uf) : label} onStart={onStartAssessment} />

          {/* USO DE IA + EVOLUÇÃO */}
          <div className="mg-grid mg-obs-pair" style={{ ['--cols-d' as string]: 'minmax(0,1fr) minmax(0,1fr)', ['--cols-t' as string]: '1fr', ['--cols-m' as string]: '1fr' }}>
            <UsoIaCard rows={iaRows} />
            <Card id="obs-evolucao">
              <CardHeader title="Evolução" actions={
                <Segmented<'score' | 'participacao'> label="Série da evolução" value={evoModo} onChange={setEvoModo}
                  options={[{ value: 'score', label: 'Score médio' }, { value: 'participacao', label: 'Participação' }]} />
              } />
              <CardBody>
                {evoModo === 'score' ? <TrendChart data={monthlyData} /> : <ParticipacaoChart data={monthlyData} />}
              </CardBody>
            </Card>
          </div>

          {/* COMPARAR RECORTES (A × B) */}
          <CompararRecortesCard aggA={scopedAgg} labelA={uf ? (nomeUf ?? uf) : label} />

          {/* COMPARATIVOS — largura total, para o radar ter mais espaço */}
          <Card className="mg-obs-cmpcard" id="obs-comparativos">
            <CardHeader title="Comparativos por grupo" actions={
              <Segmented<CompareTab>
                label="Agrupar comparativos por"
                value={compareTab}
                onChange={setCompareTab}
                options={[
                  { value: 'setor_porte', label: 'Setor e porte' },
                  { value: 'esfera', label: 'Esfera' },
                  { value: 'area', label: 'Área' },
                  { value: 'relacaoIA', label: 'Relação com IA' },
                ]}
              />
            } />
            <CardBody>
              {belowK(scopedAgg.n) ? (
                <p className="mg-small mg-muted">Este recorte tem menos de 5 avaliações. Amplie os filtros para ver os dados.</p>
              ) : (
                <CompareRadarPanel key={compareTab} rows={compareRows} />
              )}
            </CardBody>
          </Card>

          {/* PRÁTICAS — as 45 práticas no recorte (painel_practices, k >= 5) */}
          <Card id="obs-praticas" className="mg-obs-blk">
            <CardHeader title={`Práticas no recorte · ${uf ? nomeUf : label}`} />
            <CardBody>
              <PracticesPanel stats={practices} fundamentais={fundamentais} />
            </CardBody>
          </Card>

          {/* NORMAS + SOBRE OS DADOS */}
          <div className="mg-grid mg-obs-pair" style={{ ['--cols-d' as string]: 'minmax(0,1fr) minmax(0,1fr)', ['--cols-t' as string]: '1fr', ['--cols-m' as string]: '1fr' }}>
            <NormasCard stats={practices} />
            <SobreDadosCard total={totalNacional} atualizadoEm={atualizadoEm} />
          </div>

          </>
          )}

          {/* COMO LER */}
          <details id="obs-como-ler" className="mg-obs-how mg-card" open={showDetails} onToggle={(e) => setShowDetails(e.currentTarget.open)}>
            <summary>
              <Info className="mg-ico" aria-hidden="true" />
              <span className="mg-title">Como ler este painel</span>
              <ChevronDown className="chev mg-ico mg-ico-sm" aria-hidden="true" />
            </summary>
            <div className="mg-obs-howbody">
              <div>
                <p className="mg-small">
                  Cada prática é respondida numa escala NPLF (Nulo = 0, Parcial = 1, Larga = 2, Total = 3). O score de cada
                  dimensão é a média das práticas respondidas; o score global é a média ponderada das 5 dimensões.
                </p>
                <p className="mg-small" style={{ marginTop: 12 }}>
                  Por sigilo estatístico, nenhum grupo — estado, região, setor, porte, mês ou qualquer combinação de filtros —
                  tem média calculada com menos de 5 avaliações: nesses casos a média aparece como "—" e só a contagem é
                  mostrada. Toda avaliação tem as 45 práticas respondidas, e as notas são recalculadas no próprio banco.
                </p>
              </div>
              <ul className="mg-obs-lv">
                {([0, 1, 2, 3, 4, 5] as Level[]).map((lvl) => (
                  <li key={lvl}>
                    <LevelBadge level={lvl} />
                    <span className="mg-small mg-muted">{levelRangeLabel(lvl)}</span>
                    <RiskBadge level={lvl} />
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </div>
      </Page>
    </DsRoot>
  );
}

// ===== Subcomponentes locais =====

function FilterSelect({ label, value, onChange, options, optionDisabled, disabled }: {
  label: string; value: string; onChange: (v: string) => void;
  options: { id: string; label: string }[]; optionDisabled: (v: string) => boolean; disabled?: boolean;
}) {
  return (
    <Field label={label}>
      {({ id }) => (
        <Select id={id} className="mg-select--sm" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="">Todos</option>
          {options.map((o) => (
            <option key={o.id} value={o.id} disabled={optionDisabled(o.id)}>
              {o.label}{optionDisabled(o.id) ? ' · dados insuficientes' : ''}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

function DimensionBarRow({ id, value, brasilValue }: { id: DimensionId; value: number; brasilValue: number | null }) {
  const pct = Math.min(100, (value / 3) * 100);
  const brasilPct = brasilValue !== null ? Math.min(100, (brasilValue / 3) * 100) : null;
  return (
    <div className="mg-bars-row">
      <DimensionTag dimension={id} short />
      <span className="v">{formatNumber(value)}</span>
      <div className="mg-bar" role="img" aria-label={`${DIMENSIONS[id].shortName}: ${formatNumber(value)} de 3`}>
        <span className="mg-bar-fill" style={{ width: `${pct}%`, background: 'var(--brand)' }} />
        {brasilPct !== null && <span className="mg-obs-ref" style={{ left: `${brasilPct}%` }} aria-hidden="true" />}
      </div>
    </div>
  );
}

interface CompareRow { grupo: string; agg: Agg; section?: string }

function CompareRadarPanel({ rows }: { rows: CompareRow[] }) {
  const withKey = rows.map((r) => ({ ...r, key: r.section ? `${r.section}:${r.grupo}` : r.grupo }));
  const selectable = withKey.filter((r) => r.agg.score !== null);

  const [picked, setPicked] = useState<string[]>(() => selectable.slice(0, 2).map((r) => r.key));

  if (withKey.length === 0) return <p className="mg-small mg-muted">Sem dados para este agrupamento.</p>;

  const togglePick = (key: string) => {
    setPicked((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length < 2) return [...prev, key];
      return [prev[1], key];
    });
  };

  const bySection = new Map<string, typeof withKey>();
  for (const r of withKey) {
    const sec = r.section ?? '';
    bySection.set(sec, [...(bySection.get(sec) ?? []), r]);
  }

  const selectedRows = picked
    .map((key) => withKey.find((r) => r.key === key))
    .filter((r): r is (typeof withKey)[number] => !!r && r.agg.dims !== null);

  return (
    <div>
      <div
        className="mg-obs-radarpick-sections"
        style={{ display: 'grid', gridTemplateColumns: bySection.size > 1 ? 'repeat(auto-fit, minmax(220px, 1fr))' : '1fr', gap: '10px 24px', marginBottom: 12 }}
      >
        {[...bySection.entries()].map(([sec, items]) => (
          <div key={sec || 'all'}>
            {sec && <p className="mg-label" style={{ marginBottom: 6 }}>{sec}</p>}
            <div className="mg-obs-radarpick">
              {items.map((r) => {
                const disabled = r.agg.score === null;
                const on = picked.includes(r.key);
                return (
                  <button
                    key={r.key}
                    type="button"
                    className={cx('mg-obs-uf', on && 'is-on')}
                    disabled={disabled}
                    aria-pressed={on}
                    title={disabled ? 'Dados insuficientes · menos de 5 avaliações' : evaluationsLabel(r.agg.n)}
                    onClick={() => togglePick(r.key)}
                  >
                    {r.grupo} <b>{countLabel(r.agg.n)}</b>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {selectedRows.length === 0 ? (
        <p className="mg-small mg-muted" style={{ marginTop: 8 }}>Selecione até dois grupos acima para comparar.</p>
      ) : (
        <div className="mg-obs-radargrid">
          {selectedRows.map((r) => <RadarGroupCard key={r.key} label={r.grupo} agg={r.agg} />)}
          {selectedRows.length === 1 && (
            <div className="mg-obs-radarcard mg-obs-radarcard--empty">
              <p className="mg-small mg-muted">Selecione outro grupo acima para comparar lado a lado.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function RadarGroupCard({ label, agg }: { label: string; agg: Agg }) {
  const [hoverId, setHoverId] = useState<string | null>(null);

  const axes: RadarAxis[] = DIMENSION_ORDER.map((id) => {
    const value = agg.dims![id];
    const level = getMaturityLevel(value);
    return {
      id,
      label: DIMENSIONS[id].shortName,
      sub: formatNumber(value),
      value,
      title: DIMENSIONS[id].name,
      detail: `${label} · Nível ${level.num} · ${LEVEL_LABELS[level.num]} · ${formatNumber(value)} / 3`,
      ariaLabel: `${DIMENSIONS[id].name} em ${label}: nível ${level.num}, ${LEVEL_LABELS[level.num]}, score ${formatNumber(value)} de 3`,
    };
  });
  return (
    <div className="mg-obs-radarcard">
      <div className="mg-obs-radarcard-head">
        <p className="mg-title" style={{ fontSize: 15 }}>
          {label} <span className="mg-small mg-muted" style={{ fontWeight: 400 }}>· {evaluationsLabel(agg.n)}</span>
        </p>
      </div>
      <RadarChart
        axes={axes}
        highlightId={hoverId}
        onAxisHover={setHoverId}
        ariaLabel={`Radar de dimensões · ${label}`}
        size={320}
      />
      <div className="mg-row" style={{ justifyContent: 'center', gap: 8, marginTop: 4 }}>
        <span style={{ fontFamily: 'var(--mg-font-mono)', fontWeight: 800, fontSize: 20 }}>{formatNumber(agg.score!)}</span>
        <LevelBadge level={agg.level as Level} />
      </div>
    </div>
  );
}

function TrendChart({ data }: { data: { mes: string; n: MaskedCount; score: number | null }[] }) {
  if (data.length === 0 || data.every((d) => d.n === 0)) {
    return <p className="mg-small mg-muted">Sem avaliações nos últimos 12 meses para este recorte.</p>;
  }

  const W = 500, H = 130;
  const chartTop = 10, chartBottom = 90;
  const maxN = Math.max(1, ...data.map((d) => countSortValue(d.n)));
  // Começa depois dos rótulos do eixo (3,0 / 0,0), para o primeiro ponto não ficar por cima deles.
  const stepX = (W - 44) / Math.max(1, data.length - 1);
  const x = (i: number) => 34 + i * stepX;
  const scoreY = (score: number) => chartTop + (1 - score / 3) * (chartBottom - chartTop);

  // Um segmento de linha por trecho contínuo de meses com score — quebra nos pontos nulos.
  const paths: string[] = [];
  let seg: string[] = [];
  data.forEach((d, i) => {
    if (d.score === null) {
      if (seg.length > 1) paths.push(seg.join(' '));
      seg = [];
      return;
    }
    seg.push(`${i === 0 || seg.length === 0 ? 'M' : 'L'}${x(i)},${scoreY(d.score)}`);
  });
  if (seg.length > 1) paths.push(seg.join(' '));

  const lastWithValue = [...data].reverse().find((d) => d.score !== null);
  const lastIndex = lastWithValue ? data.indexOf(lastWithValue) : -1;

  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', overflow: 'visible' }} role="img" aria-label="Evolução do score médio nos últimos 12 meses">
        <line x1="10" y1={chartBottom} x2={W - 10} y2={chartBottom} stroke="var(--surface-deep)" strokeWidth="1" />
        <line x1="10" y1={chartTop} x2={W - 10} y2={chartTop} stroke="var(--surface-deep)" strokeWidth="1" strokeDasharray="3 3" />
        <text x="12" y={chartTop + 8} fill="var(--text-muted)" fontSize="7" fontFamily="var(--mg-font-mono)">3,0</text>
        <text x="12" y={chartBottom - 2} fill="var(--text-muted)" fontSize="7" fontFamily="var(--mg-font-mono)">0,0</text>

        {data.map((d, i) => {
          const barH = (countSortValue(d.n) / maxN) * 14;
          return <rect key={`bar-${d.mes}`} x={x(i) - 4} y={100 - barH} width={8} height={barH} fill="var(--surface-deep)" />;
        })}

        {paths.map((p, i) => <path key={i} d={p} fill="none" stroke="var(--brand)" strokeWidth="2.5" />)}

        {data.map((d, i) =>
          d.score === null ? (
            <circle key={`pt-${d.mes}`} cx={x(i)} cy={chartBottom} r="4" fill="var(--surface-raised)" stroke="var(--brand)" strokeWidth="2" role="img" aria-label={`${d.mes}: sem avaliações suficientes`} />
          ) : (
            <circle key={`pt-${d.mes}`} cx={x(i)} cy={scoreY(d.score)} r={i === lastIndex ? 4.5 : 3} fill={i === lastIndex ? 'var(--brand-accent)' : 'var(--brand)'} stroke="var(--surface-raised)" strokeWidth="1.5" />
          )
        )}
        {lastWithValue && lastIndex >= 0 && (
          <text x={x(lastIndex)} y={scoreY(lastWithValue.score!) - 10} fill="var(--text)" fontSize="9" fontWeight={700} textAnchor="middle" fontFamily="var(--mg-font-mono)">{formatNumber(lastWithValue.score!)}</text>
        )}

        {data.map((d, i) => (
          <text key={`lb-${d.mes}`} x={x(i)} y={H - 4} fill="var(--text-muted)" fontSize="7.5" fontFamily="var(--mg-font-mono)" textAnchor="middle">{d.mes}</text>
        ))}
      </svg>
      <div className="mg-row" style={{ gap: 16, flexWrap: 'wrap', marginTop: 8 }}>
        <span className="mg-row" style={{ gap: 6 }}><span className="mg-obs-k d" /><span className="mg-small mg-muted">Score médio</span></span>
        <span className="mg-row" style={{ gap: 6 }}><span className="mg-obs-k bar" style={{ width: 10, height: 10 }} /><span className="mg-small mg-muted">Avaliações no mês</span></span>
        <span className="mg-row" style={{ gap: 6 }}><span className="mg-obs-k hollow" /><span className="mg-small mg-muted">Mês com menos de 5 avaliações</span></span>
      </div>
    </>
  );
}

// ===== Observatório em formação =====

/**
 * Enquanto o país inteiro tem menos de 5 avaliações, nenhuma média pode
 * aparecer. Em vez de uma página cheia de "dados insuficientes", explica o
 * motivo, convida a avaliar e mostra só a participação por região em faixas.
 */
function ObservatorioEmFormacao({ total, byRegion, onStart }: { total: MaskedCount; byRegion: Record<string, Agg>; onStart?: () => void }) {
  const regioes: Regiao[] = ['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'];
  return (
    <div className="mg-stack" style={{ gap: 24 }}>
      <Card className="mg-obs-formacao">
        <div className="mg-stack" style={{ gap: 12 }}>
          <span className="mg-badge mg-badge--outline" style={{ alignSelf: 'flex-start' }}><Clock size={14} aria-hidden="true" />Observatório em formação</span>
          <h2 className="mg-h3">As médias aparecem a partir de 5 avaliações por recorte</h2>
          <p className="mg-small" style={{ maxWidth: '62ch' }}>
            Para proteger cada organização, nenhum número é mostrado para grupos pequenos. O país ainda está abaixo desse
            mínimo. Cada avaliação concluída ajuda a liberar o retrato nacional — e você recebe o seu diagnóstico na hora.
          </p>
          {onStart && (
            <div className="mg-row" style={{ gap: 12, flexWrap: 'wrap', marginTop: 4 }}>
              <Button variant="primary" onClick={onStart}>Fazer a avaliação da minha organização</Button>
            </div>
          )}
        </div>
        <div className="mg-obs-formacao-status">
          <p className="mg-label">Situação nacional</p>
          <p className="mg-kpi-value">{countLabel(total)}</p>
          <p className="mg-small mg-muted">{total === 1 ? 'avaliação concluída' : 'avaliações concluídas'} até agora · as médias aparecem a partir de 5</p>
        </div>
      </Card>

      <section aria-label="O que vai aparecer aqui" className="mg-stack" style={{ gap: 12 }}>
        <h2 className="mg-title">O que vai aparecer aqui</h2>
        <div className="mg-grid" style={{ ['--cols-d' as string]: 'repeat(3, minmax(0,1fr))', ['--cols-t' as string]: '1fr', ['--cols-m' as string]: '1fr', gap: 16 }}>
          <Card><CardBody><MapIcon className="mg-ico" aria-hidden="true" style={{ color: 'var(--brand)' }} /><p className="mg-title" style={{ marginTop: 8 }}>Mapa da maturidade</p><p className="mg-small mg-muted" style={{ marginTop: 4 }}>Score médio por estado e região, nas 5 dimensões.</p></CardBody></Card>
          <Card><CardBody><BarChart3 className="mg-ico" aria-hidden="true" style={{ color: 'var(--brand)' }} /><p className="mg-title" style={{ marginTop: 8 }}>Evolução e comparativos</p><p className="mg-small mg-muted" style={{ marginTop: 4 }}>Como a maturidade muda no tempo e entre setores e portes.</p></CardBody></Card>
          <Card><CardBody><Grid3x3 className="mg-ico" aria-hidden="true" style={{ color: 'var(--brand)' }} /><p className="mg-title" style={{ marginTop: 8 }}>Lacunas nas 45 práticas</p><p className="mg-small mg-muted" style={{ marginTop: 4 }}>Onde o país mais avança e onde mais trava.</p></CardBody></Card>
        </div>
      </section>

      <Card>
        <CardHeader title="Participação por região" />
        <CardBody>
          <div className="mg-grid" style={{ ['--cols-d' as string]: 'repeat(5, minmax(0,1fr))', ['--cols-t' as string]: 'repeat(3, minmax(0,1fr))', ['--cols-m' as string]: 'repeat(2, minmax(0,1fr))', gap: 12 }}>
            {regioes.map((r) => {
              // n === null é "menos de 5" (não zero): não usar ?? aqui.
              const n: MaskedCount = r in byRegion ? byRegion[r].n : 0;
              return (
                <div key={r} className={cx('mg-obs-regbox', hasAny(n) && 'is-on')}>
                  <b>{r}</b>
                  <span className="mg-caption">{n === 0 ? 'nenhuma ainda' : evaluationsLabel(n)}</span>
                </div>
              );
            })}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

// ===== Práticas no recorte =====

const NPLF_KEYS: ScoreLevel[] = ['N', 'P', 'L', 'F'];
const PRACTICE_BY_ID = new Map(LIST_PRACTICES.map((p) => [p.id, p]));
const NIVEIS_PRATICA = [1, 2, 3, 4, 5] as const;

/** Média 0–3 → degrau da rampa (mais adotado = mais escuro). */
function rampaDeMedia(v: number): Level {
  if (v >= 2.5) return 0;
  if (v >= 2) return 1;
  if (v >= 1.5) return 2;
  if (v >= 1) return 3;
  if (v >= 0.5) return 4;
  return 5;
}

/**
 * Mapa de calor (dimensão × nível), práticas fundamentais não adotadas e
 * maiores lacunas, a partir das respostas por prática (painel_practices).
 * Vazio = menos de 5 avaliações no recorte.
 */
function PracticesPanel({ stats, fundamentais }: { stats: PracticeStat[]; fundamentais: number | null }) {
  const [verTodas, setVerTodas] = useState(false);
  if (stats.length === 0) {
    return (
      <p className="mg-small mg-muted">
        A situação de cada uma das 45 práticas aparece quando o recorte tem 5 ou mais avaliações. Amplie os filtros para ver.
      </p>
    );
  }
  const porId = new Map(stats.map((s) => [s.id, s]));
  const heat = DIMENSION_ORDER.map((dim) => ({
    dim,
    cells: NIVEIS_PRATICA.map((nivel) => {
      const vals = LIST_PRACTICES.filter((p) => p.dimensionId === dim && p.level === nivel)
        .map((p) => porId.get(p.id)?.media)
        .filter((v): v is number => typeof v === 'number');
      return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
    }),
  }));
  const ordered = [...stats].sort((a, b) => a.media - b.media || a.id.localeCompare(b.id, 'pt-BR', { numeric: true }));
  return (
    <div className="mg-obs-pratgrid">
      <div>
        <p className="mg-label">Média por dimensão e nível (0 a 3)</p>
        <div className="mg-obs-heat" role="table" aria-label="Média das práticas por dimensão e nível">
          <div role="row" className="mg-obs-heat-row">
            <span role="columnheader" />
            {NIVEIS_PRATICA.map((n) => <span key={n} role="columnheader" className="mg-caption mg-muted">Nível {n}</span>)}
          </div>
          {heat.map((row) => (
            <div role="row" key={row.dim} className="mg-obs-heat-row">
              <span role="rowheader"><DimensionTag dimension={row.dim} short /></span>
              {row.cells.map((v, i) => {
                const lvl = v === null ? null : rampaDeMedia(v);
                return (
                  <span key={i} role="cell" className="mg-obs-heat-cell"
                    style={lvl === null ? undefined : { background: `var(--level-${lvl})`, color: lvl >= 4 ? 'var(--on-level-5)' : 'var(--on-level)' }}>
                    {v === null ? '—' : formatNumber(v)}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <p className="mg-caption mg-muted" style={{ marginTop: 8 }}>Mais escuro = mais adotado.</p>
      </div>
      <div className="mg-stack" style={{ gap: 18 }}>
        <div className="mg-obs-note">
          <p className="mg-label">Práticas fundamentais não adotadas</p>
          <p className="mg-kpi-value">{fundamentais !== null ? `${formatNumber(fundamentais, 0)}%` : '—'}</p>
          <p className="mg-small mg-muted">das organizações marcaram Nulo em pelo menos uma prática de nível 1 (a base de cada dimensão).</p>
        </div>
        <div>
          <PracticeList title={verTodas ? 'As 45 práticas (da menor para a maior adoção)' : 'Maiores lacunas'} items={verTodas ? ordered : ordered.slice(0, 3)} />
          <Button variant="ghost" size="sm" onClick={() => setVerTodas((v) => !v)} style={{ marginTop: 8 }}>
            {verTodas ? 'Ver só as maiores lacunas' : 'Ver as 45 práticas'}
          </Button>
          <div className="mg-row" style={{ gap: 14, flexWrap: 'wrap', marginTop: 8 }} aria-hidden="true">
            {NPLF_KEYS.map((k) => (
              <span key={k} className="mg-row" style={{ gap: 6 }}>
                <span className="mg-obs-prat-key" style={{ background: `var(--nplf-${k.toLowerCase()})` }} />
                <span className="mg-caption mg-muted">{NPLF[k].label}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function PracticeList({ title, items }: { title: string; items: PracticeStat[] }) {
  return (
    <div>
      <p className="mg-label" style={{ marginBottom: 10 }}>{title}</p>
      <ol className="mg-obs-prat">
        {items.map((s) => {
          const practice = PRACTICE_BY_ID.get(s.id);
          const resumo = NPLF_KEYS.map((k) => `${NPLF[k].label} ${Math.round(s.pct[k])}%`).join(', ');
          return (
            <li key={s.id}>
              <div className="mg-obs-prat-head">
                <span className="mg-small"><span className="mg-obs-prat-id">{s.id}</span> {practice?.name ?? s.id}</span>
                <span className="mg-obs-prat-media">{formatNumber(s.media)}</span>
              </div>
              <div className="mg-obs-prat-bar" role="img" aria-label={`Respostas: ${resumo}`} style={{ marginTop: 6 }}>
                {NPLF_KEYS.map((k) => (
                  <span key={k} style={{ width: `${s.pct[k]}%`, background: `var(--nplf-${k.toLowerCase()})` }} />
                ))}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// ===== Sua organização × recorte (só no navegador) =====

function isRespostas(v: unknown): v is Record<string, ScoreLevel> {
  if (!v || typeof v !== 'object') return false;
  return LIST_PRACTICES.every((p) => {
    const a = (v as Record<string, unknown>)[p.id];
    return a === 'N' || a === 'P' || a === 'L' || a === 'F';
  });
}

/**
 * A avaliação completa mais recente feita NESTE navegador (App.tsx guarda em
 * localStorage como mmgia_session_<código>). Nada sai do navegador.
 */
function lerMinhaAvaliacao(): Record<string, ScoreLevel> | null {
  try {
    let melhor: Record<string, ScoreLevel> | null = null;
    let melhorEm = -1;
    for (let i = 0; i < localStorage.length; i++) {
      const chave = localStorage.key(i);
      if (!chave || !chave.startsWith('mmgia_session_')) continue;
      const bruto: unknown = JSON.parse(localStorage.getItem(chave) ?? 'null');
      if (!bruto || typeof bruto !== 'object') continue;
      const reg = bruto as { answers?: unknown; savedAt?: unknown };
      if (!isRespostas(reg.answers)) continue;
      const em = typeof reg.savedAt === 'number' ? reg.savedAt : 0;
      if (em > melhorEm) { melhor = reg.answers; melhorEm = em; }
    }
    return melhor;
  } catch {
    return null;
  }
}

function SuaOrganizacaoCard({ recorte, dist, recorteLabel, onStart }: { recorte: Agg; dist: number[] | null; recorteLabel: string; onStart?: () => void }) {
  const minhas = useMemo(lerMinhaAvaliacao, []);
  const minhasDims = minhas ? getAllDimensionScores(minhas) : null;
  const meuScore = minhas ? getGlobalScore(minhas) : null;
  const meuNivel = meuScore !== null ? getMaturityLevel(meuScore).num : null;
  const abaixo = dist && meuNivel !== null ? dist.slice(0, meuNivel).reduce((a, b) => a + b, 0) : null;
  const maiorDist = minhasDims && recorte.dims
    ? DIMENSION_ORDER.map((id) => ({ id, d: minhasDims[id] - recorte.dims![id] })).reduce((a, b) => (Math.abs(b.d) > Math.abs(a.d) ? b : a))
    : null;

  return (
    <Card id="obs-voce" className="mg-obs-blk">
      <CardHeader title="Sua organização × o recorte" actions={
        <span className="mg-badge mg-badge--outline"><Lock size={14} aria-hidden="true" />Calculado no seu navegador · nada é enviado</span>
      } />
      <CardBody>
        {!minhas || !minhasDims || meuScore === null ? (
          <div className="mg-row" style={{ gap: 16, flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <p className="mg-small mg-muted" style={{ maxWidth: '62ch' }}>
              Conclua uma avaliação neste navegador para comparar sua organização com o recorte. A comparação acontece aqui,
              sem enviar suas respostas.
            </p>
            {onStart && <Button variant="primary" onClick={onStart}>Fazer a avaliação</Button>}
          </div>
        ) : (
          <div className="mg-obs-voce">
            <div className="mg-stack" style={{ gap: 14 }}>
              {DIMENSION_ORDER.map((id) => {
                const rec = recorte.dims ? recorte.dims[id] : null;
                const voce = minhasDims[id];
                return (
                  <div key={id} className="mg-obs-cbar">
                    <DimensionTag dimension={id} short />
                    <div className="mg-obs-cbar-track" role="img"
                      aria-label={`${DIMENSIONS[id].shortName}: você ${formatNumber(voce)}, recorte ${rec !== null ? formatNumber(rec) : 'sem média'}`}>
                      {rec !== null && <span className="mg-obs-cbar-fill" style={{ width: `${(rec / 3) * 100}%` }} />}
                      <i className="mg-obs-cbar-meta" aria-hidden="true" />
                      <i className="mg-obs-cbar-you" style={{ left: `${(voce / 3) * 100}%` }} aria-hidden="true" />
                    </div>
                    <span className="mg-small mg-obs-cbar-v">Você <b>{formatNumber(voce)}</b> · {rec !== null ? formatNumber(rec) : '—'}</span>
                  </div>
                );
              })}
              <div className="mg-row mg-caption mg-muted" style={{ gap: 18, flexWrap: 'wrap' }}>
                <span className="mg-row" style={{ gap: 6 }}><i className="mg-obs-key-fill" />Média do recorte</span>
                <span className="mg-row" style={{ gap: 6 }}><i className="mg-obs-key-you" />Sua organização</span>
                <span className="mg-row" style={{ gap: 6 }}><i className="mg-obs-key-meta" />Meta do nível 3 (1,50)</span>
              </div>
            </div>
            <div className="mg-obs-note">
              <p className="mg-label">Sua posição</p>
              <p className="mg-kpi-value">{formatNumber(meuScore)} <small>/ 3</small></p>
              <p className="mg-small">Nível {meuNivel} · {LEVEL_LABELS[meuNivel as Level]}</p>
              {abaixo !== null ? (
                <p className="mg-small"><b>{formatNumber(abaixo, 0)}%</b> das organizações deste recorte ({recorteLabel}) estão em nível abaixo do seu.</p>
              ) : (
                <p className="mg-small mg-muted">A posição no recorte aparece quando ele tem 5 ou mais avaliações.</p>
              )}
              {maiorDist && (
                <p className="mg-small mg-muted">Maior distância para o recorte: {DIMENSIONS[maiorDist.id].shortName} ({maiorDist.d >= 0 ? '+' : ''}{formatNumber(maiorDist.d)}).</p>
              )}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

// ===== Uso de IA × governança =====

function UsoIaCard({ rows }: { rows: IaGovernanca[] }) {
  const porGrupo = new Map(rows.map((r) => [r.grupo, r]));
  const uso = porGrupo.get('usa_ou_desenvolve');
  return (
    <Card id="obs-ia">
      <CardHeader title="Uso de IA × governança" />
      <CardBody>
        <p className="mg-small mg-muted">Organizações nos níveis 0 e 1 (sem governança estruturada), por relação com IA.</p>
        <div className="mg-stack" style={{ gap: 12, marginTop: 14 }}>
          {RELACOES_IA.map((r) => {
            const g = porGrupo.get(r.id);
            const pct = g?.pct ?? null;
            return (
              <div key={r.id} className="mg-obs-iarow">
                <span className="mg-small">{r.label}</span>
                <div className="mg-obs-cbar-track"><span className="mg-obs-cbar-fill" style={{ width: `${pct ?? 0}%`, background: 'var(--level-1)' }} /></div>
                <b className="mg-small mg-num" style={{ textAlign: 'right' }}>{pct !== null ? `${formatNumber(pct, 0)}%` : '—'}</b>
              </div>
            );
          })}
        </div>
        {uso && uso.pct !== null ? (
          <div style={{ marginTop: 16 }}>
            <Banner tone="attention" title="Risco de uso não supervisionado">
              {formatNumber(uso.pct, 0)}% das organizações que já usam IA ainda não têm práticas básicas de governança.
            </Banner>
          </div>
        ) : (
          <p className="mg-caption mg-muted" style={{ marginTop: 12 }}>Cada grupo precisa de 5 ou mais avaliações para ter percentual.</p>
        )}
      </CardBody>
    </Card>
  );
}

// ===== Participação no tempo =====

function ParticipacaoChart({ data }: { data: { mes: string; n: MaskedCount; score: number | null }[] }) {
  if (data.length === 0 || data.every((d) => d.n === 0)) {
    return <p className="mg-small mg-muted">Sem avaliações nos últimos 12 meses para este recorte.</p>;
  }
  const max = Math.max(1, ...data.map((d) => countSortValue(d.n)));
  return (
    <div className="mg-obs-partchart" role="img" aria-label={`Avaliações por mês: ${data.map((d) => `${d.mes} ${countLabel(d.n)}`).join(', ')}`}>
      {data.map((d) => (
        <div key={d.mes} className="mg-obs-partcol">
          <span className="mg-caption mg-num">{d.n === 0 ? '' : countLabel(d.n)}</span>
          <i style={{ height: `${(countSortValue(d.n) / max) * 100}%` }} />
          <span className="mg-caption mg-muted">{d.mes.split('/')[0]}</span>
        </div>
      ))}
    </div>
  );
}

// ===== Comparar recortes (A × B) =====

function CompararRecortesCard({ aggA, labelA }: { aggA: Agg; labelA: string }) {
  const [b, setB] = useState<ObsFilters>({});
  const [aggB, setAggB] = useState<Agg>({ n: 0, score: null, level: null, dims: null });
  useEffect(() => { fetchAggregate(b).then(setAggB); }, [JSON.stringify(b)]);
  const labelB = recorteLabel(b) + (b.regiao ? ` · ${b.regiao}` : '');
  const setCampo = (k: 'setor' | 'porte' | 'regiao', v: string) => setB((x) => {
    const n = { ...x };
    if (v) (n as Record<string, string>)[k] = v; else delete n[k];
    return n;
  });
  return (
    <Card id="obs-comparar" className="mg-obs-blk">
      <CardHeader title="Comparar recortes" />
      <CardBody>
        <div className="mg-obs-cmpctl">
          <span className="mg-small"><b>A:</b> {labelA}</span>
          <span className="mg-small mg-muted">×</span>
          <span className="mg-small"><b>B:</b></span>
          <label className="mg-obs-inlinesel"><span>Setor</span>
            <select value={b.setor ?? ''} onChange={(e) => setCampo('setor', e.target.value)}>
              <option value="">Todos</option>
              {SETORES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </label>
          <label className="mg-obs-inlinesel"><span>Porte</span>
            <select value={b.porte ?? ''} onChange={(e) => setCampo('porte', e.target.value)}>
              <option value="">Todos</option>
              {PORTES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className="mg-obs-inlinesel"><span>Região</span>
            <select value={b.regiao ?? ''} onChange={(e) => setCampo('regiao', e.target.value)}>
              <option value="">Todas</option>
              {(['Norte', 'Nordeste', 'Centro-Oeste', 'Sudeste', 'Sul'] as Regiao[]).map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
        </div>
        <div className="mg-stack" style={{ gap: 14, marginTop: 18 }}>
          {DIMENSION_ORDER.map((id) => {
            const va = aggA.dims ? aggA.dims[id] : null;
            const vb = aggB.dims ? aggB.dims[id] : null;
            return (
              <div key={id} className="mg-obs-cbar">
                <DimensionTag dimension={id} short />
                <div className="mg-stack" style={{ gap: 4 }}>
                  <div className="mg-obs-cbar-track"><span className="mg-obs-cbar-fill" style={{ width: `${((va ?? 0) / 3) * 100}%` }} /><i className="mg-obs-cbar-meta" aria-hidden="true" /></div>
                  <div className="mg-obs-cbar-track"><span className="mg-obs-cbar-fill" style={{ width: `${((vb ?? 0) / 3) * 100}%`, background: 'var(--level-4)' }} /><i className="mg-obs-cbar-meta" aria-hidden="true" /></div>
                </div>
                <span className="mg-small mg-obs-cbar-v">A <b>{va !== null ? formatNumber(va) : '—'}</b> · B <b>{vb !== null ? formatNumber(vb) : '—'}</b></span>
              </div>
            );
          })}
        </div>
        <div className="mg-row mg-caption mg-muted" style={{ gap: 18, flexWrap: 'wrap', marginTop: 14 }}>
          <span className="mg-row" style={{ gap: 6 }}><i className="mg-obs-key-fill" />A: {labelA} · {evaluationsLabel(aggA.n)}</span>
          <span className="mg-row" style={{ gap: 6 }}><i className="mg-obs-key-fill" style={{ background: 'var(--level-4)' }} />B: {labelB} · {evaluationsLabel(aggB.n)}</span>
          <span>Cada lado precisa de 5 ou mais avaliações para ter média.</span>
        </div>
      </CardBody>
    </Card>
  );
}

// ===== Práticas ligadas a cada norma =====

function NormasCard({ stats }: { stats: PracticeStat[] }) {
  const [refs, setRefs] = useState<LegalRefsByPractice>({});
  useEffect(() => { fetchPublicLegalRefs().then(setRefs); }, []);
  const porId = new Map(stats.map((s) => [s.id, s.media]));
  const normas = new Map<string, number[]>();
  for (const [pid, lista] of Object.entries(refs)) {
    const m = porId.get(pid);
    if (m === undefined) continue;
    for (const r of new Set(lista.map((x) => x.norma))) {
      normas.set(r, [...(normas.get(r) ?? []), m]);
    }
  }
  const linhas = [...normas.entries()]
    .map(([nome, vals]) => ({ nome, v: vals.reduce((a, b) => a + b, 0) / vals.length, n: vals.length }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  return (
    <Card>
      <CardHeader title="Práticas ligadas a cada norma" />
      <CardBody>
        {linhas.length === 0 ? (
          <p className="mg-small mg-muted">Aparece quando o recorte tem 5 ou mais avaliações.</p>
        ) : (
          <div className="mg-stack" style={{ gap: 12 }}>
            {linhas.map((l) => (
              <div key={l.nome} className="mg-obs-iarow">
                <span className="mg-small" style={{ fontWeight: 600 }}>{l.nome} <span className="mg-caption mg-muted">({l.n})</span></span>
                <div className="mg-obs-cbar-track"><span className="mg-obs-cbar-fill" style={{ width: `${(l.v / 3) * 100}%` }} /><i className="mg-obs-cbar-meta" aria-hidden="true" /></div>
                <b className="mg-small mg-num" style={{ textAlign: 'right' }}>{formatNumber(l.v)}</b>
              </div>
            ))}
          </div>
        )}
        <p className="mg-caption mg-muted" style={{ marginTop: 12 }}>Média das práticas que a base legal associa a cada norma (entre parênteses, quantas). Não indica conformidade legal.</p>
      </CardBody>
    </Card>
  );
}

// ===== Sobre os dados =====

function SobreDadosCard({ total, atualizadoEm }: { total: MaskedCount; atualizadoEm: string }) {
  return (
    <Card id="obs-dados">
      <CardHeader title="Sobre os dados" />
      <CardBody>
        <dl className="mg-obs-dl">
          <dt>Avaliações</dt><dd>{countLabel(total)} (todas com as 45 práticas respondidas)</dd>
          <dt>Atualização</dt><dd>{atualizadoEm}</dd>
          <dt>Metodologia</dt><dd>MMGIA, taxonomia v2 · notas recalculadas no servidor</dd>
          <dt>Sigilo</dt><dd>Nenhuma média com menos de 5 avaliações; contagens exatas</dd>
          <dt>Natureza</dt><dd>Autoavaliação: não constitui certificação</dd>
        </dl>
      </CardBody>
    </Card>
  );
}

// ===== Funções auxiliares locais =====

/** Nome do nível para espaços estreitos (o 4 é longo demais e quebra a linha). */
function nivelCurto(l: Level): string {
  return l === 4 ? 'Ger. Quant.' : LEVEL_LABELS[l];
}

function levelRangeLabel(lvl: Level): string {
  const ranges: Record<Level, string> = { 0: '< 0,50', 1: '0,50–0,99', 2: '1,00–1,49', 3: '1,50–1,99', 4: '2,00–2,49', 5: '≥ 2,50' };
  return ranges[lvl];
}
