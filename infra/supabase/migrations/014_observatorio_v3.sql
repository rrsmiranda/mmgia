-- 014_observatorio_v3.sql (Postgres / Supabase)
--
-- Observatório v3 (esboço aprovado em 2026-12-16):
-- 1. Filtros novos em TODAS as funções do painel: região (p_regiao) e período
--    (p_desde: só avaliações criadas a partir dessa data). Para não repetir a
--    mesma cláusula em 8 funções, todas passam a ler de painel_base(), que
--    aplica os filtros num lugar só.
-- 2. Funções novas (todas com sigilo k >= 5 para qualquer percentual/média):
--    - painel_ia_governanca: % de organizações nos níveis 0 e 1, por relação com IA;
--    - painel_fundamentais: % que marcou Nulo em ao menos uma prática de nível 1;
--    - painel_percentil: % de organizações do recorte com score menor que um valor
--      (o valor vem do navegador de quem avaliou; nada é gravado).
-- Contagens continuam exatas (013); médias e percentuais só com 5 ou mais.

-- ===== Base única dos filtros (uso interno; anon não chama direto) =====
create function public.painel_base(
  p_setor text, p_esfera text, p_area text, p_poder text, p_relacao_ia text, p_porte text,
  p_uf text, p_regiao text, p_desde timestamptz
)
returns setof public.submissions
language sql stable security definer set search_path = public
as $$
  select * from public.submissions
  where (p_setor is null or setor = p_setor)
    and (p_esfera is null or esfera = p_esfera)
    and (p_area is null or area = p_area)
    and (p_poder is null or poder = p_poder)
    and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
    and (p_porte is null or porte = p_porte)
    and (p_uf is null or estado = p_uf)
    and (p_regiao is null or regiao = p_regiao)
    and (p_desde is null or created_at >= p_desde);
$$;
revoke all on function public.painel_base(text, text, text, text, text, text, text, text, timestamptz) from public, anon, authenticated;

-- As assinaturas mudam (dois parâmetros a mais): remover as antigas para o
-- PostgREST não ficar com duas versões ambíguas da mesma função.
drop function public.painel_aggregate(text, text, text, text, text, text, text);
drop function public.painel_byuf(text, text, text, text, text, text);
drop function public.painel_byregion(text, text, text, text, text, text);
drop function public.painel_monthly(text, text, text, text, text, text, text, integer);
drop function public.painel_compareby(text, text, text, text, text, text, text, text);
drop function public.painel_level_distribution(text, text, text, text, text, text, text);
drop function public.painel_filter_counts(text, text, text, text, text, text);
drop function public.painel_practices(text, text, text, text, text, text, text);

create function public.painel_aggregate(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null, p_regiao text default null, p_desde timestamptz default null
)
returns table (n bigint, score_global double precision, score_gov double precision, score_tec double precision,
               score_seg double precision, score_edu double precision, score_eco double precision)
language sql stable security definer set search_path = public
as $$
  with a as (
    select count(*) as n_total, count(*) filter (where not revisar) as n_validas,
           avg(score_global) filter (where not revisar) as g, avg(score_gov) filter (where not revisar) as gov,
           avg(score_tec) filter (where not revisar) as tec, avg(score_seg) filter (where not revisar) as seg,
           avg(score_edu) filter (where not revisar) as edu, avg(score_eco) filter (where not revisar) as eco
    from painel_base(p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, p_uf, p_regiao, p_desde)
  )
  select n_total,
    case when n_validas >= 5 then g end, case when n_validas >= 5 then gov end,
    case when n_validas >= 5 then tec end, case when n_validas >= 5 then seg end,
    case when n_validas >= 5 then edu end, case when n_validas >= 5 then eco end
  from a;
$$;

create function public.painel_byuf(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_regiao text default null, p_desde timestamptz default null
)
returns table (estado text, n bigint, score_global double precision, score_gov double precision, score_tec double precision,
               score_seg double precision, score_edu double precision, score_eco double precision)
