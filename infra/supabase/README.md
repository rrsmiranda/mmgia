# Banco de dados — MMGIA (Supabase self-hosted, Postgres)

Direção **ativa** do backend do MMGIA: Supabase self-hosted numa VPS própria
(ex. Hostinger), não Cloudflare Workers + D1/Turso. O schema SQLite original
(`../migrations/`, CLAUDE.md Fase 5) fica preservado como referência — ver a
nota no topo de `../README.md` — mas não recebe mais mudanças.

## Status do deploy atual

Já existe uma instância rodando (VPS Hostinger, `2.25.149.198`,
`srv1972065.hstgr.cloud`), implantada seguindo exatamente o guia abaixo, com
duas adaptações por ser uma VPS **compartilhada** com outra aplicação
(Inji, `verify.beachd.com.br`) que já ocupava portas 80/443/8000:

- **Gateway (`API_GW_HTTP_PORT`/`KONG_HTTP_PORT`) na porta `8001`**, não 8000
  — a 8000 já era do Portainer (`portainer/portainer-ce`) instalado na VPS.
- **Sem Caddy próprio**: em vez de `docker-compose.caddy.yml`, o container
  `supabase-envoy` foi conectado à rede Docker do Caddy que o Inji já roda
  (`docker network connect inji_web supabase-envoy`), e o domínio do MMGIA
  foi adicionado como um bloco a mais no `Caddyfile` existente
  (`/root/inji/Caddyfile` na VPS) — `reverse_proxy supabase-envoy:8000`
  (porta interna do container, não a 8001 publicada no host). Isso evita
  rodar dois Caddys/duas escutas em 80/443 na mesma VPS.
- Domínios: `supabase.governanca.tech` → `2.25.149.198` (registro A, API).
  Os apps também rodam nesta VPS (desde 2026-12-16; antes, Vercel): site
  público em **`governancadeia.ia.br`** (o antigo `mmgia.governanca.tech`
  redireciona) e admin em **`admin.governanca.tech`**, registros A para a VPS, servidos pelo container `mmgia-static` atrás do
  mesmo Caddy — ver `infra/web/README.md`. O domínio raiz `governanca.tech` (e `www`)
  não tem site próprio — hoje é a página "parked" da Hostinger, de propósito.
- **Portas só em `127.0.0.1`** (desde 2026-12-12): `docker-compose.override.yml`
  (cópia versionada em `ops/docker-compose.override.yml`) prende o gateway
  (8001) e o Supavisor (5432/6543) ao localhost e fixa o `api-gw` na rede
  `inji_web` do Caddy. O `.env` tem `COMPOSE_FILE=docker-compose.yml:docker-compose.override.yml`
  — sem isso o override é ignorado (o `.env` oficial fixa só o primeiro
  arquivo). O Portainer também foi recriado só em `127.0.0.1:9443`.
  **O Docker publica portas direto no iptables, por cima do `ufw`** — antes
  disso, 5432/6543/8000/8001/9443 respondiam para a internet inteira mesmo
  sem regra liberando. Acesso administrativo agora é por túnel SSH:
  `ssh -i ~/.ssh/mmgia_vps -L 5432:127.0.0.1:5432 -L 8001:127.0.0.1:8001 -L 9443:127.0.0.1:9443 root@2.25.149.198`
  e abrir `http://localhost:8001` (Studio) / `https://localhost:9443` (Portainer).
- **SSH só por chave** (desde 2026-12-12): `/etc/ssh/sshd_config.d/40-mmgia-hardening.conf`
  (`PasswordAuthentication no`, `PermitRootLogin prohibit-password`) e
  fail2ban com jail `sshd` (5 falhas em 10 min → 1h de bloqueio). Sem a
  chave, o acesso de emergência é o terminal web do painel da Hostinger.
- Projeto compose roda com `-p mmgia` em `/root/mmgia-supabase/` (clonado de
  `supabase/supabase`, não do zero) — `/root/mmgia-supabase/.env` tem todos
  os segredos gerados (`utils/generate-keys.sh` + `utils/add-new-auth-keys.sh`
  do próprio repo oficial, não inventados à mão).
