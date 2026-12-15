/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { supabase } from './supabase';
import { derivarPoder, derivarRegiao } from './taxonomy';
import { LIST_PRACTICES, type DimensionId, type HistoricalRecord } from '../types';
import type { Area, AreaPrivada, Esfera, Setor } from './taxonomy';

export interface AdminProfile {
  id: string;
  nome: string;
  email: string;
  role: 'super_admin' | 'gestor' | 'leitor';
  ativo: boolean;
  /** Conta nova nasce 'pendente' e só ganha acesso quando um super_admin aprova (migration 010). */
  status: 'pendente' | 'aprovado' | 'recusado';
  email_confirmado: boolean;
  requested_at: string;
}

const PROFILE_COLUMNS = 'id, nome, email, role, ativo, status, email_confirmado, requested_at';

/**
 * Login real via Supabase Auth. Sucesso na autenticação não basta: a conta
 * também precisa ter um admin_profile ativo (ver infra/supabase/migrations/003_admin_profiles.sql
 * — toda conta nova nasce 'leitor', mas pode estar desativada). Sem isso,
 * desloga de novo e devolve erro — não deixa uma sessão "zumbi" sem papel.
 */
export async function signInAdmin(
  email: string,
  password: string
): Promise<{ ok: true; profile: AdminProfile } | { ok: false; error: string }> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error?.code === 'email_not_confirmed') {
    return { ok: false, error: 'Confirme seu e-mail pelo link que enviamos antes de entrar.' };
  }
  if (error || !data.user) return { ok: false, error: 'E-mail ou senha incorretos.' };

  const profile = await fetchOwnProfile();
  if (!profile || !profile.ativo || profile.status !== 'aprovado') {
    await supabase.auth.signOut();
    return { ok: false, error: inactiveProfileMessage(profile) };
  }
  return { ok: true, profile };
}

function inactiveProfileMessage(profile: AdminProfile | null): string {
  if (profile?.status === 'pendente') return 'Sua solicitação de acesso ainda aguarda aprovação de um administrador.';
  if (profile?.status === 'recusado') return 'Sua solicitação de acesso não foi aprovada.';
  return 'Esta conta não tem acesso ativo ao painel administrativo.';
}

/**
 * Pedido de acesso: cria a conta no Supabase Auth, que manda o e-mail de
 * confirmação. O trigger do banco cria o admin_profile 'pendente' e inativo
 * — nenhum acesso até um super_admin aprovar na Gestão de usuários.
 * A resposta é a mesma exista ou não a conta, para não revelar quais e-mails
 * já estão cadastrados.
 */
export async function requestAdminAccess(
  nome: string,
  email: string,
  password: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { nome }, emailRedirectTo: window.location.origin },
  });
  if (!error) return { ok: true };
  if (error.code === 'weak_password') return { ok: false, error: 'Senha fraca demais. Use pelo menos 12 caracteres, misturando letras e números.' };
  if (error.code === 'over_email_send_rate_limit' || error.status === 429) {
    return { ok: false, error: 'Muitas solicitações em pouco tempo. Tente novamente mais tarde.' };
  }
  if (error.code === 'signup_disabled') return { ok: false, error: 'Novos pedidos de acesso estão desativados no momento.' };
  return { ok: false, error: 'Não foi possível enviar o pedido agora. Tente novamente em instantes.' };
}

/** Link de confirmação de cadastro volta como `#…&type=signup` — mesma lógica de `openedFromRecoveryLink`. */
export const openedFromSignupConfirmation: boolean =
  typeof window !== 'undefined' && /(^#|&)type=signup(&|$)/.test(window.location.hash);

export async function signOutAdmin(): Promise<void> {
  await supabase.auth.signOut();
}

/**
 * Envia o e-mail de redefinição. `redirectTo` aponta de volta para o próprio
 * app admin (sem isso o link cairia no SITE_URL do Supabase, que não tem tela
 * de nova senha). A origem precisa estar em ADDITIONAL_REDIRECT_URLS no .env
 * do Supabase — ver infra/supabase/README.md, seção "E-mail transacional".
 */
export async function requestAdminPasswordReset(email: string): Promise<boolean> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin,
  });
  return !error;
}

