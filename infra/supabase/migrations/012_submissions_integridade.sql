-- 012_submissions_integridade.sql (Postgres / Supabase)
--
-- Integridade das avaliações e do Observatório (análise de 2026-12-16):
--
-- 1. O banco passa a VALIDAR e RECALCULAR cada avaliação gravada. Antes, a
--    gravação anônima (policy "with check (true)") aceitava qualquer nota
--    vinda da API — dava para inserir "nota 3 em tudo" sem passar pelo site
--    e distorcer o Observatório. Agora um trigger exige as 45 práticas do
--    catálogo com valores N/P/L/F, recalcula as 6 notas com a mesma fórmula
--    de packages/shared/src/lib/scoring.ts (ignorando as notas enviadas),
--    deriva a região da UF e impede que um envio anônimo marque "revisar".
-- 2. As 45 respostas passam a ser obrigatórias (decisão do produto: só
--    assim o resultado mostra de fato as lacunas da organização).
-- 3. Observatório: registros "revisar" (migrados sem conversão segura) só
--    entram nas contagens, nunca nas médias; e toda contagem de 1 a 4 volta
--    como null ("menos de 5"), para nenhum recorte pequeno ficar exposto.
-- 4. Nova função painel_practices: média e distribuição N/P/L/F de cada uma
--    das 45 práticas no recorte, só com 5 ou mais avaliações.

-- ===== Catálogo das práticas (espelho de LIST_PRACTICES em packages/shared/src/types.ts) =====
create table public.practice_catalog (
  id        text primary key,
  dimensao  text not null check (dimensao in ('gov','tec','seg','edu','eco')),
  nivel     integer not null check (nivel between 1 and 5)
);
insert into public.practice_catalog (id, dimensao, nivel) values
  ('1.1', 'gov', 1),
  ('1.2', 'gov', 2),
  ('1.3', 'gov', 2),
  ('1.4', 'gov', 3),
  ('1.5', 'gov', 3),
  ('1.6', 'gov', 4),
  ('1.7', 'gov', 4),
  ('1.8', 'gov', 5),
  ('1.9', 'gov', 5),
  ('2.1', 'tec', 1),
  ('2.2', 'tec', 2),
  ('2.3', 'tec', 2),
  ('2.4', 'tec', 3),
  ('2.5', 'tec', 3),
  ('2.6', 'tec', 4),
  ('2.7', 'tec', 4),
  ('2.8', 'tec', 5),
  ('2.9', 'tec', 5),
  ('3.1', 'seg', 1),
  ('3.2', 'seg', 2),
  ('3.3', 'seg', 2),
  ('3.4', 'seg', 3),
  ('3.5', 'seg', 3),
  ('3.6', 'seg', 4),
  ('3.7', 'seg', 4),
  ('3.8', 'seg', 5),
  ('3.9', 'seg', 5),
  ('4.1', 'edu', 1),
  ('4.2', 'edu', 2),
  ('4.3', 'edu', 2),
  ('4.4', 'edu', 3),
  ('4.5', 'edu', 3),
  ('4.6', 'edu', 4),
  ('4.7', 'edu', 4),
  ('4.8', 'edu', 5),
  ('4.9', 'edu', 5),
  ('5.1', 'eco', 1),
  ('5.2', 'eco', 2),
  ('5.3', 'eco', 2),
  ('5.4', 'eco', 3),
  ('5.5', 'eco', 3),
  ('5.6', 'eco', 4),
  ('5.7', 'eco', 4),
  ('5.8', 'eco', 5),
  ('5.9', 'eco', 5);
alter table public.practice_catalog enable row level security;
create policy practice_catalog_read on public.practice_catalog for select to anon, authenticated using (true);
grant select on public.practice_catalog to anon, authenticated;

-- Pesos oficiais das dimensões (DIMENSION_WEIGHTS em scoring.ts)
create function public.mmgia_dimension_weight(p_dim text)
returns double precision language sql immutable as $$
  select case p_dim when 'gov' then 0.25 when 'tec' then 0.20 when 'seg' then 0.25
                    when 'edu' then 0.15 when 'eco' then 0.15 end;