- Havia um Supabase **parcial** pré-existente na VPS (`supabase-db`,
  `supabase-meta`, `supabase-studio`, sem Auth/PostgREST/Kong — aparentemente
  de um template de um clique do painel da Hostinger). Foi removido
  (containers + volume `supabase_supabase_db_data`) antes deste deploy, por
  não ter Auth nem PostgREST e portanto não servir ao design com RLS.

**Confirmado funcionando de ponta a ponta** (testado pelo domínio público,
não só localmente na VPS): `https://supabase.governanca.tech` responde com
certificado real do Let's Encrypt (produção, emissor `C=US, O=Let's Encrypt`,
não staging); REST API, RPCs (`find_submission_by_code_hash`,
`painel_aggregate`) e Auth (login por senha) testados via requisição HTTP de
verdade, não só via `psql` direto. Primeira conta `super_admin` já criada via
Auth Admin API e promovida em `admin_profiles`.

### Firewall da Hostinger: duas camadas, não só o `ufw` da VPS

A Hostinger tem um firewall **próprio do painel** (hPanel → VPS →
Segurança → Firewall), separado do `ufw` rodando dentro da VPS — os dois
precisam liberar a porta para ela funcionar de fora. Isso pegou a gente de
surpresa duas vezes neste deploy:

1. SSH (22) não conectava de jeito nenhum (timeout total, não "recusado")
   até ativar o toggle do grupo "SSH" no hPanel — só ter a regra cadastrada
   não bastava, o **grupo** precisava estar ativo.
2. Depois do deploy, **as portas 80 e 443 também estavam bloqueadas no
   hPanel** (nenhum dos grupos ativos cobria essas portas) — isso derrubou
   o acesso externo tanto do Supabase novo quanto do `verify.beachd.com.br`
   do Inji (que já estava em produção!) até liberarmos 80/tcp e 443/tcp
   para "Anywhere" em algum grupo ativo. Vale conferir essa tela sempre que
   algo "não conecta" nem dando timeout — é a primeira coisa a checar antes
   de mexer no `ufw`, no Caddy ou no Docker.

Efeito colateral de muitas tentativas de conexão SSH seguidas durante esta
sessão: o próprio SSH passou a recusar a senha intermitentemente por alguns
minutos (`Permission denied`, não timeout) — tudo indica alguma proteção
contra força bruta reagindo ao volume, não uma senha trocada de verdade;
voltou a funcionar sozinho pouco depois.

### Armadilha real encontrada e corrigida: `Prefer: return=minimal`

Validado contra a instância de verdade (não só no Postgres isolado do
Docker): um `POST /rest/v1/submissions` anônimo **falha** com
`"new row violates row-level security policy for table submissions"` se o
cliente não mandar o header `Prefer: return=minimal` — mesmo a policy de
INSERT permitindo tudo (`with check (true)`). Causa: por padrão o
PostgREST/supabase-js tenta devolver a linha inserida (`RETURNING`) para
montar a resposta, e isso exige visibilidade de `SELECT` sob RLS — que não
existe para `anon`, de propósito. O `INSERT` em si sempre é aceito; é só o
`RETURNING` que é recusado, com uma mensagem igual à de um INSERT negado.
**Qualquer código cliente que crie uma submission precisa usar
`Prefer: return=minimal`** (supabase-js: `.insert(payload)` sem encadear
`.select()`) — documentado também em `migrations/006_rls_policies.sql`.
Isso também significa que o `id`/`created_at` gerados pelo banco nunca
voltam ao cliente — por isso o desenho já previa o código de edição
(`edit_code_hash`) sendo gerado e hasheado no cliente, não lido de volta do
INSERT.

## Por que Supabase em vez do Worker + D1/Turso do CLAUDE.md original

- **Supabase Auth** substitui as tabelas `admin_users`/`admin_sessions`
  inteiras (e-mail, senha com hash, sessão, `last_sign_in_at`) — não
  reimplementamos nada disso, só o que é específico do produto
  (`admin_profiles`: nome, papel/RBAC, ativo).
- **PostgREST** (parte do stack Supabase) expõe uma API REST sobre o
  Postgres automaticamente, a partir do schema + RLS — não precisamos
  escrever rotas HTTP uma a uma como o Worker original previa.
- **Row Level Security** aplica o isolamento dos "dois mundos" (CLAUDE.md)
  dentro do próprio banco: mesmo um bug de aplicação não consegue, por
  exemplo, listar todas as `submissions` como anônimo — a ausência de uma
  policy de SELECT para `anon` bloqueia isso estruturalmente, não por
  convenção de código.
- Continua gratuito/baixíssimo custo: a VPS já paga substitui o free tier do
  Cloudflare Workers/D1, sem depender de nenhum serviço gerenciado pago.

## Os dois mundos, agora com RLS

`submissions` (público anônimo) e `admin_profiles`/`auth.users` (admin
identificado) não têm nenhuma FK entre si. Com RLS, isso vai além de "não
têm relação": por padrão **toda tabela com RLS ativo e sem policy bloqueia
tudo**, inclusive para quem é dono da linha. Cada policy em
`migrations/006_rls_policies.sql` é uma exceção mínima e explícita a essa
regra. Em particular:

- Não existe policy de `SELECT` para `anon` em `submissions` — se existisse,
  daria para listar/raspar todas as avaliações pela API pública, mesmo sem
  identidade, o que já seria uma violação de k-anonimidade ao cruzar colunas
  (UF + setor + porte + período já reduz bastante o conjunto). Em vez disso,
  três funções `security definer` expõem só o necessário:
  - `find_submission_by_code_hash(hash)` — tela "Editar com código", devolve
    no máximo 1 linha, pelo hash exato.
  - `update_submission_by_code_hash(...)` — idem, para salvar a edição.
  - `painel_aggregate(...)` — Painel Público; replica a mesma regra de
    sigilo `k >= 5` de `packages/shared/src/lib/observatory.ts` (`K_MIN`)
    dentro do SQL (`case when count(*) >= 5 then avg(...) end`), para que o
    sigilo valha mesmo que o código que chama a função tenha um bug.
- Acesso de admin é sempre por `current_admin_role()` (função `stable
  security definer` que lê `admin_profiles` pelo `auth.uid()` da sessão) —
  nunca checado na aplicação sozinha.

Tudo isso foi testado rodando as 6 migrations de ponta a ponta contra um
Postgres real (container Docker `postgres:16-alpine`, com um schema `auth`
mínimo simulando o que o Supabase provisiona), incluindo testes negativos:
`leitor` tentando dar UPDATE em `submissions` (bloqueado), `anon` tentando
`SELECT * FROM submissions` direto (bloqueado), colisão de `edit_code_hash`
(bloqueado pela UNIQUE), UF com só 1 registro no `painel_aggregate` voltando
`NULL` em vez do score. Ver `test/901_functional_tests.sql` (não faz parte
do deploy — é só o roteiro de validação, para rodar de novo se o schema
mudar).

## Migrations

Rodar em ordem, uma vez cada, nunca editar uma já aplicada:

| Arquivo | O que cria |
|---|---|
| `001_submissions.sql` | Tabela `submissions` |
| `002_edit_code.sql` | Código de edição (hash, nunca texto puro) |
| `003_admin_profiles.sql` | `admin_profiles` + trigger em `auth.users` + `current_admin_role()` |
| `004_news.sql` | `news_items` — curadoria de notícias (Fase B). **Revertida por `009_drop_news.sql`** — ver abaixo. |
| `005_legal.sql` | `legal_refs` — base legal das 45 práticas |
| `006_rls_policies.sql` | RLS de todas as tabelas + funções RPC (`find_submission_by_code_hash`, `update_submission_by_code_hash`, `painel_aggregate`) |
| `007_admin_profiles_email.sql` | Coluna `email` em `admin_profiles` (denormalizada de `auth.users` no momento da criação — a tela "Gestão de usuários" precisa listar e-mail, e `auth.*` não é exposto pela API REST) |
| `008_painel_functions.sql` | Funções RPC que o Painel Público precisa além de `painel_aggregate`: `painel_byuf`, `painel_byregion` (sempre as 27 UFs/5 regiões, mesmo com n=0), `painel_monthly` (série dos últimos N meses), `painel_compareby` (agrupamento por setor/esfera/área/porte/poder/relação com IA), `painel_level_distribution` (% por nível 0-5), `painel_filter_counts` (contagem por valor de cada filtro, pra desabilitar opção que quebraria k≥5) |
| `009_drop_news.sql` | Remove `news_items` e suas policies — a funcionalidade de notícias saiu do escopo do produto (sem agregador de verdade, só serviria pra conteúdo fabricado ou uma fila vazia; ver CLAUDE.md). Migrations não se editam depois de aplicadas, por isso isso é uma migration nova desfazendo a 004, não uma edição nela. |
| `010_admin_approval.sql` | Aprovação de contas admin: `status` (`pendente`/`aprovado`/`recusado`), `email_confirmado` (espelho de `auth.users`), `decided_at`/`decided_by` carimbados por trigger. Conta nova nasce pendente e inativa; `current_admin_role()` só devolve papel para `status = 'aprovado'`. Fecha o buraco em que qualquer cadastro via `/auth/v1/signup` virava `leitor` ativo e lia `submissions`. |

`003_admin_profiles.sql` depende de `auth.users`, que só existe numa
instância Supabase de verdade (hospedada ou self-hosted) — não roda em
Postgres puro. `test/000_stub_auth.sql` simula o mínimo disso só para testes
locais fora do Supabase; **nunca rodar esse arquivo contra a VPS real**.

---

## Guia de deploy na VPS (Hostinger)

### 1. Pré-requisitos na VPS

- Ubuntu 22.04+ (ou Debian equivalente), acesso root/sudo via SSH.
- Mínimo recomendado: 2 vCPU / 4 GB RAM / 40 GB disco (o stack completo do
  Supabase sobe ~10 containers: Postgres, GoTrue, PostgREST, Realtime,
  Storage, Kong, Studio, etc.). Em 1 vCPU/2 GB tende a sofrer sob carga.
- Um domínio (ou subdomínio) apontando para o IP da VPS, ex.
  `supabase.seudominio.com.br` — necessário para TLS automático no passo 5.
- Docker + Docker Compose instalados:

```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"
# saia e reconecte o SSH para o grupo "docker" valer
docker compose version   # confirma o plugin compose
```

### 2. Baixar o stack oficial do Supabase

```bash
git clone --depth 1 https://github.com/supabase/supabase
cd supabase/docker
cp .env.example .env
```

### 3. Gerar os segredos em `.env`

**Nunca usar os valores de exemplo do `.env.example` em produção.** Gerar
valores novos para cada um:

```bash
# POSTGRES_PASSWORD, DASHBOARD_PASSWORD: strings aleatórias fortes
openssl rand -base64 32

