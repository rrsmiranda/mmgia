/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense, useEffect, useState, type FormEvent } from 'react';
import {
  Bell,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  LogOut,
  Network,
  Map as MapIcon,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  HistoricalRecord,
  LIST_PRACTICES,
  DIMENSIONS,
  DimensionId,
} from '@mmgia/shared/types';
import {
  Area,
  AreaPrivada,
  areasPublicasPara,
  AREAS_PRIVADAS,
  AREAS_TERCEIRO,
  classificacaoValida,
  descreverClassificacao,
  Esfera,
  ESFERAS,
  Setor,
  SETORES,
} from '@mmgia/shared/taxonomy';
import { aggregate, byUf, levelDistribution, monthly } from '@mmgia/shared/observatory';
import { getMaturityLevel } from '@mmgia/shared/scoring';
import { generatePdf } from '@mmgia/pdf';
import { generateExcel } from '@mmgia/xlsx';
import {
  AdminProfile,
  LegalRefRow,
  approveAdminProfile,
  createLegalRef,
  deleteLegalRef,
  deleteSubmission,
  fetchAdminProfiles,
  fetchLegalRefs,
  fetchSubmissions,
  practiceDimension,
  reclassifySubmission,
  rejectAdminProfile,
  setAdminProfileActive,
  setAdminProfileRole,
} from '@mmgia/shared/adminApi';
import {
  Badge,
  Banner,
  BrazilMap,
  Button,
  Card,
  CardHeader,
  CardBody,
  DataTable,
  DIMENSION_ORDER,
  DimensionBars,
  DimensionTag,
  DsRoot,
  Field,
  Input,
  KpiCard,
  LEVEL_LABELS,
  LevelBadge,
  PageHeader,
  Select,
  StatusBadge,
  Textarea,
  formatNumber,
  type Level,
} from '@mmgia/shared/design-system';

interface AdminDashboardProps {
  adminProfile: AdminProfile;
  onLogout: () => void;
}

// Carregada sob demanda: diagrama grande que só interessa a quem abre a aba.
const AdminInfra = lazy(() => import('./AdminInfra'));

type Tab = 'dados' | 'mapa' | 'abertos' | 'usuarios' | 'legal' | 'infra';

const NAV_SECTIONS: { label: string; items: { tab: Tab; label: string; icon: typeof Database; count?: number }[] }[] = [
  { label: 'Geral', items: [
    { tab: 'dados', label: 'Gestão de dados', icon: Database },
    { tab: 'mapa', label: 'Mapa nacional', icon: MapIcon },
    { tab: 'abertos', label: 'Dados abertos', icon: Download },
  ] },
  { label: 'Conteúdo', items: [
    { tab: 'legal', label: 'Base legal', icon: BookOpen },
  ] },
  { label: 'Administração', items: [
    { tab: 'usuarios', label: 'Gestão de usuários', icon: Users },
    { tab: 'infra', label: 'Infraestrutura MMGIA', icon: Network },
  ] },
];

/** Colunas exportadas em Dados abertos — mesmas da tabela de Gestão de dados, sem os
 * campos internos de fluxo administrativo (taxonomiaVersao, revisar). Nenhuma coluna de
 * identidade: os "id" são códigos anônimos (av1, av2…), nunca nome da organização. */
const OPEN_DATA_COLUMNS: { key: keyof HistoricalRecord; header: string; desc: string }[] = [
  { key: 'id', header: 'id', desc: 'Código anônimo da avaliação — nunca o nome da organização.' },
  { key: 'periodo', header: 'periodo', desc: 'Mês/ano de referência da avaliação.' },
  { key: 'setor', header: 'setor', desc: 'publico, privado, terceiro ou outro.' },
  { key: 'esfera', header: 'esfera', desc: 'Federal, estadual ou municipal (só setor público).' },
  { key: 'area', header: 'area', desc: 'Área de atuação da organização.' },
  { key: 'regiao', header: 'regiao', desc: 'Região geográfica, derivada do estado.' },
  { key: 'estado', header: 'uf', desc: 'Unidade federativa (UF).' },
  { key: 'porte', header: 'porte', desc: 'Micro, Pequena, Média ou Grande.' },
  { key: 'score_global', header: 'score_global', desc: 'Score global (0 a 3), média ponderada das 5 dimensões.' },
  { key: 'score_gov', header: 'score_governanca', desc: 'Score da dimensão Governança e Arcabouço Regulatório.' },
  { key: 'score_tec', header: 'score_inovacao', desc: 'Score da dimensão Desenvolvimento Tecnológico, Pesquisa e Inovação.' },
  { key: 'score_seg', header: 'score_seguranca', desc: 'Score da dimensão Segurança, Confiança e Proteção da Sociedade.' },
  { key: 'score_edu', header: 'score_educacao', desc: 'Score da dimensão Educação, Capacitação e Cultura Organizacional.' },
  { key: 'score_eco', header: 'score_ecossistema', desc: 'Score da dimensão Cooperação e Inserção no Ecossistema.' },
];