/**
 * Lido na carga do módulo, antes do supabase-js limpar o hash da URL: o link
 * de redefinição volta como `#access_token=…&type=recovery` (fluxo implicit).
 * O evento PASSWORD_RECOVERY também é escutado em `onPasswordRecovery`, mas
 * pode disparar antes de qualquer componente se inscrever — daí a checagem dupla.
 */
export const openedFromRecoveryLink: boolean =
  typeof window !== 'undefined' && /(^#|&)type=recovery(&|$)/.test(window.location.hash);

export function onPasswordRecovery(callback: () => void): () => void {
  const { data } = supabase.auth.onAuthStateChange((event) => {
    if (event === 'PASSWORD_RECOVERY') callback();
  });
  return () => data.subscription.unsubscribe();
}

export async function updateAdminPassword(
  password: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    return {
      ok: false,
      error: error.message.includes('different from the old')
        ? 'A nova senha precisa ser diferente da atual.'
        : 'Não foi possível salvar a nova senha. O link pode ter expirado — peça um novo em "Esqueceu?".',
    };
  }
  return { ok: true };
}

/** Restaura a sessão ao recarregar a página — sem isso, todo F5 forçaria um novo login. */
export async function restoreAdminSession(): Promise<AdminProfile | null> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return null;
  const profile = await fetchOwnProfile();
  if (!profile || !profile.ativo || profile.status !== 'aprovado') {
    // Ex.: voltou do link de confirmação de e-mail com o pedido ainda
    // pendente — o supabase-js abriu uma sessão que não dá acesso a nada.
    await supabase.auth.signOut();
    return null;
  }
  return profile;
}

async function fetchOwnProfile(): Promise<AdminProfile | null> {
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) return null;
  const { data, error } = await supabase
    .from('admin_profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userData.user.id)
    .maybeSingle();
  if (error || !data) return null;
  return data as AdminProfile;
}

// ===== submissions (Gestão de dados / Mapa nacional / Dados abertos) =====

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

interface SubmissionDbRow {
  id: string;
  setor: string;
  esfera: string | null;
  area: string | null;
  atividade_estatal: string | null;
  relacao_ia: string | null;
  estado: string;
  porte: string;
  regiao: string | null;
  poder: string | null;
  revisar: boolean;
  score_global: number;
  score_gov: number;
  score_tec: number;
  score_seg: number;
  score_edu: number;
  score_eco: number;
  created_at: string;
}

function rowToHistoricalRecord(row: SubmissionDbRow): HistoricalRecord {
  const created = new Date(row.created_at);
  return {
    id: row.id,
    periodo: `${MESES[created.getMonth()]}/${created.getFullYear()}`,
    taxonomiaVersao: 2,
    setor: row.setor as Setor,
    esfera: (row.esfera ?? undefined) as Esfera | undefined,
    area: (row.area ?? undefined) as Area | undefined,
    atividadeEstatal: (row.atividade_estatal ?? undefined) as AreaPrivada | undefined,
    relacaoIA: (row.relacao_ia ?? undefined) as HistoricalRecord['relacaoIA'],
    revisar: row.revisar,
    poder: (row.poder ?? undefined) as HistoricalRecord['poder'],
    regiao: (row.regiao ?? derivarRegiao(row.estado) ?? 'Sudeste') as HistoricalRecord['regiao'],
    estado: row.estado,
    porte: row.porte,
    score_global: row.score_global,
    score_gov: row.score_gov,
    score_tec: row.score_tec,
    score_seg: row.score_seg,
    score_edu: row.score_edu,
    score_eco: row.score_eco,
  };
}

export async function fetchSubmissions(): Promise<HistoricalRecord[]> {
  const { data, error } = await supabase
    .from('submissions')
    .select('id, setor, esfera, area, atividade_estatal, relacao_ia, estado, porte, regiao, poder, revisar, score_global, score_gov, score_tec, score_seg, score_edu, score_eco, created_at')
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return (data as SubmissionDbRow[]).map(rowToHistoricalRecord);
}