# JWT_SECRET: mínimo 32 caracteres
openssl rand -base64 32
```

Com o `JWT_SECRET` definido, gerar o par `ANON_KEY`/`SERVICE_ROLE_KEY`
correspondente (são JWTs assinados com esse secret, não strings aleatórias
soltas — usar o gerador oficial, por exemplo rodando-o localmente):
<https://supabase.com/docs/guides/self-hosting/docker#generate-api-keys>

Preencher no `.env` pelo menos:

```
POSTGRES_PASSWORD=<gerado acima>
JWT_SECRET=<gerado acima>
ANON_KEY=<gerado a partir do JWT_SECRET>
SERVICE_ROLE_KEY=<gerado a partir do JWT_SECRET>
DASHBOARD_USERNAME=<usuário do Studio>
DASHBOARD_PASSWORD=<gerado acima>
SITE_URL=https://supabase.seudominio.com.br
API_EXTERNAL_URL=https://supabase.seudominio.com.br
SUPABASE_PUBLIC_URL=https://supabase.seudominio.com.br
```

`SERVICE_ROLE_KEY` ignora RLS por completo — tratar como senha de root do
banco. Nunca colocar no frontend (`apps/web`/`apps/admin`); só em código que
roda no servidor (se um dia existir uma Edge Function/backend próprio além
do PostgREST). O `ANON_KEY` é o único que os dois apps devem usar.

### 4. Subir o stack

```bash
docker compose up -d
docker compose ps   # todos os serviços devem ficar "healthy"/"running"
```

Studio (painel administrativo do Supabase) fica disponível na porta 8000 do
Kong por padrão — ainda sem TLS/domínio nesse ponto, só acessível via
`http://<ip-da-vps>:8000` protegido pelo `DASHBOARD_USERNAME`/`PASSWORD`.

