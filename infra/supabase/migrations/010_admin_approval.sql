-- 010_admin_approval.sql (Postgres / Supabase)
-- Aprovação de contas administrativas.
--
-- Antes: toda conta nova em auth.users ganhava um admin_profile 'leitor'
-- ATIVO (003/007). Com o cadastro do GoTrue aberto e a ANON_KEY pública no
-- bundle do site, qualquer pessoa podia se cadastrar via /auth/v1/signup e
-- ler a tabela submissions inteira ("admin le submissions" só exige
-- current_admin_role() não nulo).
--
-- Agora: a conta nasce 'pendente' e INATIVA, sem nenhum acesso. Só um
-- super_admin a aprova (escolhendo o papel) ou recusa, na tela Gestão de
-- usuários. current_admin_role() passa a exigir status = 'aprovado'.

alter table public.admin_profiles
  add column status       text not null default 'pendente'
                          check (status in ('pendente', 'aprovado', 'recusado')),
  add column requested_at timestamptz not null default now(),
  add column decided_at   timestamptz,
  add column decided_by   uuid references public.admin_profiles(id);

-- Contas que já existiam foram criadas à mão por quem administra a
-- plataforma (Supabase Studio) — continuam valendo como aprovadas.
update public.admin_profiles
set status = 'aprovado', requested_at = created_at, decided_at = created_at;

alter table public.admin_profiles alter column ativo set default false;

create index idx_admin_profiles_status on public.admin_profiles(status);

-- handle_new_admin_user() é redefinida no fim do arquivo (depende de email_confirmado).

create or replace function public.current_admin_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.admin_profiles
  where id = auth.uid() and ativo and status = 'aprovado';
$$;

-- Carimba quem decidiu e quando, no próprio banco (não confia no cliente),
-- e impede estados incoerentes: só conta aprovada pode estar ativa.
create or replace function public.admin_profiles_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status is distinct from old.status then
    new.decided_at := now();
    new.decided_by := auth.uid();
  end if;
  if new.status <> 'aprovado' then
    new.ativo := false;
  end if;
  return new;
end;
$$;

create trigger admin_profiles_guard
  before update on public.admin_profiles
  for each row execute function public.admin_profiles_guard();

-- E-mail confirmado: auth.users não é exposto pela API REST (ver 007), então
-- o estado é espelhado aqui. A UI só permite aprovar quem já confirmou — sem
-- isso, alguém poderia pedir acesso com o e-mail de outra pessoa e ser
-- aprovado por engano (o login continuaria bloqueado até a confirmação, mas
-- a aprovação já estaria registrada no nome errado).
alter table public.admin_profiles add column email_confirmado boolean not null default false;

update public.admin_profiles ap
set email_confirmado = (u.email_confirmed_at is not null)
from auth.users u
where u.id = ap.id;

create or replace function public.sync_admin_email_confirmation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.admin_profiles
  set email_confirmado = (new.email_confirmed_at is not null),
      email = new.email
  where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_updated
  after update of email_confirmed_at, email on auth.users
  for each row execute function public.sync_admin_email_confirmation();

-- Conta criada já confirmada (Studio com "Auto Confirm User") nasce com o
-- espelho certo.
create or replace function public.handle_new_admin_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.admin_profiles (id, nome, email, role, ativo, status, email_confirmado)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'nome'), ''), new.email), 120),
    new.email,
    'leitor',
    false,
    'pendente',
    new.email_confirmed_at is not null
  );
  return new;
end;
$$;
