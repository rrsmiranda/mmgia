/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/** Referência legal de uma prática, como o site público exibe. */
export interface PublicLegalRef {
  norma: string;
  artigo: string;
  descricao: string;
  url: string | null;
}

/** Referências agrupadas por prática ("1.1" → [...]). */
export type LegalRefsByPractice = Record<string, PublicLegalRef[]>;

/** Rótulo curto do selo: "LGPD Art. 20", ou só "ISO/IEC 23894" quando não há artigo. */
export function formatLegalRef(ref: Pick<PublicLegalRef, 'norma' | 'artigo'>): string {
  return `${ref.norma} ${ref.artigo}`.trim();
}

let cache: Promise<LegalRefsByPractice> | null = null;

/**
 * Base legal lida de `legal_refs` (leitura pública por RLS — ver
 * infra/supabase/migrations/006_rls_policies.sql). É a única fonte: o que um
 * gestor edita em "Base legal" no admin aparece aqui. Uma requisição por
 * carregamento da página; em caso de erro devolve vazio (o site mostra as
 * práticas sem os selos, nunca um texto antigo divergente).
 */
export function fetchPublicLegalRefs(): Promise<LegalRefsByPractice> {
  if (!cache) {
    cache = (async () => {
      const { data, error } = await supabase
        .from('legal_refs')
        .select('practice_id, norma, artigo, descricao, url')
        .order('practice_id')
        .order('norma');
      if (error || !data) {
        cache = null; // permite nova tentativa na próxima montagem
        return {};
      }
      const byPractice: LegalRefsByPractice = {};
      for (const row of data as (PublicLegalRef & { practice_id: string })[]) {
        const { practice_id, ...ref } = row;
        (byPractice[practice_id] ??= []).push(ref);
      }
      return byPractice;
    })();
  }
  return cache;
}

/** Hook para componentes React: `{}` enquanto carrega. */
export function useLegalRefs(): LegalRefsByPractice {
  const [refs, setRefs] = useState<LegalRefsByPractice>({});
  useEffect(() => {
    let alive = true;
    fetchPublicLegalRefs().then((r) => { if (alive) setRefs(r); });
    return () => { alive = false; };
  }, []);
  return refs;
}