### 5. Reverse proxy + TLS (Caddy)

Hostinger não tem um edge gerenciado com SSL automático (como o Cloudflare
que o CLAUDE.md original assumia) — isso precisa ser configurado na própria
VPS. Caddy é o caminho mais simples (TLS automático via Let's Encrypt, sem
configuração manual de certificado):

```bash
sudo apt install -y caddy
```

`/etc/caddy/Caddyfile`:

```
supabase.seudominio.com.br {
  reverse_proxy localhost:8000
}
```

```bash
sudo systemctl reload caddy
```

A partir daqui, `https://supabase.seudominio.com.br` serve Kong (que roteia
internamente para Auth/PostgREST/Studio/Storage/Realtime pelo path).

### 6. Firewall

Expor publicamente só 80/443 (Caddy). Tudo mais — Postgres (5432), Kong
direto (8000), containers internos — só em `localhost`/rede interna do
Docker:

```bash
sudo ufw allow 22/tcp    # SSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

**O `ufw` não basta:** portas publicadas pelo Docker (`ports:` no compose)
entram direto no iptables e ficam acessíveis mesmo sem regra no `ufw`. O
compose oficial publica o Supavisor em `0.0.0.0:5432/6543` e o gateway em
`0.0.0.0:8000`. Usar o override de `ops/docker-compose.override.yml`
(prende tudo em `127.0.0.1`) e conferir de fora da VPS:

```bash
for p in 5432 6543 8000 8001; do nc -z -w 4 <ip-da-vps> $p && echo "$p ABERTA"; done
```

### 7. Aplicar as migrations do MMGIA

Com o stack no ar, aplicar `001` a `006` nesta ordem contra o Postgres do
Supabase (porta publicada localmente pelo compose, tipicamente 5432 em
`127.0.0.1`, senha = `POSTGRES_PASSWORD` do `.env`):

```bash
cd /caminho/do/projeto/mmgia/infra/supabase/migrations
for f in 001_submissions.sql 002_edit_code.sql 003_admin_profiles.sql 004_news.sql 005_legal.sql 006_rls_policies.sql 007_admin_profiles_email.sql 008_painel_functions.sql 009_drop_news.sql; do
  psql "postgresql://postgres:<POSTGRES_PASSWORD>@127.0.0.1:5432/postgres" -v ON_ERROR_STOP=1 -f "$f"