function csvEscape(value: unknown): string {
  if (value === undefined || value === null) return '';
  const s = String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function recordsToCsv(records: HistoricalRecord[]): string {
  const header = OPEN_DATA_COLUMNS.map((c) => c.header).join(',');
  const rows = records.map((r) => OPEN_DATA_COLUMNS.map((c) => csvEscape(r[c.key])).join(','));
  return [header, ...rows].join('\n');
}

function recordsToJson(records: HistoricalRecord[]): string {
  const data = records.map((r) => Object.fromEntries(OPEN_DATA_COLUMNS.map((c) => [c.header, r[c.key] ?? null])));
  return JSON.stringify(data, null, 2);
}

function downloadFile(content: string | Blob, filename: string, mime: string) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function AdminDashboard({ adminProfile, onLogout }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<Tab>('dados');
  const [notifications, setNotifications] = useState(0);

  // Tab 1: Gestão de dados
  const [historicalRecords, setHistoricalRecords] = useState<HistoricalRecord[]>([]);
  const [loadingRecords, setLoadingRecords] = useState(true);
  const [searchCode, setSearchCode] = useState('');
  const [sectorFilter, setSectorFilter] = useState<Setor | 'Todos'>('Todos');
  const [revisarFilter, setRevisarFilter] = useState<'Todos' | 'Sim'>('Todos');
  const [reclassifyRecord, setReclassifyRecord] = useState<HistoricalRecord | null>(null);
  const [reclassifySetor, setReclassifySetor] = useState<Setor | ''>('');
  const [reclassifyEsfera, setReclassifyEsfera] = useState<Esfera | undefined>(undefined);
  const [reclassifyArea, setReclassifyArea] = useState<Area | undefined>(undefined);
  const [reclassifyAtividade, setReclassifyAtividade] = useState<AreaPrivada | undefined>(undefined);

  // Tab Mapa nacional
  const [selectedMapUf, setSelectedMapUf] = useState<string | null>(null);

  // Tab 2: Gestão de usuários (só super_admin tem RLS pra listar — ver fetchAdminProfiles)
  const [usersList, setUsersList] = useState<AdminProfile[]>([]);
  const [showAddUserInfo, setShowAddUserInfo] = useState(false);
  // Papel escolhido para cada pedido pendente antes de aprovar (padrão: leitor).
  const [approvalRoles, setApprovalRoles] = useState<Record<string, AdminProfile['role']>>({});
  const [approvalError, setApprovalError] = useState('');
  const pendingUsers = usersList.filter((u) => u.status === 'pendente');
  const decidedUsers = usersList.filter((u) => u.status !== 'pendente');

  // Tab 4: Base legal
  const [legalRefs, setLegalRefs] = useState<LegalRefRow[]>([]);
  const [expandedLegalDim, setExpandedLegalDim] = useState<DimensionId | null>('gov');
  const [showAddRefModal, setShowAddRefModal] = useState(false);
  const [addRefForm, setAddRefForm] = useState({ practiceId: '1.1', norma: 'LGPD', artigo: 'Artigo 20', desc: 'Direito à revisão manual de decisões automatizadas.' });

  useEffect(() => {
    fetchSubmissions().then((rows) => { setHistoricalRecords(rows); setLoadingRecords(false); });
    fetchLegalRefs().then(setLegalRefs);
    if (adminProfile.role === 'super_admin') fetchAdminProfiles().then(setUsersList);
  }, [adminProfile.role]);

  const handleToggleUserActive = async (profile: AdminProfile) => {
    const next = !profile.ativo;
    const ok = await setAdminProfileActive(profile.id, next);
    if (ok) setUsersList(usersList.map((u) => (u.id === profile.id ? { ...u, ativo: next } : u)));
  };

  const handleApproveUser = async (profile: AdminProfile) => {
    setApprovalError('');
    const role = approvalRoles[profile.id] ?? 'leitor';
    const ok = await approveAdminProfile(profile.id, role);
    if (!ok) {
      setApprovalError(`Não foi possível aprovar ${profile.email}. Confirme que o e-mail já foi verificado e tente de novo.`);
      return;
    }
    setUsersList(usersList.map((u) => (u.id === profile.id ? { ...u, status: 'aprovado', ativo: true, role } : u)));
  };

  const handleRejectUser = async (profile: AdminProfile) => {
    setApprovalError('');
    const ok = await rejectAdminProfile(profile.id);
    if (!ok) {
      setApprovalError(`Não foi possível recusar ${profile.email}.`);
      return;
    }
    setUsersList(usersList.map((u) => (u.id === profile.id ? { ...u, status: 'recusado', ativo: false } : u)));
  };

  const handleChangeUserRole = async (id: string, role: AdminProfile['role']) => {
    const ok = await setAdminProfileRole(id, role);
    if (ok) setUsersList(usersList.map((u) => (u.id === id ? { ...u, role } : u)));
  };

  const handleAddLegalRef = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await createLegalRef({
      practiceId: addRefForm.practiceId,
      norma: addRefForm.norma,
      artigo: addRefForm.artigo,
      descricao: addRefForm.desc,
    });
    if (ok) {
      setLegalRefs(await fetchLegalRefs());
      setShowAddRefModal(false);
    }
  };

  const handleDeleteLegalRef = async (id: string) => {
    const ok = await deleteLegalRef(id);
    if (ok) setLegalRefs(legalRefs.filter((r) => r.id !== id));
  };

  const handleDeleteRecord = async (id: string) => {
    if (!confirm('Tem certeza de que deseja excluir permanentemente este registro anonimizado do painel nacional?')) return;
    const ok = await deleteSubmission(id);
    if (ok) setHistoricalRecords(historicalRecords.filter((r) => r.id !== id));
  };

  const filteredRecords = historicalRecords.filter((rec) => {
    const matchesSearch = rec.id.toLowerCase().includes(searchCode.toLowerCase()) ||
                          rec.estado.toLowerCase().includes(searchCode.toLowerCase());
    const matchesSector = sectorFilter === 'Todos' || rec.setor === sectorFilter;
    const matchesRevisar = revisarFilter === 'Todos' || rec.revisar === true;
    return matchesSearch && matchesSector && matchesRevisar;
  });

  // Mesmas funções de agregação do Painel Público (packages/shared/lib/observatory.ts) — um só
  // lugar calcula score médio/distribuição, para os números nunca divergirem entre as duas telas.
  // nationalAgg nunca reflete os filtros (é "nacional" por definição); os painéis abaixo da
  // tabela usam dataAgg/dataDist, que reagem aos filtros aplicados pelo admin.
  const nationalAgg = aggregate(historicalRecords);
  const dataAgg = aggregate(filteredRecords);
  const dataDist = levelDistribution(filteredRecords);
  const ufsComDados = new Set(historicalRecords.map((r) => r.estado)).size;
  const avaliacoesMesRecente = monthly(historicalRecords, 1)[0]?.n ?? 0;

  // Tab Mapa nacional — mesma agregação por UF do Painel Público (byUf), então o mapa do
  // admin nunca mostra um número diferente do que o público já vê para o mesmo estado.
  const ufData = byUf(historicalRecords);
  const selectedUfAgg = selectedMapUf ? ufData[selectedMapUf] : null;
  const mapRecorteAgg = selectedMapUf ? selectedUfAgg : nationalAgg;
  const mapRecorteLabel = selectedMapUf ?? 'Brasil';

  // Tab Dados abertos — exporta o mesmo recorte filtrado de Gestão de dados.
  const dataIso = new Date().toISOString().slice(0, 10);
  const handleExportCsv = () => downloadFile(recordsToCsv(filteredRecords), `mmgia-dados-abertos-${dataIso}.csv`, 'text/csv;charset=utf-8;');
  const handleExportJson = () => downloadFile(recordsToJson(filteredRecords), `mmgia-dados-abertos-${dataIso}.json`, 'application/json');

  // Filtros ativos em "Gestão de dados", em texto — mesmos que exportam em CSV/JSON, agora também em PDF/Excel.
  const filtrosAtivos: Record<string, string> = {};
  if (searchCode) filtrosAtivos['Busca'] = searchCode;
  if (sectorFilter !== 'Todos') filtrosAtivos['Setor'] = SETORES.find((s) => s.id === sectorFilter)?.label ?? sectorFilter;
  if (revisarFilter !== 'Todos') filtrosAtivos['Classificação'] = 'A revisar';

  const exportRows = filteredRecords as unknown as Record<string, unknown>[];

  const handleExportPdf = () => {
    // Só no PDF o "id" vem truncado (página tem largura fixa, 13 colunas) — CSV/JSON/Excel continuam com o UUID completo.
    const pdfRows = exportRows.map((r) => ({ ...r, id: String(r.id).slice(0, 8) + '…' }));
    const blob = generatePdf(OPEN_DATA_COLUMNS, pdfRows, filtrosAtivos);
    downloadFile(blob, `mmgia-avaliacoes-${dataIso}.pdf`, 'application/pdf');
  };

  const handleExportExcel = async () => {
    const blob = await generateExcel(OPEN_DATA_COLUMNS, exportRows, filtrosAtivos);
    downloadFile(blob, `mmgia-avaliacoes-${dataIso}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  };

  const openReclassify = (rec: HistoricalRecord) => {
    setReclassifyRecord(rec);
    setReclassifySetor(rec.setor);
    setReclassifyEsfera(rec.esfera);
    setReclassifyArea(rec.area);
    setReclassifyAtividade(rec.atividadeEstatal);
  };

  const handleSaveReclassify = async (e: FormEvent) => {
    e.preventDefault();
    if (!reclassifyRecord || reclassifySetor === '') return;
    const ok = await reclassifySubmission(reclassifyRecord.id, reclassifyRecord.estado, {
      setor: reclassifySetor,
      esfera: reclassifySetor === 'publico' ? reclassifyEsfera : undefined,
      area: reclassifyArea,
      atividadeEstatal: reclassifyArea === 'estatal' ? reclassifyAtividade : undefined,
    });
    if (ok) {
      setHistoricalRecords(historicalRecords.map((r) => r.id === reclassifyRecord.id ? {
        ...r,
        setor: reclassifySetor,
        esfera: reclassifySetor === 'publico' ? reclassifyEsfera : undefined,
        area: reclassifyArea,
        atividadeEstatal: reclassifyArea === 'estatal' ? reclassifyAtividade : undefined,
        revisar: false,
      } : r));
      setReclassifyRecord(null);
    }
  };

  return (
    <DsRoot>
      <div className="mg-admin" id="admin-panel-root">
        <aside className="mg-sidebar" id="admin-sidebar">
          <a href="#" className="mg-logo" onClick={(e) => e.preventDefault()}>
            <span style={{ display: 'grid', placeItems: 'center', width: 28, height: 28, borderRadius: 'var(--radius-sm)', background: 'var(--brand)', color: 'var(--on-brand)', fontWeight: 800, fontSize: 13 }}>M</span>
            <span className="mg-logo-word"><b>MMGIA</b><span>cpanel</span></span>
          </a>

          <nav style={{ flex: 1 }}>
            {NAV_SECTIONS.map((section) => (
              <div key={section.label}>
                <p className="mg-side-sec">{section.label}</p>
                {section.items.map((item) => (
                  <button
                    key={item.tab}
                    type="button"
                    className="mg-side-item"
                    style={{ width: '100%', border: 0, background: 'transparent', cursor: 'pointer', font: 'inherit' }}
                    aria-current={activeTab === item.tab ? 'page' : undefined}
                    onClick={() => setActiveTab(item.tab)}
                  >
                    <item.icon className="mg-ico mg-ico-sm" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="mg-side-foot">
            <div className="mg-side-user">
              <span style={{ display: 'grid', placeItems: 'center', width: 32, height: 32, borderRadius: 'var(--radius-pill)', background: 'var(--brand-accent)', color: 'var(--on-accent)', fontWeight: 700, fontSize: 12, flexShrink: 0 }}>
                {adminProfile.nome.slice(0, 2).toUpperCase()}
              </span>
              <div className="who">
                <b>{adminProfile.nome}</b>
                <span>{adminProfile.role}</span>
              </div>
            </div>
            <button type="button" className="mg-side-exit" onClick={onLogout}>
              <LogOut className="mg-ico mg-ico-sm" aria-hidden="true" />
              Sair do painel
            </button>
          </div>
        </aside>

        <div className="mg-admin-col">
          <header className="mg-topbar" id="admin-topbar">
            <div className="mg-row mg-code" style={{ gap: 8 }}>
              <span>admin</span>
              <span>/</span>
              <strong style={{ color: 'var(--text)' }}>{activeTab}</strong>
            </div>
            <div className="mg-spacer" />
            <button type="button" className="mg-iconbtn" style={{ position: 'relative' }} onClick={() => setNotifications(0)} aria-label="Notificações">
              <Bell className="mg-ico mg-ico-sm" aria-hidden="true" />
              {notifications > 0 && (
                <span style={{ position: 'absolute', top: 4, right: 4, width: 8, height: 8, borderRadius: 'var(--radius-pill)', background: 'var(--status-critical)' }} />
              )}
            </button>
            <span className="mg-small mg-muted" style={{ whiteSpace: 'nowrap' }}>
              Sessão de e-mail: <strong style={{ color: 'var(--text)' }}>{adminProfile.email}</strong>
            </span>
          </header>

          <main className="mg-admin-main">
            {/* TAB 1: GESTÃO DE DADOS */}
            {activeTab === 'dados' && (
              <div id="tab-dados-root">
                <PageHeader
                  level="h1"
                  title="Registros de avaliação"
                  description="Filtragem e exclusão direta de diagnósticos agregados."
                  actions={
                    <div className="mg-row" style={{ gap: 8 }}>
                      <Button variant="secondary" icon={Download} onClick={handleExportPdf}>Exportar PDF</Button>
                      <Button variant="primary" icon={Download} onClick={handleExportExcel}>Exportar Excel</Button>
                    </div>
                  }
                />

                {loadingRecords && <p className="mg-small mg-muted" style={{ marginTop: 16 }}>Carregando registros…</p>}

                <div className="mg-grid" style={{ ['--cols-d' as string]: 'repeat(4,1fr)', ['--cols-t' as string]: 'repeat(2,1fr)', ['--cols-m' as string]: 'repeat(2,1fr)', gap: 12, marginTop: 24 }} id="dados-kpi-row">
                  <KpiCard label="Avaliados total" value={historicalRecords.length.toLocaleString('pt-BR')} unit="registros" />
                  <KpiCard label="Média nacional score" value={nationalAgg.score !== null ? formatNumber(nationalAgg.score) : '—'} unit="/ 3,00" />
                  <KpiCard label="Avaliações no último mês" value={avaliacoesMesRecente} unit="registradas" />
                  <KpiCard label="Estados mapeados" value={`${ufsComDados} de 27`} unit="UFs" />
                </div>

                <div className="mg-row" style={{ gap: 12, flexWrap: 'wrap', marginTop: 24 }} id="dados-filter-rail">
                  <div style={{ flex: 1, minWidth: 240 }}>
                    <Field label="Buscar">
                      {({ id }) => (
                        <Input id={id} icon={Search} value={searchCode} onChange={(e) => setSearchCode(e.target.value)} placeholder="Pesquisar por ID parcial ou estado (UF)..." />
                      )}
                    </Field>
                  </div>
                  <Field label="Setor">
                    {({ id }) => (
                      <Select id={id} value={sectorFilter} onChange={(e) => setSectorFilter(e.target.value as Setor | 'Todos')}>
                        <option value="Todos">Todos</option>
                        {SETORES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                      </Select>
                    )}
                  </Field>
                  <Field label="Classificação">
                    {({ id }) => (
                      <Select id={id} value={revisarFilter} onChange={(e) => setRevisarFilter(e.target.value as 'Todos' | 'Sim')}>
                        <option value="Todos">Todos os registros</option>
                        <option value="Sim">A revisar</option>
                      </Select>
                    )}
                  </Field>
                </div>

                {(sectorFilter !== 'Todos' || revisarFilter !== 'Todos' || searchCode !== '') && (
                  <p className="mg-small mg-muted" style={{ marginTop: 16 }}>Os painéis abaixo refletem os filtros aplicados ({filteredRecords.length} de {historicalRecords.length} registros).</p>
                )}

                <div className="mg-grid" style={{ ['--cols-d' as string]: '1fr 1fr', ['--cols-t' as string]: '1fr', ['--cols-m' as string]: '1fr', gap: 16, marginTop: 12 }} id="dados-analytics-row">
                  <Card>
                    <CardHeader title="Score médio por dimensão" />
                    <CardBody>
                      {dataAgg.dims ? (
                        <DimensionBars scores={dataAgg.dims} />
                      ) : (
                        <p className="mg-small mg-muted">Menos de 5 registros no recorte atual — sem média para exibir.</p>
                      )}
                    </CardBody>
                  </Card>

                  <Card>
                    <CardHeader title="Distribuição por nível" />
                    <CardBody>
                      {dataDist ? (
                        <>
                          <div className="mg-obs-stack">
                            {dataDist.map((pct, lvl) => (
                              <span key={lvl} style={{ width: `${pct}%`, background: `var(--level-${lvl})` }} />
                            ))}
                          </div>
                          <ul className="mg-obs-distlist" style={{ marginTop: 12 }}>
                            {dataDist.map((pct, lvl) => (
                              <li key={lvl}>
                                <i style={{ background: `var(--level-${lvl})` }} />
                                {lvl} · {LEVEL_LABELS[lvl as Level]}
                                <b>{formatNumber(pct, 0)}%</b>
                              </li>
                            ))}
                          </ul>
                        </>
                      ) : (
                        <p className="mg-small mg-muted">Menos de 5 registros no recorte atual — sem distribuição para exibir.</p>
                      )}
                    </CardBody>
                  </Card>
                </div>

                <div style={{ marginTop: 24 }} id="evaluations-table-card">
                  <DataTable<HistoricalRecord>
                    caption="Registros de avaliação com score e ações"
                    rowKey={(r) => r.id}
                    columns={[
                      { key: 'id', header: 'ID sessão', render: (r) => <span className="mg-code" style={{ fontWeight: 700 }}>{r.id}</span> },
                      { key: 'classificacao', header: 'Setor · Esfera · Área', render: (r) => (
                        <span className="mg-row" style={{ gap: 6 }}>
                          {descreverClassificacao(r) || 'N/A'}
                          {r.revisar && <StatusBadge status="attention">A revisar</StatusBadge>}
                        </span>
                      ) },
                      { key: 'estado', header: 'UF', render: (r) => r.estado },
                      { key: 'porte', header: 'Porte', render: (r) => r.porte },
                      { key: 'score', header: 'Score', numeric: true, render: (r) => <strong>{formatNumber(r.score_global)}</strong> },
                      { key: 'nivel', header: 'Maturidade', render: (r) => <LevelBadge level={getMaturityLevel(r.score_global).num as Level} /> },
                      { key: 'acoes', header: 'Ações', render: (r) => (
                        <div className="mg-row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                          {r.revisar && <Button variant="secondary" size="sm" onClick={() => openReclassify(r)}>Reclassificar</Button>}
                          <Button variant="danger" size="sm" iconOnly icon={Trash2} aria-label="Excluir diagnóstico" onClick={() => handleDeleteRecord(r.id)} />
                        </div>
                      ) },
                    ]}
                    rows={filteredRecords}
                  />
                </div>

                {reclassifyRecord && (
                  <div className="mg-scrim" style={{ position: 'fixed' }} id="reclassify-modal">
                    <form onSubmit={handleSaveReclassify} className="mg-modal" id="reclassify-form">
                      <div className="mg-modal-head">
                        <p className="mg-title">Reclassificar {reclassifyRecord.id}</p>
                      </div>
                      <div className="mg-modal-body">
                        <Field label="Setor">
                          {({ id }) => (
                            <Select id={id} value={reclassifySetor} onChange={(e) => { setReclassifySetor(e.target.value as Setor); setReclassifyEsfera(undefined); setReclassifyArea(undefined); setReclassifyAtividade(undefined); }}>
                              <option value="">Selecione…</option>
                              {SETORES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                            </Select>
                          )}
                        </Field>
                        {reclassifySetor === 'publico' && (
                          <Field label="Esfera">
                            {({ id }) => (
                              <Select id={id} value={reclassifyEsfera ?? ''} onChange={(e) => { setReclassifyEsfera(e.target.value as Esfera); setReclassifyArea(undefined); }}>
                                <option value="">Selecione…</option>
                                {ESFERAS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
                              </Select>
                            )}
                          </Field>
                        )}
                        {reclassifySetor !== '' && reclassifySetor !== 'outro' && (reclassifySetor !== 'publico' || reclassifyEsfera) && (
                          <Field label="Área">
                            {({ id }) => (
                              <Select id={id} value={reclassifyArea ?? ''} onChange={(e) => { setReclassifyArea(e.target.value as Area); setReclassifyAtividade(undefined); }}>
                                <option value="">Selecione…</option>
                                {(reclassifySetor === 'publico' ? areasPublicasPara(reclassifyEsfera as Esfera)
                                  : reclassifySetor === 'privado' ? AREAS_PRIVADAS
                                  : AREAS_TERCEIRO).map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                              </Select>
                            )}
                          </Field>
                        )}
                        {reclassifyArea === 'estatal' && (
                          <Field label="Atividade principal da empresa">
                            {({ id }) => (
                              <Select id={id} value={reclassifyAtividade ?? ''} onChange={(e) => setReclassifyAtividade(e.target.value as AreaPrivada)}>
                                <option value="">Selecione…</option>
                                {AREAS_PRIVADAS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                              </Select>
                            )}
                          </Field>
                        )}
                      </div>
                      <div className="mg-modal-foot">
                        <Button type="button" variant="ghost" onClick={() => setReclassifyRecord(null)}>Cancelar</Button>
                        <Button type="submit" variant="primary" disabled={!classificacaoValida({ setor: reclassifySetor, esfera: reclassifyEsfera, area: reclassifyArea, atividadeEstatal: reclassifyAtividade })}>Salvar classificação</Button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            )}

            {/* TAB MAPA NACIONAL */}
            {activeTab === 'mapa' && (
              <div id="tab-mapa-root">
                <PageHeader
                  level="h1"
                  title="Mapa nacional"
                  description="Maturidade em governança de IA por estado, a partir dos mesmos registros da Gestão de dados."
                />

                <div className="mg-grid" style={{ ['--cols-d' as string]: '1.6fr 1fr', ['--cols-t' as string]: '1fr', ['--cols-m' as string]: '1fr', gap: 16, marginTop: 24 }} id="mapa-nacional-row">
                  <Card>
                    <CardBody>
                      <BrazilMap mode="heatmap" data={ufData} selectedUf={selectedMapUf} onSelectUf={setSelectedMapUf} metricLabel="Score global" />
                    </CardBody>
                  </Card>

                  <Card>
                    <CardHeader title={mapRecorteLabel} />
                    <CardBody>
                      {mapRecorteAgg && mapRecorteAgg.score !== null ? (
                        <>
                          <div className="mg-row" style={{ alignItems: 'flex-end', gap: 8 }}>
                            <span style={{ fontFamily: 'var(--mg-font-mono)', fontWeight: 800, fontSize: 32 }}>{formatNumber(mapRecorteAgg.score)}</span>
                            <span className="mg-small mg-muted">/ 3,00</span>
                            <LevelBadge level={mapRecorteAgg.level as Level} />
                          </div>
                          <p className="mg-small mg-muted" style={{ marginTop: 4 }}>{mapRecorteAgg.n} avaliações</p>
                          {mapRecorteAgg.dims && (
                            <div style={{ marginTop: 16 }}>
                              <DimensionBars scores={mapRecorteAgg.dims} />
                            </div>
                          )}
                        </>
                      ) : (
                        <p className="mg-small mg-muted">Menos de 5 avaliações neste estado — dados insuficientes para exibir (sigilo k≥5).</p>
                      )}
                      {selectedMapUf && (
                        <Button variant="ghost" size="sm" style={{ marginTop: 16 }} onClick={() => setSelectedMapUf(null)}>Limpar seleção</Button>
                      )}
                    </CardBody>
                  </Card>
                </div>
              </div>
            )}

            {/* TAB DADOS ABERTOS */}
            {activeTab === 'abertos' && (
              <div id="tab-abertos-root">
                <PageHeader
                  level="h1"
                  title="Dados abertos"
                  description="Exportação dos microdados agregados em CSV ou JSON — mesmos filtros e registros da Gestão de dados."
                  actions={
                    <div className="mg-row" style={{ gap: 8 }}>
                      <Button variant="secondary" icon={Download} onClick={handleExportCsv}>Exportar CSV</Button>
                      <Button variant="primary" icon={Download} onClick={handleExportJson}>Exportar JSON</Button>
                    </div>
                  }
                />

                <Card style={{ marginTop: 24 }}>
                  <CardHeader title="Recorte atual" />
                  <CardBody>
                    <p className="mg-small mg-muted">
                      {filteredRecords.length} de {historicalRecords.length} registros serão exportados.
                      {(sectorFilter !== 'Todos' || revisarFilter !== 'Todos' || searchCode !== '')
                        ? ' Os filtros de setor, busca e classificação aplicados na aba "Gestão de dados" continuam ativos aqui.'
                        : ' Nenhum filtro aplicado — ajuste em "Gestão de dados" para exportar um recorte específico.'}
                    </p>
                  </CardBody>
                </Card>

                <Card style={{ marginTop: 16 }}>
                  <CardHeader title="Schema" />
                  <CardBody>
                    <DataTable
                      caption="Colunas presentes no CSV e no JSON exportados"
                      rowKey={(c) => c.header}
                      columns={[
                        { key: 'coluna', header: 'Coluna', render: (c) => <span className="mg-code">{c.header}</span> },
                        { key: 'descricao', header: 'Descrição', render: (c) => c.desc },
                      ]}
                      rows={OPEN_DATA_COLUMNS}
                    />
                    <p className="mg-small mg-muted" style={{ marginTop: 12 }}>
                      Nenhuma coluna de identidade: sem nome da organização, CNPJ, e-mail ou IP — apenas o código
                      anônimo da avaliação (ex.: av1), como já exibido na aba Gestão de dados.
                    </p>
                  </CardBody>
                </Card>
              </div>
            )}

            {/* TAB 2: GESTÃO DE USUÁRIOS — só super_admin (RLS: fetchAdminProfiles só devolve linhas pra esse papel) */}
            {activeTab === 'usuarios' && (
              <div id="tab-usuarios-root">
                <PageHeader
                  level="h1"
                  title="Gestão de usuários administrativos"
                  description="Controle integrado de auditorias baseada em papel funcional (RBAC)."
                  actions={<Button variant="primary" icon={UserPlus} onClick={() => setShowAddUserInfo(true)}>Novo usuário</Button>}
                />

                {adminProfile.role !== 'super_admin' ? (
                  <div style={{ marginTop: 24 }}>
                    <Banner tone="attention" title="Acesso restrito">
                      Só contas super_admin podem ver e gerenciar outros usuários administrativos.
                    </Banner>
                  </div>
                ) : (
                  <>
                  <div style={{ marginTop: 24 }} id="pending-requests-card">
                    <h2 className="mg-h4" style={{ marginBottom: 12 }}>
                      Pedidos de acesso pendentes {pendingUsers.length > 0 && <Badge tone="brand">{pendingUsers.length}</Badge>}
                    </h2>
                    {approvalError && (
                      <div style={{ marginBottom: 12 }}>
                        <Banner tone="critical" title="Ação não concluída">{approvalError}</Banner>
                      </div>
                    )}
                    {pendingUsers.length === 0 ? (
                      <p className="mg-small mg-muted">Nenhum pedido aguardando aprovação.</p>
                    ) : (
                      <DataTable<AdminProfile>
                        caption="Pedidos de acesso aguardando aprovação"
                        rowKey={(r) => r.id}
                        columns={[
                          { key: 'name', header: 'Nome', render: (r) => r.nome },
                          { key: 'email', header: 'E-mail', render: (r) => (
                            <span className="mg-stack" style={{ gap: 4 }}>
                              {r.email}
                              {!r.email_confirmado && <StatusBadge status="attention">E-mail não confirmado</StatusBadge>}
                            </span>
                          ) },
                          { key: 'requested', header: 'Pedido em', render: (r) => new Date(r.requested_at).toLocaleString('pt-BR') },
                          { key: 'role', header: 'Papel ao aprovar', render: (r) => (
                            <Select
                              aria-label={`Papel de ${r.nome} ao aprovar`}
                              value={approvalRoles[r.id] ?? 'leitor'}
                              onChange={(e) => setApprovalRoles({ ...approvalRoles, [r.id]: e.target.value as AdminProfile['role'] })}
                              className="mg-select--sm"
                            >
                              <option value="leitor">leitor</option>
                              <option value="gestor">gestor</option>
                              <option value="super_admin">super_admin</option>
                            </Select>
                          ) },
                          { key: 'acoes', header: 'Ações', render: (r) => (
                            <span className="mg-row" style={{ gap: 8 }}>
                              <Button variant="primary" size="sm" disabled={!r.email_confirmado} onClick={() => handleApproveUser(r)}>Aprovar</Button>
                              <Button variant="danger" size="sm" onClick={() => handleRejectUser(r)}>Recusar</Button>
                            </span>
                          ) },
                        ]}
                        rows={pendingUsers}
                      />
                    )}
                  </div>

                  <div style={{ marginTop: 32 }} id="users-table-card">
                    <h2 className="mg-h4" style={{ marginBottom: 12 }}>Contas</h2>
                    <DataTable<AdminProfile>
                      caption="Usuários administrativos, papel e status"
                      rowKey={(r) => r.id}
                      columns={[
                        { key: 'name', header: 'Nome do operador', render: (r) => (
                          <span className="mg-row" style={{ gap: 8 }}>
                            <span style={{ display: 'grid', placeItems: 'center', width: 24, height: 24, borderRadius: 'var(--radius-pill)', background: 'var(--surface-sunken)', fontWeight: 700, fontSize: 10, flexShrink: 0 }}>{r.nome.charAt(0)}</span>
                            {r.nome}
                          </span>
                        ) },
                        { key: 'email', header: 'E-mail funcional', render: (r) => r.email },
                        { key: 'role', header: 'Papel (role)', render: (r) => (
                          r.id === adminProfile.id
                            ? <Badge tone={r.role === 'super_admin' ? 'brand' : 'outline'}>{r.role} (você)</Badge>
                            : (
                              <Select value={r.role} onChange={(e) => handleChangeUserRole(r.id, e.target.value as AdminProfile['role'])} className="mg-select--sm">
                                <option value="super_admin">super_admin</option>
                                <option value="gestor">gestor</option>
                                <option value="leitor">leitor</option>
                              </Select>
                            )
                        ) },
                        { key: 'status', header: 'Status', render: (r) => (
                          r.status === 'recusado'
                            ? <StatusBadge status="critical">Recusado</StatusBadge>
                            : <StatusBadge status={r.ativo ? 'good' : 'critical'}>{r.ativo ? 'Ativo' : 'Inativo'}</StatusBadge>
                        ) },
                        { key: 'acoes', header: 'Ações', render: (r) => (
                          r.status === 'recusado'
                            ? (
                              <Button variant="secondary" size="sm" disabled={!r.email_confirmado} onClick={() => handleApproveUser(r)}>
                                Aprovar como {approvalRoles[r.id] ?? 'leitor'}
                              </Button>
                            )
                            : (
                              <Button variant={r.ativo ? 'danger' : 'secondary'} size="sm" disabled={r.id === adminProfile.id} onClick={() => handleToggleUserActive(r)}>
                                {r.ativo ? 'Inativar' : 'Reativar'}
                              </Button>
                            )
                        ) },
                      ]}
                      rows={decidedUsers}
                    />
                  </div>
                  </>
                )}

                <div className="mg-grid" style={{ ['--cols-d' as string]: 'repeat(3,1fr)', ['--cols-t' as string]: 'repeat(3,1fr)', ['--cols-m' as string]: '1fr', gap: 16, marginTop: 24 }} id="rbac-matrix-panel">
                  {[
                    { title: 'Scope super_admin', color: 'var(--brand)', desc: 'Acesso absoluto a todos os canais editoriais e modificações globais do banco de dados.' },
                    { title: 'Scope gestor', color: 'var(--status-good)', desc: 'Gestão de dados das avaliações e edição da base legal, sem acesso à gestão de usuários.' },
                    { title: 'Scope leitor', color: 'var(--surface-deep)', desc: 'Acesso unicamente a leitura consultiva e relatórios macro-estruturais exportáveis.' },
                  ].map((scope) => (
                    <div key={scope.title} style={{ background: 'var(--surface-raised)', borderTop: `3px solid ${scope.color}`, border: '1px solid var(--surface-deep)', borderTopWidth: 3, borderRadius: 'var(--radius-lg)', padding: 20 }}>
                      <p className="mg-code" style={{ fontWeight: 700, textTransform: 'uppercase' }}>{scope.title}</p>
                      <p className="mg-small mg-muted" style={{ marginTop: 8 }}>{scope.desc}</p>
                    </div>
                  ))}
                </div>

                {showAddUserInfo && (
                  <div className="mg-scrim" style={{ position: 'fixed' }} id="add-user-info-modal">
                    <div className="mg-modal" id="new-user-info">
                      <div className="mg-modal-head">
                        <p className="mg-title">Como adicionar um novo usuário</p>
                      </div>
                      <div className="mg-modal-body">
                        <p className="mg-small">
                          Peça para a pessoa abrir esta página de login e clicar em <strong>Solicitar acesso</strong>.
                          Depois que ela confirmar o e-mail, o pedido aparece em “Pedidos de acesso pendentes”,
                          onde você escolhe o papel e aprova. Até lá, a conta não tem acesso a nada.
                        </p>
                      </div>
                      <div className="mg-modal-foot">
                        <Button type="button" variant="primary" onClick={() => setShowAddUserInfo(false)}>Entendi</Button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: BASE LEGAL */}
            {activeTab === 'legal' && (
              <div id="tab-legal-root">
                <PageHeader
                  level="h1"
                  title="Base legal das práticas"
                  description="Vincule as 45 práticas às referências normativas aplicáveis (LGPD, AI Act, ISO/IEC 42001, ENIA)."
                  actions={<Button variant="primary" icon={Plus} onClick={() => setShowAddRefModal(true)}>Novo alinhamento legal</Button>}
                />

                <div className="mg-stack" style={{ gap: 12, marginTop: 24 }} id="legal-base-accordions">
                  {(DIMENSION_ORDER as DimensionId[]).map((key) => {
                    const refsOfDim = legalRefs.filter((ref) => practiceDimension(ref.practice_id) === key);
                    return (
                      <details key={key} className="mg-acc" open={key === expandedLegalDim} onToggle={(e) => setExpandedLegalDim(e.currentTarget.open ? key : null)}>
                        <summary>
                          <DimensionTag dimension={key} />
                          {expandedLegalDim === key ? <ChevronUp className="chev mg-ico mg-ico-sm" aria-hidden="true" /> : <ChevronDown className="chev mg-ico mg-ico-sm" aria-hidden="true" />}
                        </summary>
                        <div style={{ padding: 20 }} id={`dim-legal-expanded-${key}`}>
                          {refsOfDim.length === 0 ? (
                            <p className="mg-small mg-muted">Nenhuma referência legal cadastrada para esta dimensão ainda.</p>
                          ) : (
                            <div className="mg-stack" style={{ gap: 12 }}>
                              {refsOfDim.map((ref) => (
                                <div key={ref.id} style={{ background: 'var(--surface-sunken)', border: '1px solid var(--surface-deep)', borderRadius: 'var(--radius-lg)', padding: 16 }}>
                                  <div className="mg-row" style={{ justifyContent: 'space-between' }}>
                                    <span className="mg-code" style={{ fontWeight: 700 }}>Prática {ref.practice_id}</span>
                                    <span className="mg-code" style={{ color: 'var(--brand)' }}>{ref.norma} {ref.artigo}</span>
                                  </div>
                                  <p className="mg-small" style={{ marginTop: 8 }}>{ref.descricao}</p>
                                  <div className="mg-row" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
                                    <Button variant="danger" size="sm" onClick={() => handleDeleteLegalRef(ref.id)}>Deletar</Button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </details>
                    );
                  })}
                </div>

                {showAddRefModal && (
                  <div className="mg-scrim" style={{ position: 'fixed' }} id="add-ref-modal">
                    <form onSubmit={handleAddLegalRef} className="mg-modal" id="new-ref-form">
                      <div className="mg-modal-head">
                        <p className="mg-title">Vincular base legal a prática</p>
                      </div>
                      <div className="mg-modal-body">
                        <Field label="Prática alvo">
                          {({ id }) => (
                            <Select id={id} value={addRefForm.practiceId} onChange={(e) => setAddRefForm({ ...addRefForm, practiceId: e.target.value })}>
                              {LIST_PRACTICES.map((p) => (
                                <option key={p.id} value={p.id}>Prática {p.id} · {DIMENSIONS[p.dimensionId].shortName} — {p.name}</option>
                              ))}
                            </Select>
                          )}
                        </Field>
                        <Field label="Normativa">
                          {({ id }) => <Input id={id} required value={addRefForm.norma} onChange={(e) => setAddRefForm({ ...addRefForm, norma: e.target.value })} placeholder="Ex: LGPD" />}
                        </Field>
                        <Field label="Artigo / cláusula">
                          {({ id }) => <Input id={id} required value={addRefForm.artigo} onChange={(e) => setAddRefForm({ ...addRefForm, artigo: e.target.value })} placeholder="Ex: Art. 20" />}
                        </Field>
                        <Field label="Descrição da correlação">
                          {({ id }) => (
                            <Textarea id={id} required rows={2} value={addRefForm.desc} onChange={(e) => setAddRefForm({ ...addRefForm, desc: e.target.value })} placeholder="Como essa prática se correlaciona com a norma." />
                          )}
                        </Field>
                      </div>
                      <div className="mg-modal-foot" id="ref-modal-actions">
                        <Button type="button" variant="ghost" onClick={() => setShowAddRefModal(false)}>Cancelar</Button>
                        <Button type="submit" variant="primary">Vincular norma</Button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            )}

            {/* TAB: INFRAESTRUTURA MMGIA — mapa documental, sem segredos (ver AdminInfra.tsx) */}
            {activeTab === 'infra' && (
              <Suspense fallback={<p className="mg-small mg-muted" aria-live="polite">Carregando…</p>}>
                <AdminInfra />
              </Suspense>
            )}
          </main>
        </div>
      </div>
    </DsRoot>
  );
}