$$;

-- ===== Validação + recálculo das notas =====
-- SECURITY INVOKER de propósito: roda com o papel de quem grava, para
-- "current_user = 'anon'" identificar o envio anônimo (num security definer
-- seria sempre o dono da função). Lê só practice_catalog, que anon pode ler.
create function public.submissions_validate_and_score()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_total     integer;
  v_validas   integer;
  v_dim       record;
  v_global    double precision := 0;
begin
  if jsonb_typeof(new.respostas) is distinct from 'object' then
    raise exception 'respostas inválidas: esperado um objeto {"1.1": "N|P|L|F", ...}'
      using errcode = '22023';
  end if;

  select count(*) into v_total from jsonb_object_keys(new.respostas);
  select count(*) into v_validas
    from jsonb_each_text(new.respostas) r
    join practice_catalog c on c.id = r.key
   where r.value in ('N','P','L','F');
  if v_total <> 45 or v_validas <> 45 then
    raise exception 'avaliação incompleta ou inválida: são exigidas as 45 práticas com N, P, L ou F (recebidas % válidas de % enviadas)', v_validas, v_total
      using errcode = '22023';
  end if;

  if new.estado not in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
                        'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO') then
    raise exception 'UF inválida: %', new.estado using errcode = '22023';
  end if;

  -- Mesma fórmula de scoring.ts: média de cada nível -> média dos níveis da
  -- dimensão -> soma ponderada das dimensões. Arredonda em 6 casas para o
  -- nível calculado no banco nunca divergir do navegador por resíduo de ponto flutuante.
  for v_dim in
    select niveis.dimensao, avg(niveis.media_nivel) as media
      from (
        select c.dimensao, c.nivel,
               avg(case r.value when 'N' then 0 when 'P' then 1 when 'L' then 2 when 'F' then 3 end) as media_nivel
          from jsonb_each_text(new.respostas) r
          join practice_catalog c on c.id = r.key
         group by c.dimensao, c.nivel
      ) niveis
     group by niveis.dimensao
  loop
    case v_dim.dimensao
      when 'gov' then new.score_gov := round(v_dim.media::numeric, 6);
      when 'tec' then new.score_tec := round(v_dim.media::numeric, 6);
      when 'seg' then new.score_seg := round(v_dim.media::numeric, 6);
      when 'edu' then new.score_edu := round(v_dim.media::numeric, 6);
      when 'eco' then new.score_eco := round(v_dim.media::numeric, 6);
    end case;
    v_global := v_global + v_dim.media * mmgia_dimension_weight(v_dim.dimensao);
  end loop;
  new.score_global := round(v_global::numeric, 6);

  -- Região sempre derivada da UF (não confia no que veio do cliente)
  new.regiao := case
    when new.estado in ('AC','AP','AM','PA','RO','RR','TO') then 'Norte'
    when new.estado in ('AL','BA','CE','MA','PB','PE','PI','RN','SE') then 'Nordeste'
    when new.estado in ('DF','GO','MT','MS') then 'Centro-Oeste'
    when new.estado in ('ES','MG','RJ','SP') then 'Sudeste'
    else 'Sul' end;

  -- Envio anônimo nunca marca "revisar" (marcar é decisão administrativa)
  if current_user = 'anon' then
    new.revisar := case when tg_op = 'UPDATE' then old.revisar else false end;
  end if;

  return new;
end;
$$;

create trigger submissions_validate_and_score
  before insert or update of respostas, estado, score_global, score_gov, score_tec, score_seg, score_edu, score_eco, revisar
  on public.submissions
  for each row execute function public.submissions_validate_and_score();

-- Faixas válidas (redundante com o trigger, mas protege contra edição direta com o trigger desligado)
alter table public.submissions
  add constraint submissions_scores_range check (
    score_global between 0 and 3 and score_gov between 0 and 3 and score_tec between 0 and 3
    and score_seg between 0 and 3 and score_edu between 0 and 3 and score_eco between 0 and 3
  ),
  add constraint submissions_estado_uf check (estado in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
                        'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO'));

-- Revalida o que já existe (passa pelo trigger; falha a migration se algo estiver fora do padrão)
update public.submissions set respostas = respostas;