done
```

(Rodar via SSH tunnel ou direto na VPS — nunca expor a porta do Postgres à
internet para fazer isso remotamente.)

**Não rodar `test/000_stub_auth.sql` nem `test/901_functional_tests.sql`
aqui** — são só para testes locais fora do Supabase; `auth.users` e as
roles `anon`/`authenticated`/`service_role` já existem de verdade nesta
instância.

### 8. Criar os primeiros admins

Sem SQL direto (ver nota em `seeds/dev_seed.sql`) — pelo Studio
(`Authentication → Add user`, com e-mail confirmado) ou via API:

```bash
curl -X POST 'https://supabase.seudominio.com.br/auth/v1/admin/users' \
  -H "apikey: <SERVICE_ROLE_KEY>" \
  -H "Authorization: Bearer <SERVICE_ROLE_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"email":"seu-email@dominio.com.br","password":"troque-depois","email_confirm":true}'
```

O trigger (`003_admin_profiles.sql`) já cria o `admin_profile` com
`role='leitor'` automaticamente. Promover o primeiro usuário a
`super_admin` direto no banco (único passo que ainda precisa de SQL, porque
ninguém com permissão de promover existe ainda):

```sql
update public.admin_profiles set role = 'super_admin'
  where id = (select id from auth.users where email = 'seu-email@dominio.com.br');