language sql stable security definer set search_path = public
as $$
  with ufs(estado) as (
    values ('AC'),('AL'),('AP'),('AM'),('BA'),('CE'),('DF'),('ES'),('GO'),
           ('MA'),('MT'),('MS'),('MG'),('PA'),('PB'),('PR'),('PE'),('PI'),
           ('RJ'),('RN'),('RS'),('RO'),('RR'),('SC'),('SP'),('SE'),('TO')
  ),
  a as (
    select estado, count(*) as n_total, count(*) filter (where not revisar) as n_validas,
      avg(score_global) filter (where not revisar) as g, avg(score_gov) filter (where not revisar) as gov,
      avg(score_tec) filter (where not revisar) as tec, avg(score_seg) filter (where not revisar) as seg,
      avg(score_edu) filter (where not revisar) as edu, avg(score_eco) filter (where not revisar) as eco
    from painel_base(p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, null, p_regiao, p_desde)
    group by estado
  )
  select ufs.estado, coalesce(a.n_total, 0),
    case when a.n_validas >= 5 then a.g end, case when a.n_validas >= 5 then a.gov end,
    case when a.n_validas >= 5 then a.tec end, case when a.n_validas >= 5 then a.seg end,
    case when a.n_validas >= 5 then a.edu end, case when a.n_validas >= 5 then a.eco end
  from ufs left join a using (estado);
$$;

create function public.painel_byregion(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_regiao text default null, p_desde timestamptz default null
)
returns table (regiao text, n bigint, score_global double precision, score_gov double precision, score_tec double precision,
               score_seg double precision, score_edu double precision, score_eco double precision)
language sql stable security definer set search_path = public
as $$
  with regioes(regiao) as (values ('Norte'), ('Nordeste'), ('Centro-Oeste'), ('Sudeste'), ('Sul')),
  a as (
    select regiao, count(*) as n_total, count(*) filter (where not revisar) as n_validas,
      avg(score_global) filter (where not revisar) as g, avg(score_gov) filter (where not revisar) as gov,
      avg(score_tec) filter (where not revisar) as tec, avg(score_seg) filter (where not revisar) as seg,
      avg(score_edu) filter (where not revisar) as edu, avg(score_eco) filter (where not revisar) as eco
    from painel_base(p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, null, p_regiao, p_desde)
    group by regiao
  )
  select regioes.regiao, coalesce(a.n_total, 0),
    case when a.n_validas >= 5 then a.g end, case when a.n_validas >= 5 then a.gov end,
    case when a.n_validas >= 5 then a.tec end, case when a.n_validas >= 5 then a.seg end,
    case when a.n_validas >= 5 then a.edu end, case when a.n_validas >= 5 then a.eco end
  from regioes left join a using (regiao);
$$;

create function public.painel_monthly(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null, p_months integer default 12, p_regiao text default null, p_desde timestamptz default null
)
returns table (ano integer, mes integer, n bigint, score_global double precision)
language sql stable security definer set search_path = public
as $$
  with f as (select * from painel_base(p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, p_uf, p_regiao, p_desde)),
  ultimo as (select max(date_trunc('month', created_at)) as m from f),
  meses as (
    select generate_series((select m from ultimo) - ((p_months - 1) || ' months')::interval,
                           (select m from ultimo), '1 month'::interval) as mes_ini
    where (select m from ultimo) is not null
  ),
  a as (
    select date_trunc('month', created_at) as mes_ini, count(*) as n_total,
           count(*) filter (where not revisar) as n_validas, avg(score_global) filter (where not revisar) as g
    from f group by date_trunc('month', created_at)
  )
  select extract(year from meses.mes_ini)::int, extract(month from meses.mes_ini)::int,
    coalesce(a.n_total, 0), case when a.n_validas >= 5 then a.g end
  from meses left join a using (mes_ini)
  order by meses.mes_ini;
$$;

create function public.painel_compareby(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null, p_group_by text default 'setor', p_regiao text default null, p_desde timestamptz default null
)
returns table (grupo text, n bigint, score_global double precision, score_gov double precision, score_tec double precision,
               score_seg double precision, score_edu double precision, score_eco double precision)
