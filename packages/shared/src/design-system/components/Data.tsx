import { useEffect, useState, type ReactNode } from 'react';
import { DIMENSIONS, type DimensionId } from '../../types';
import { DIMENSION_ICONS, DIMENSION_ORDER, LEVEL_LABELS, SCORE_MAX, cx, formatNumber, type Level } from '../tokens';

/** Medidor compacto do nível (0–5) para tabelas e listas. */
export function LevelMeter({ level, showLabel = true }: { level: Level; showLabel?: boolean }) {
  return (
    <span className="mg-level" role="img" aria-label={`Nível ${level}: ${LEVEL_LABELS[level]}`}>
      <span className="mg-level-track" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} style={i < level ? { background: `var(--level-${level})` } : undefined} />
        ))}
      </span>
      <b>{level}</b>
      {showLabel && <span>{LEVEL_LABELS[level]}</span>}
    </span>
  );
}

/** Ícone + nome da dimensão (legendas, listas, tabelas). O ícone é sempre var(--brand); identifica, não indica bom/ruim. */
export function DimensionTag({ dimension, short = false }: { dimension: DimensionId; short?: boolean }) {
  const d = DIMENSIONS[dimension];
  const Icon = DIMENSION_ICONS[dimension];
  return (
    <span className="mg-dim">
      <Icon className="mg-ico mg-ico-sm mg-dim-ico" aria-hidden="true" />
      {short ? d.shortName : d.name}
    </span>
  );
}

interface DimensionBarsProps {
  scores: Record<DimensionId, number>;
  short?: boolean;
}

/** Barras por dimensão na escala 0–3, todas em --brand (o comprimento mostra o valor, não a cor). A cor categórica fica só no marcador do DimensionTag. Preenche do zero ao montar. */
export function DimensionBars({ scores, short = false }: DimensionBarsProps) {
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setFilled(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="mg-bars">
      {DIMENSION_ORDER.map((id) => {
        const v = scores[id];
        const d = DIMENSIONS[id];
        const pct = Math.min(100, (v / SCORE_MAX) * 100);
        return (
          <div className="mg-bars-row" key={id}>
            <DimensionTag dimension={id} short={short} />
            <span className="v">{formatNumber(v)}</span>
            <div className="mg-bar" role="img" aria-label={`${d.name}: ${formatNumber(v)} de ${SCORE_MAX}`}>
              <span className="mg-bar-fill" style={{ width: filled ? `${pct}%` : 0, background: 'var(--brand)' }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface Column<T> {
  key: string;
  header: string;
  numeric?: boolean;
  /** Largura fixa da coluna (ex.: '14%'). Com todas definidas, a tabela não muda de layout quando o conteúdo muda. */
  width?: string;
  render: (row: T) => ReactNode;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  /** No celular cada linha vira um bloco com rótulos (padrão: sim). */
  stacked?: boolean;
  caption?: string;
}

/** Tabela do sistema: cabeçalho em surface-sunken, sem zebra, números tabulares. */
export function DataTable<T>({ columns, rows, rowKey, stacked = true, caption }: DataTableProps<T>) {
  return (
    <div className="mg-table-wrap">
      <table className={cx('mg-table', stacked && 'mg-table--stack')} style={columns.every((c) => c.width) ? { tableLayout: 'fixed', width: '100%' } : undefined}>
        {caption && <caption className="mg-sr">{caption}</caption>}
        {columns.some((c) => c.width) && (
          <colgroup>
            {columns.map((c) => <col key={c.key} style={c.width ? { width: c.width } : undefined} />)}
          </colgroup>
        )}
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col" className={c.numeric ? 'num' : undefined}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)}>
              {columns.map((c) => (
                <td key={c.key} data-label={c.header} className={c.numeric ? 'num' : undefined}>{c.render(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