export async function deleteSubmission(id: string): Promise<boolean> {
  const { error } = await supabase.from('submissions').delete().eq('id', id);
  return !error;
}

export interface ReclassifyPatch {
  setor: Setor;
  esfera?: Esfera;
  area?: Area;
  atividadeEstatal?: AreaPrivada;
}

/** Reclassificação: reconstrói regiao/poder com as mesmas funções usadas no cliente público, nunca reimplementa a derivação. */
export async function reclassifySubmission(id: string, estado: string, patch: ReclassifyPatch): Promise<boolean> {
  const { error } = await supabase
    .from('submissions')
    .update({
      setor: patch.setor,
      esfera: patch.setor === 'publico' ? (patch.esfera ?? null) : null,
      area: patch.area ?? null,
      atividade_estatal: patch.area === 'estatal' ? (patch.atividadeEstatal ?? null) : null,
      poder: derivarPoder(patch.setor, patch.area) ?? null,
      regiao: derivarRegiao(estado) ?? null,
      revisar: false,
    })
    .eq('id', id);
  return !error;
}

// ===== legal_refs (Base legal) =====

export interface LegalRefRow {
  id: string;
  practice_id: string;
  norma: string;
  artigo: string;
  descricao: string;
  url: string | null;
}

export async function fetchLegalRefs(): Promise<LegalRefRow[]> {
  const { data, error } = await supabase.from('legal_refs').select('id, practice_id, norma, artigo, descricao, url').order('practice_id');
  if (error || !data) return [];
  return data as LegalRefRow[];
}

export function practiceDimension(practiceId: string): DimensionId | null {
  return LIST_PRACTICES.find((p) => p.id === practiceId)?.dimensionId ?? null;
}

export async function createLegalRef(input: { practiceId: string; norma: string; artigo: string; descricao: string }): Promise<boolean> {
  const { error } = await supabase.from('legal_refs').insert({
    practice_id: input.practiceId,
    norma: input.norma,
    artigo: input.artigo,
    descricao: input.descricao,
  });
  return !error;
}

export async function deleteLegalRef(id: string): Promise<boolean> {
  const { error } = await supabase.from('legal_refs').delete().eq('id', id);
  return !error;
}

// ===== admin_profiles (Gestão de usuários — só super_admin, por RLS) =====

export async function fetchAdminProfiles(): Promise<AdminProfile[]> {
  const { data, error } = await supabase.from('admin_profiles').select(PROFILE_COLUMNS).order('nome');
  if (error || !data) return [];
  return data as AdminProfile[];
}

export async function setAdminProfileActive(id: string, ativo: boolean): Promise<boolean> {
  const { error } = await supabase.from('admin_profiles').update({ ativo }).eq('id', id);
  return !error;
}

export async function setAdminProfileRole(id: string, role: AdminProfile['role']): Promise<boolean> {
  const { error } = await supabase.from('admin_profiles').update({ role }).eq('id', id);
  return !error;
}

/** Aprova um pedido de acesso já com o papel escolhido. decided_by/decided_at são carimbados pelo banco. */
export async function approveAdminProfile(id: string, role: AdminProfile['role']): Promise<boolean> {
  // O filtro de e-mail confirmado também vale no banco: sem ele a UI seria a
  // única barreira. `.select` devolve as linhas afetadas — 0 linhas = não aprovado.
  const { data, error } = await supabase
    .from('admin_profiles')
    .update({ status: 'aprovado', ativo: true, role })
    .eq('id', id)
    .eq('email_confirmado', true)
    .select('id');
  return !error && (data?.length ?? 0) > 0;
}

/** Recusa um pedido. O banco força ativo=false para qualquer status diferente de 'aprovado'. */
export async function rejectAdminProfile(id: string): Promise<boolean> {
  const { error } = await supabase.from('admin_profiles').update({ status: 'recusado' }).eq('id', id);
  return !error;
}