language plpgsql stable security definer set search_path = public
as $$
begin
  if p_group_by not in ('setor', 'esfera', 'area', 'porte', 'poder', 'relacao_ia') then
    raise exception 'campo de agrupamento inválido: %', p_group_by;
  end if;
  return query execute format(
    $q$
    select %1$I as grupo, count(*) as n,
      case when count(*) filter (where not revisar) >= 5 then avg(score_global) filter (where not revisar) end,
      case when count(*) filter (where not revisar) >= 5 then avg(score_gov) filter (where not revisar) end,
      case when count(*) filter (where not revisar) >= 5 then avg(score_tec) filter (where not revisar) end,
      case when count(*) filter (where not revisar) >= 5 then avg(score_seg) filter (where not revisar) end,
      case when count(*) filter (where not revisar) >= 5 then avg(score_edu) filter (where not revisar) end,
      case when count(*) filter (where not revisar) >= 5 then avg(score_eco) filter (where not revisar) end
    from public.painel_base($1, $2, $3, $4, $5, $6, $7, $8, $9)
    where %1$I is not null
    group by %1$I
    $q$,
    p_group_by
  ) using p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, p_uf, p_regiao, p_desde;
end;
$$;

create function public.painel_level_distribution(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null, p_regiao text default null, p_desde timestamptz default null
)
returns table (nivel integer, pct double precision)
language sql stable security definer set search_path = public
as $$
  with f as (
    select case
        when score_global < 0.5 then 0 when score_global < 1.0 then 1 when score_global < 1.5 then 2
        when score_global < 2.0 then 3 when score_global < 2.5 then 4 else 5 end as nivel
    from painel_base(p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, p_uf, p_regiao, p_desde)
    where not revisar
  ),
  t as (select count(*) as total from f)
  select f.nivel, (count(*)::double precision / t.total) * 100
  from f, t where t.total >= 5
  group by f.nivel, t.total;
$$;

-- Contagem de cada opção de filtro, aplicando os OUTROS filtros (nunca o próprio campo).
create function public.painel_filter_counts(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_regiao text default null, p_desde timestamptz default null
)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'setor', (select coalesce(jsonb_object_agg(setor, cnt), '{}'::jsonb) from (
      select setor, count(*) as cnt from painel_base(null, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, null, p_regiao, p_desde) group by setor) t),
    'esfera', (select coalesce(jsonb_object_agg(esfera, cnt), '{}'::jsonb) from (
      select esfera, count(*) as cnt from painel_base(p_setor, null, p_area, p_poder, p_relacao_ia, p_porte, null, p_regiao, p_desde) where esfera is not null group by esfera) t),
    'area', (select coalesce(jsonb_object_agg(area, cnt), '{}'::jsonb) from (
      select area, count(*) as cnt from painel_base(p_setor, p_esfera, null, p_poder, p_relacao_ia, p_porte, null, p_regiao, p_desde) where area is not null group by area) t),
    'poder', (select coalesce(jsonb_object_agg(poder, cnt), '{}'::jsonb) from (
      select poder, count(*) as cnt from painel_base(p_setor, p_esfera, p_area, null, p_relacao_ia, p_porte, null, p_regiao, p_desde) where poder is not null group by poder) t),
    'relacao_ia', (select coalesce(jsonb_object_agg(relacao_ia, cnt), '{}'::jsonb) from (
      select relacao_ia, count(*) as cnt from painel_base(p_setor, p_esfera, p_area, p_poder, null, p_porte, null, p_regiao, p_desde) where relacao_ia is not null group by relacao_ia) t),
    'porte', (select coalesce(jsonb_object_agg(porte, cnt), '{}'::jsonb) from (
      select porte, count(*) as cnt from painel_base(p_setor, p_esfera, p_area, p_poder, p_relacao_ia, null, null, p_regiao, p_desde) group by porte) t),
    'regiao', (select coalesce(jsonb_object_agg(regiao, cnt), '{}'::jsonb) from (
      select regiao, count(*) as cnt from painel_base(p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, null, null, p_desde) where regiao is not null group by regiao) t)
  );
$$;

create function public.painel_practices(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null, p_regiao text default null, p_desde timestamptz default null
)
returns table (practice_id text, media double precision,
               pct_n double precision, pct_p double precision, pct_l double precision, pct_f double precision)
