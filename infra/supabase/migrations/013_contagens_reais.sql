-- 013_contagens_reais.sql (Postgres / Supabase)
--
-- Decisão do produto (2026-12-16): o Observatório volta a mostrar a CONTAGEM
-- real de avaliações em todo recorte, inclusive de 1 a 4 (a migration 012 as
-- devolvia como null, "menos de 5"). O sigilo das MÉDIAS continua igual: nenhum
-- score aparece para grupo com menos de 5 avaliações. Contagem não revela
-- identidade nem resposta — só quantas avaliações existem no recorte.

-- Todas as funções do painel passam por mmgia_mask_count: basta torná-la a
-- identidade para todas devolverem o número real.
create or replace function public.mmgia_mask_count(p_n bigint)
returns bigint language sql immutable as $$
  select p_n;
$$;

-- Contagens dos filtros com o número real (a tela desabilita as opções abaixo de 5).
create or replace function public.painel_filter_counts(
  p_setor text default null, p_esfera text default null, p_area text default null,
  p_poder text default null, p_relacao_ia text default null, p_porte text default null
)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'setor', (select coalesce(jsonb_object_agg(setor, cnt), '{}'::jsonb) from (
      select setor, count(*) as cnt from public.submissions
      where (p_esfera is null or esfera = p_esfera) and (p_area is null or area = p_area)
        and (p_poder is null or poder = p_poder) and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
        and (p_porte is null or porte = p_porte)
      group by setor) t),
    'esfera', (select coalesce(jsonb_object_agg(esfera, cnt), '{}'::jsonb) from (
      select esfera, count(*) as cnt from public.submissions
      where esfera is not null and (p_setor is null or setor = p_setor) and (p_area is null or area = p_area)
        and (p_poder is null or poder = p_poder) and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
        and (p_porte is null or porte = p_porte)
      group by esfera) t),
    'area', (select coalesce(jsonb_object_agg(area, cnt), '{}'::jsonb) from (
      select area, count(*) as cnt from public.submissions
      where area is not null and (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
        and (p_poder is null or poder = p_poder) and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
        and (p_porte is null or porte = p_porte)
      group by area) t),
    'poder', (select coalesce(jsonb_object_agg(poder, cnt), '{}'::jsonb) from (
      select poder, count(*) as cnt from public.submissions
      where poder is not null and (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
        and (p_area is null or area = p_area) and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
        and (p_porte is null or porte = p_porte)
      group by poder) t),
    'relacao_ia', (select coalesce(jsonb_object_agg(relacao_ia, cnt), '{}'::jsonb) from (
      select relacao_ia, count(*) as cnt from public.submissions
      where relacao_ia is not null and (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
        and (p_area is null or area = p_area) and (p_poder is null or poder = p_poder)
        and (p_porte is null or porte = p_porte)
      group by relacao_ia) t),
    'porte', (select coalesce(jsonb_object_agg(porte, cnt), '{}'::jsonb) from (
      select porte, count(*) as cnt from public.submissions
      where (p_setor is null or setor = p_setor) and (p_esfera is null or esfera = p_esfera)
        and (p_area is null or area = p_area) and (p_poder is null or poder = p_poder)
        and (p_relacao_ia is null or relacao_ia = p_relacao_ia)
      group by porte) t)
  );
$$;