```

Depois disso, promoções seguem pela tela "Usuários + Perfis" do admin
(CLAUDE.md, Tela 12) — quando ela estiver de fato ligada a este backend.

### 9. Seed de desenvolvimento (opcional, nunca em produção)

`seeds/dev_seed.sql` segue os mesmos passos 8 (criar os usuários de teste
antes) e depois promove os papéis + insere `legal_refs`/`submissions` de
exemplo. Ver o cabeçalho do arquivo.

### 10. Backups

Supabase self-hosted não faz backup automático por si só. Os scripts em
`ops/` instalam um `pg_dump` diário (03:30 UTC) com cópia externa num bucket
Cloudflare R2:

```bash
# na VPS, como root, com a pasta ops/ copiada (scp -r infra/supabase/ops root@vps:/root/mmgia-ops)
bash /root/mmgia-ops/install-backup.sh
```

Isso instala `/usr/local/bin/mmgia-backup`, `/etc/cron.d/mmgia-backup`,
logrotate para `/var/log/mmgia-backup.log` e cria `/etc/mmgia-backup.env`
(permissão 600). Cada execução grava `/root/backups/mmgia/mmgia-<data>.dump`
(formato custom do `pg_dump`, banco inteiro: `public` + `auth` + `storage`),
recusa dumps vazios/truncados, mantém 14 dias localmente e 60 dias no R2.

**Destino externo (R2):** criar o bucket `mmgia-backups` no painel da
Cloudflare (R2 → Create bucket) e um *API token* com permissão "Object Read
& Write" restrito a esse bucket. Na VPS:

```bash
rclone config create r2 s3 provider=Cloudflare \
  access_key_id=<ACCESS_KEY_ID> secret_access_key=<SECRET_ACCESS_KEY> \
  endpoint=https://<ACCOUNT_ID>.r2.cloudflarestorage.com no_check_bucket=true no_head=true
sed -i 's|^RCLONE_REMOTE=.*|RCLONE_REMOTE=r2:mmgia-backups|' /etc/mmgia-backup.env
mmgia-backup && rclone ls r2:mmgia-backups   # teste ponta a ponta
```

As credenciais ficam só em `/root/.config/rclone/rclone.conf` na VPS.

**Status (2026-12-15): ativo.** Bucket `mmgia-backups`, token
`mmgia-vps-backup` (Object Read & Write só nesse bucket). Duas armadilhas
encontradas:

- **Não usar "Client IP Address Filtering" no token do R2**: com o filtro
  em `2.25.149.198` (que é de fato o IP de saída da VPS), toda requisição
  S3 voltava `403 AccessDenied`. Sem o filtro, funcionou na hora.
- **rclone 1.60 (pacote do Ubuntu) + R2**: o upload dá certo, mas a
  conferência seguinte (`HEAD ?versionId=…`) volta `501 Not Implemented` e o
  rclone conta como falha. Resolvido com `no_head = true` no remote e
  `--s3-no-head` no script. Não usar `acl=private` no `rclone config
  create` (o R2 ignora ACL; tudo já é privado).

**Restaurar** (num banco vazio ou de teste — nunca por cima da produção
sem antes ter um dump do estado atual):

```bash
docker exec -i supabase-db pg_restore -U postgres -d postgres --clean --if-exists --no-owner \
  < /root/backups/mmgia/mmgia-<data>.dump