-- ===== Observatório: contagem mascarada e "revisar" fora das médias =====
-- n: 0 continua 0; 1 a 4 vira null ("menos de 5"); 5+ exato.
create function public.mmgia_mask_count(p_n bigint)
returns bigint language sql immutable as $$
  select case when p_n between 1 and 4 then null else p_n end;
$$;

create or replace function public.painel_aggregate(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null
)
returns table (
  n bigint,
  score_global double precision, score_gov double precision, score_tec double precision,
  score_seg double precision, score_edu double precision, score_eco double precision
)
language sql stable security definer set search_path = public
as $$
  with f as (
    select * from public.submissions
    where (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
      and (p_area is null or area = p_area) and (p_poder is null or poder = p_poder)
      and (p_relacao_ia is null or relacao_ia = p_relacao_ia) and (p_porte is null or porte = p_porte)
      and (p_uf is null or estado = p_uf)
  ),
  a as (
    select count(*) as n_total,
           count(*) filter (where not revisar) as n_validas,
           avg(score_global) filter (where not revisar) as g, avg(score_gov) filter (where not revisar) as gov,
           avg(score_tec) filter (where not revisar) as tec, avg(score_seg) filter (where not revisar) as seg,
           avg(score_edu) filter (where not revisar) as edu, avg(score_eco) filter (where not revisar) as eco
    from f
  )
  select mmgia_mask_count(n_total),
    case when n_validas >= 5 then g end, case when n_validas >= 5 then gov end,
    case when n_validas >= 5 then tec end, case when n_validas >= 5 then seg end,
    case when n_validas >= 5 then edu end, case when n_validas >= 5 then eco end
  from a;
$$;

create or replace function public.painel_byuf(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null
)
returns table (
  estado text, n bigint,
  score_global double precision, score_gov double precision, score_tec double precision,
  score_seg double precision, score_edu double precision, score_eco double precision
)
language sql stable security definer set search_path = public
as $$
  with ufs(estado) as (
    values ('AC'),('AL'),('AP'),('AM'),('BA'),('CE'),('DF'),('ES'),('GO'),
           ('MA'),('MT'),('MS'),('MG'),('PA'),('PB'),('PR'),('PE'),('PI'),
           ('RJ'),('RN'),('RS'),('RO'),('RR'),('SC'),('SP'),('SE'),('TO')
  ),
  f as (
    select * from public.submissions
    where (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
      and (p_area is null or area = p_area) and (p_poder is null or poder = p_poder)
      and (p_relacao_ia is null or relacao_ia = p_relacao_ia) and (p_porte is null or porte = p_porte)
  ),
  a as (
    select estado, count(*) as n_total, count(*) filter (where not revisar) as n_validas,
      avg(score_global) filter (where not revisar) as g, avg(score_gov) filter (where not revisar) as gov,
      avg(score_tec) filter (where not revisar) as tec, avg(score_seg) filter (where not revisar) as seg,
      avg(score_edu) filter (where not revisar) as edu, avg(score_eco) filter (where not revisar) as eco
    from f group by estado
  )
  select ufs.estado, coalesce(mmgia_mask_count(a.n_total), case when a.n_total is null then 0 end),
    case when a.n_validas >= 5 then a.g end, case when a.n_validas >= 5 then a.gov end,
    case when a.n_validas >= 5 then a.tec end, case when a.n_validas >= 5 then a.seg end,
    case when a.n_validas >= 5 then a.edu end, case when a.n_validas >= 5 then a.eco end
  from ufs left join a using (estado);
$$;

create or replace function public.painel_byregion(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null
)
returns table (
  regiao text, n bigint,
  score_global double precision, score_gov double precision, score_tec double precision,
  score_seg double precision, score_edu double precision, score_eco double precision
)
language sql stable security definer set search_path = public
as $$
  with regioes(regiao) as (values ('Norte'), ('Nordeste'), ('Centro-Oeste'), ('Sudeste'), ('Sul')),
  f as (
    select * from public.submissions
    where (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
      and (p_area is null or area = p_area) and (p_poder is null or poder = p_poder)
      and (p_relacao_ia is null or relacao_ia = p_relacao_ia) and (p_porte is null or porte = p_porte)
  ),
  a as (
    select regiao, count(*) as n_total, count(*) filter (where not revisar) as n_validas,
      avg(score_global) filter (where not revisar) as g, avg(score_gov) filter (where not revisar) as gov,
      avg(score_tec) filter (where not revisar) as tec, avg(score_seg) filter (where not revisar) as seg,
      avg(score_edu) filter (where not revisar) as edu, avg(score_eco) filter (where not revisar) as eco
    from f group by regiao
  )
  select regioes.regiao, coalesce(mmgia_mask_count(a.n_total), case when a.n_total is null then 0 end),
    case when a.n_validas >= 5 then a.g end, case when a.n_validas >= 5 then a.gov end,
    case when a.n_validas >= 5 then a.tec end, case when a.n_validas >= 5 then a.seg end,
    case when a.n_validas >= 5 then a.edu end, case when a.n_validas >= 5 then a.eco end
  from regioes left join a using (regiao);
$$;

create or replace function public.painel_monthly(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null, p_months integer default 12
)
returns table (ano integer, mes integer, n bigint, score_global double precision)
language sql stable security definer set search_path = public
as $$
  with f as (
    select * from public.submissions
    where (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
      and (p_area is null or area = p_area) and (p_poder is null or poder = p_poder)
      and (p_relacao_ia is null or relacao_ia = p_relacao_ia) and (p_porte is null or porte = p_porte)
      and (p_uf is null or estado = p_uf)
  ),
  ultimo as (select max(date_trunc('month', created_at)) as m from f),
  meses as (
    select generate_series((select m from ultimo) - ((p_months - 1) || ' months')::interval,
                           (select m from ultimo), '1 month'::interval) as mes_ini
    where (select m from ultimo) is not null
  ),
  a as (
    select date_trunc('month', created_at) as mes_ini, count(*) as n_total,
           count(*) filter (where not revisar) as n_validas,
           avg(score_global) filter (where not revisar) as g
    from f group by date_trunc('month', created_at)
  )
  select extract(year from meses.mes_ini)::int, extract(month from meses.mes_ini)::int,
    coalesce(mmgia_mask_count(a.n_total), case when a.n_total is null then 0 end),
    case when a.n_validas >= 5 then a.g end
  from meses left join a using (mes_ini)
  order by meses.mes_ini;
$$;

create or replace function public.painel_compareby(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null, p_group_by text default 'setor'
)
returns table (
  grupo text, n bigint,
  score_global double precision, score_gov double precision, score_tec double precision,
  score_seg double precision, score_edu double precision, score_eco double precision
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if p_group_by not in ('setor', 'esfera', 'area', 'porte', 'poder', 'relacao_ia') then
    raise exception 'campo de agrupamento inválido: %', p_group_by;
  end if;
  return query execute format(
    $q$
    select %1$I as grupo, public.mmgia_mask_count(count(*)) as n,
      case when count(*) filter (where not revisar) >= 5 then avg(score_global) filter (where not revisar) end,
      case when count(*) filter (where not revisar) >= 5 then avg(score_gov) filter (where not revisar) end,
      case when count(*) filter (where not revisar) >= 5 then avg(score_tec) filter (where not revisar) end,
      case when count(*) filter (where not revisar) >= 5 then avg(score_seg) filter (where not revisar) end,
      case when count(*) filter (where not revisar) >= 5 then avg(score_edu) filter (where not revisar) end,
      case when count(*) filter (where not revisar) >= 5 then avg(score_eco) filter (where not revisar) end
    from public.submissions
    where %1$I is not null
      and ($1 is null or setor = $1) and ($2 is null or esfera = $2) and ($3 is null or area = $3)
      and ($4 is null or poder = $4) and ($5 is null or relacao_ia = $5) and ($6 is null or porte = $6)
      and ($7 is null or estado = $7)
    group by %1$I
    $q$,
    p_group_by
  ) using p_setor, p_esfera, p_area, p_poder, p_relacao_ia, p_porte, p_uf;
end;
$$;

create or replace function public.painel_level_distribution(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null
)
returns table (nivel integer, pct double precision)
language sql stable security definer set search_path = public
as $$
  with f as (
    select case
        when score_global < 0.5 then 0 when score_global < 1.0 then 1 when score_global < 1.5 then 2
        when score_global < 2.0 then 3 when score_global < 2.5 then 4 else 5
      end as nivel
    from public.submissions
    where not revisar
      and (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
      and (p_area is null or area = p_area) and (p_poder is null or poder = p_poder)
      and (p_relacao_ia is null or relacao_ia = p_relacao_ia) and (p_porte is null or porte = p_porte)
      and (p_uf is null or estado = p_uf)
  ),
  t as (select count(*) as total from f)
  select f.nivel, (count(*)::double precision / t.total) * 100
  from f, t where t.total >= 5
  group by f.nivel, t.total;
$$;

-- Contagens dos filtros: só servem para desabilitar opções que deixariam o
-- recorte com menos de 5; de 1 a 4 passa a voltar 0 (a tela trata igual).
create or replace function public.painel_filter_counts(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null
)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'setor', (select coalesce(jsonb_object_agg(setor, case when cnt >= 5 then cnt else 0 end), '{}'::jsonb) from (
      select setor, count(*) as cnt from public.submissions
      where (p_esfera is null or esfera = p_esfera) and (p_area is null or area = p_area)
        and (p_poder is null or poder = p_poder) and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
        and (p_porte is null or porte = p_porte)
      group by setor) t),
    'esfera', (select coalesce(jsonb_object_agg(esfera, case when cnt >= 5 then cnt else 0 end), '{}'::jsonb) from (
      select esfera, count(*) as cnt from public.submissions
      where esfera is not null and (p_setor is null or setor = p_setor) and (p_area is null or area = p_area)
        and (p_poder is null or poder = p_poder) and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
        and (p_porte is null or porte = p_porte)
      group by esfera) t),
    'area', (select coalesce(jsonb_object_agg(area, case when cnt >= 5 then cnt else 0 end), '{}'::jsonb) from (
      select area, count(*) as cnt from public.submissions
      where area is not null and (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
        and (p_poder is null or poder = p_poder) and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
        and (p_porte is null or porte = p_porte)
      group by area) t),
    'poder', (select coalesce(jsonb_object_agg(poder, case when cnt >= 5 then cnt else 0 end), '{}'::jsonb) from (
      select poder, count(*) as cnt from public.submissions
      where poder is not null and (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
        and (p_area is null or area = p_area) and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
        and (p_porte is null or porte = p_porte)
      group by poder) t),
    'relacao_ia', (select coalesce(jsonb_object_agg(relacao_ia, case when cnt >= 5 then cnt else 0 end), '{}'::jsonb) from (
      select relacao_ia, count(*) as cnt from public.submissions
      where relacao_ia is not null and (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
        and (p_area is null or area = p_area) and (p_poder is null or poder = p_poder)
        and (p_porte is null or porte = p_porte)
      group by relacao_ia) t),
    'porte', (select coalesce(jsonb_object_agg(porte, case when cnt >= 5 then cnt else 0 end), '{}'::jsonb) from (
      select porte, count(*) as cnt from public.submissions
      where (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
        and (p_area is null or area = p_area) and (p_poder is null or poder = p_poder)
        and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
      group by porte) t)
  );
$$;

-- ===== Nova: painel_practices — cada prática no recorte (k >= 5) =====
create function public.painel_practices(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null,
  p_uf text default null
)
returns table (practice_id text, media double precision,
               pct_n double precision, pct_p double precision, pct_l double precision, pct_f double precision)
language sql stable security definer set search_path = public
as $$
  with f as (
    select respostas from public.submissions
    where not revisar
      and (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
      and (p_area is null or area = p_area) and (p_poder is null or poder = p_poder)
      and (p_relacao_ia is null or relacao_ia = p_relacao_ia) and (p_porte is null or porte = p_porte)
      and (p_uf is null or estado = p_uf)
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
grant execute on function public.painel_practices(text, text, text, text, text, text, text) to anon;