language sql stable security definer set search_path = public
as $$
  with f as (
    select respostas from painel_base(p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, p_uf, p_regiao, p_desde)
    where not revisar
  ),
  t as (select count(*) as total from f),
  r as (select e.key as practice_id, e.value as v from f, jsonb_each_text(f.respostas) e)
  select r.practice_id,
    avg(case r.v when 'N' then 0 when 'P' then 1 when 'L' then 2 when 'F' then 3 end),
    100.0 * count(*) filter (where r.v = 'N') / count(*),
    100.0 * count(*) filter (where r.v = 'P') / count(*),
    100.0 * count(*) filter (where r.v = 'L') / count(*),
    100.0 * count(*) filter (where r.v = 'F') / count(*)
  from r, t
  where t.total >= 5
  group by r.practice_id;
$$;

-- ===== Novas =====

-- % de organizações sem governança estruturada (nível 0 ou 1) por relação com IA.
-- Inclui a linha 'usa_ou_desenvolve' (as duas que já usam IA somadas) para o indicador do topo.
create function public.painel_ia_governanca(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_porte text default null,
  p_uf text default null, p_regiao text default null, p_desde timestamptz default null
)
returns table (grupo text, n bigint, pct_sem_governanca double precision)
language sql stable security definer set search_path = public
as $$
  with f as (
    select relacao_ia, score_global < 1.0 as baixo
    from painel_base(p_setor, p_esfera, p_area, p_poder, null, p_porte, p_uf, p_regiao, p_desde)
    where not revisar and relacao_ia is not null
  ),
  g as (
    select relacao_ia as grupo, count(*) as n, count(*) filter (where baixo) as nb from f group by relacao_ia
    union all
    select 'usa_ou_desenvolve', count(*), count(*) filter (where baixo) from f where relacao_ia in ('usa', 'desenvolve')
  )
  select grupo, n, case when n >= 5 then 100.0 * nb / n end from g;
$$;

-- % de organizações com Nulo em ao menos uma prática de nível 1 (a base de cada dimensão).
create function public.painel_fundamentais(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null, p_regiao text default null, p_desde timestamptz default null
)
returns table (n bigint, pct double precision)
language sql stable security definer set search_path = public
as $$
  with f as (
    select exists (
      select 1 from jsonb_each_text(s.respostas) e join practice_catalog c on c.id = e.key
      where c.nivel = 1 and e.value = 'N'
    ) as tem_nulo
    from painel_base(p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, p_uf, p_regiao, p_desde) s
    where not s.revisar
  )
  select count(*), case when count(*) >= 5 then 100.0 * count(*) filter (where tem_nulo) / count(*) end from f;
$$;

-- % das organizações do recorte com score global MENOR que p_score (posição de quem
-- avaliou, calculada no navegador; o valor não é gravado). Só com 5 ou mais no recorte.
create function public.painel_percentil(
  p_score double precision,
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null, p_regiao text default null, p_desde timestamptz default null
)
returns double precision
language sql stable security definer set search_path = public
as $$
  select case when count(*) >= 5 then 100.0 * count(*) filter (where score_global < p_score) / count(*) end
  from painel_base(p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, p_uf, p_regiao, p_desde)
  where not revisar;
$$;

grant execute on function public.painel_aggregate(text, text, text, text, text, text, text, text, timestamptz) to anon;
grant execute on function public.painel_byuf(text, text, text, text, text, text, text, timestamptz) to anon;
grant execute on function public.painel_byregion(text, text, text, text, text, text, text, timestamptz) to anon;
grant execute on function public.painel_monthly(text, text, text, text, text, text, text, integer, text, timestamptz) to anon;
grant execute on function public.painel_compareby(text, text, text, text, text, text, text, text, text, timestamptz) to anon;
grant execute on function public.painel_level_distribution(text, text, text, text, text, text, text, text, timestamptz) to anon;
grant execute on function public.painel_filter_counts(text, text, text, text, text, text, text, timestamptz) to anon;
grant execute on function public.painel_practices(text, text, text, text, text, text, text, text, timestamptz) to anon;
grant execute on function public.painel_ia_governanca(text, text, text, text, text, text, text, timestamptz) to anon;
grant execute on function public.painel_fundamentais(text, text, text, text, text, text, text, text, timestamptz) to anon;
grant execute on function public.painel_percentil(double precision, text, text, text, text, text, text, text, text, timestamptz) to anon;

notify pgrst, 'reload schema';