```

Para restaurar só os dados das avaliações: `pg_restore ... -t submissions`.

### 10b. Portainer (painel do Docker da VPS)

Já existia na VPS antes do MMGIA. Desde 2026-12-15 fica em
**`https://portainer.governanca.tech`**, servido pelo mesmo Caddy do Inji
(`/root/inji/Caddyfile`), com duas camadas de senha:

1. `basic_auth` do Caddy (usuário `operador`), pedido pelo navegador antes de
   qualquer coisa;
2. o login do próprio Portainer (usuário `root`).

O container `portainer` não publica porta nenhuma na internet (só
`127.0.0.1:9443`); o Caddy fala com ele em `portainer:9000` pela rede
`inji_web` (`docker network connect inji_web portainer` — sobrevive a
reinícios, mas **recriar o container exige refazer o connect**). Registro
DNS: `A portainer → IP da VPS`.

Senha do Portainer esquecida: `docker stop portainer && docker run --rm -v
portainer_data:/data portainer/helper-reset-password && docker start portainer`
(o usuário admin se chama `root`). Trocar a senha do `basic_auth`: gerar o
hash com `docker exec inji-caddy-1 caddy hash-password --plaintext '<nova>'`,
colar no Caddyfile e `docker exec inji-caddy-1 caddy reload --config
/etc/caddy/Caddyfile`.

Atualizar o Portainer (imagem fixada numa versão da linha LTS, nunca
`latest`, que pode saltar para a 3.x STS). Os dados ficam no volume
`portainer_data`; fazer cópia antes:

```bash
docker pull portainer/portainer-ce:<versão>
tar czf /root/backups/portainer/portainer_data-$(date +%F).tgz -C /var/lib/docker/volumes/portainer_data/_data .
docker stop portainer && docker rm portainer
docker run -d --name portainer --restart=always -p 127.0.0.1:9443:9443 \
  -v /var/run/docker.sock:/var/run/docker.sock -v portainer_data:/data \
  portainer/portainer-ce:<versão>
docker network connect inji_web portainer   # sem isto, o domínio dá 502
```

Versão atual: 2.45.5 (atualizada em 2026-12-15).

**Use para olhar (status, logs, recursos) e no máximo reiniciar.** Não
recriar nem editar containers do MMGIA pelo Portainer: eles dependem do
`docker-compose.override.yml` (portas em 127.0.0.1, `api-gw` na rede do
Caddy), que o Portainer não conhece — recriar o `supabase-envoy` por lá
derruba a API com 502.

### 11. Contas administrativas (pedido + aprovação)

Ninguém cria conta admin pelo Studio no dia a dia: a pessoa abre
`admin.governanca.tech` → **Solicitar acesso** (nome, e-mail, senha). O
GoTrue manda o e-mail de confirmação; a conta nasce `pendente` e sem acesso
(migration 010). Um `super_admin` vê o pedido em Gestão de usuários →
"Pedidos de acesso pendentes", escolhe o papel e aprova (ou recusa). O botão
Aprovar só habilita depois que o e-mail foi confirmado — e o banco aplica o
mesmo filtro, não só a UI.

Por isso o cadastro do GoTrue fica **aberto** (`DISABLE_SIGNUP=false`) mas
com `ENABLE_EMAIL_AUTOCONFIRM=false` e `ENABLE_PHONE_SIGNUP=false`. Cadastro
sem aprovação não dá acesso a nada; se aparecer spam de pedidos, a saída é
`DISABLE_SIGNUP=true` (e voltar a criar contas pelo Studio).

**Depende do SMTP (seção 12):** sem e-mail de confirmação, o pedido de
acesso falha.

### 12. E-mail transacional (SMTP via Resend)

**Status (2026-12-15): ativo em produção.** Domínio `governanca.tech`
verificado no Resend (região São Paulo; registros `resend._domainkey`,
`send`, `rsend` e `_dmarc` no DNS da Hostinger), remetente
`MMGIA <nao-responda@governanca.tech>`, API key `mmgia-supabase` só com
permissão de envio, guardada apenas no `.env` da VPS.

Sem SMTP real, o Supabase Auth não entrega o e-mail de "Esqueceu?" do
admin. Provedor escolhido: **Resend** (gratuito até 3 mil e-mails/mês).

1. Em resend.com → *Domains* → adicionar `governanca.tech` (ou um
   subdomínio, ex. `mail.governanca.tech`) e criar no DNS os registros que
   ele mostrar (SPF/DKIM, e MX do subdomínio de retorno). Esperar o status
   *Verified*.
2. *API Keys* → criar uma chave com permissão "Sending access" restrita a
   esse domínio.
3. No `.env` do Supabase na VPS (`/root/mmgia-supabase/.env`):

```
SMTP_ADMIN_EMAIL=nao-responda@governanca.tech
SMTP_HOST=smtp.resend.com
SMTP_PORT=465
SMTP_USER=resend
SMTP_PASS=<API key do Resend>
SMTP_SENDER_NAME=MMGIA
ENABLE_EMAIL_AUTOCONFIRM=false
ADDITIONAL_REDIRECT_URLS=https://admin.governanca.tech,http://localhost:3001
RATE_LIMIT_EMAIL_SENT=30
```

(`ADDITIONAL_REDIRECT_URLS`, `ENABLE_PHONE_SIGNUP=false` e `RATE_LIMIT_EMAIL_SENT=30` já estão aplicados
desde 2026-12-12.) `RATE_LIMIT_EMAIL_SENT`: o padrão do GoTrue é 2 e-mails
por hora **no total**, pouco até para confirmação + reset de senha — conferir
se o `docker-compose.yml` repassa essa variável para o serviço `auth`
(`GOTRUE_RATE_LIMIT_EMAIL_SENT`) e, se não, adicioná-la no override.

`ADDITIONAL_REDIRECT_URLS` é obrigatório: o admin pede o reset com
`redirectTo` = a própria origem (`packages/shared/src/lib/adminApi.ts`), e
o GoTrue ignora qualquer `redirectTo` fora dessa lista, mandando o link
para o `SITE_URL` (que não tem tela de nova senha).

4. Recriar só o serviço de auth para ler o `.env` novo:

```bash
cd /root/mmgia-supabase && docker compose -p mmgia up -d --force-recreate auth
docker logs supabase-auth --tail 20
```

5. Testar: em `admin.governanca.tech` → digitar o e-mail → "Esqueceu?". O
link do e-mail abre a tela "Definir nova senha" do próprio admin
(`apps/admin/src/components/AdminResetPassword.tsx`).

---

## O que ainda falta (fora do escopo deste schema)

- **Nenhum dos dois apps (`apps/web`, `apps/admin`) está ligado a este
  backend ainda** — hoje ambos operam 100% client-side, com os dados de
  exemplo embutidos em `packages/shared/src/types.ts` (`SEED_*`). Ligar o
  Onboarding/Avaliação ao `POST` de `submissions`, o Painel Público a
  `painel_aggregate`, e o admin a `admin_profiles`/CRUDs é o próximo passo,
  não implementado nesta mudança.
- Cliente JS: usar `@supabase/supabase-js` nos dois apps, apontando para
  `SUPABASE_PUBLIC_URL` + `ANON_KEY` (nunca a `SERVICE_ROLE_KEY` no
  frontend).
- Migração dos dados hoje só em `localStorage` (avaliações feitas antes de
  existir backend) — não há dado real para migrar ainda.

## Mapeamento banco ↔ frontend

Mesmo mapeamento documentado em `../README.md` (`AssessmentMetadata`,
`HistoricalRecord`, `regiao`/`poder` derivados no servidor, `periodo`
derivado de `created_at` na camada de API, as 45 práticas fixas em código).
