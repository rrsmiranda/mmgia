# Plano de reorganização da VPS (nomes, pastas e redes)

Status: **executado em 2026-12-16** (etapas 0 a 5). Quedas medidas: edge 3 s,
API 2 s, Portainer 2 s, mmgia-web 1 s, Supabase 54 s. Pendente só o item 3 da
etapa 5 (apagar volumes antigos depois de 2027-01-15, com confirmação).

Objetivo: deixar a VPS pronta para receber outros projetos em Docker/Portainer
sem conflito de nomes, com um padrão que qualquer pessoa entenda olhando o
Portainer. Hoje o MMGIA depende de uma stack chamada `inji`, de um projeto que
foi desativado.

---

## 1. Convenção (vale para tudo que entrar na VPS daqui em diante)

| Item | Padrão | Exemplo |
|---|---|---|
| Stack (projeto do compose) | `<projeto>-<parte>`; infraestrutura compartilhada com nome curto | `mmgia-supabase`, `mmgia-web`, `edge`, `portainer` |
| Pasta da stack | `/opt/stacks/<stack>/` (compose, `.env`, configs) | `/opt/stacks/mmgia-web/` |
| Arquivos publicados | `/srv/<projeto>/` | `/srv/mmgia/web`, `/srv/mmgia/admin` |
| Backups | `/var/backups/<projeto>/` | `/var/backups/mmgia/` |
| Rede compartilhada | só `edge`; entra nela **apenas** o serviço que o Caddy precisa alcançar | `edge` |
| Nome na rede `edge` | sempre um alias `<projeto>-<serviço>`, nunca nomes genéricos (`web`, `db`, `api`) | `mmgia-web`, `mmgia-api` |
| Site no Caddy | um arquivo por projeto: `/opt/stacks/edge/sites/<projeto>.caddy` | `sites/mmgia.caddy` |
| Portas | nenhuma pública, exceto 80/443 do `edge`; manutenção só em `127.0.0.1` e anotada na tabela da seção 6 | `127.0.0.1:9443` |
| Usuário de deploy | `<projeto>-deploy`, chave restrita por `rrsync` a `/srv/<projeto>` | `mmgia-deploy` |
| Backup | script `/usr/local/bin/<projeto>-backup`, cron `/etc/cron.d/<projeto>-backup`, bucket R2 `<projeto>-backups` | `mmgia-backup` |
| Imagens | versão fixa, nunca `latest` | `caddy:2.11-alpine`, `portainer-ce:2.45.5` |

Por que alias na rede `edge`: o Docker resolve nomes de serviço em redes
compartilhadas. Se dois projetos tiverem um serviço `web` na mesma rede, o
Caddy pode mandar tráfego para o projeto errado.

---

## 2. Estado atual × estado final

| Hoje | Depois | Etapa |
|---|---|---|
| stack `inji` (só o Caddy sobrou) em `/root/inji` | stack **`edge`** em `/opt/stacks/edge` | 1 |
| rede `inji_web` | rede **`edge`** | 1 |
| um `Caddyfile` com todos os sites | `Caddyfile` + `sites/mmgia.caddy`, `sites/portainer.caddy` | 1 |
| Portainer criado com `docker run` | stack **`portainer`** em `/opt/stacks/portainer` | 2 |
| stack `mmgia-static` em `/root/mmgia-static` | stack **`mmgia-web`** em `/opt/stacks/mmgia-web` | 3 |
| stack `mmgia` em `/root/mmgia-supabase` | stack **`mmgia-supabase`** em `/opt/stacks/mmgia-supabase` | 4 |
| backups em `/root/backups/…` e `/root/inji/backups` | `/var/backups/<projeto>/` | 5 |

**Fica como está, de propósito:** os nomes fixos dos containers do Supabase
(`supabase-db`, `supabase-envoy`, `realtime-dev.supabase-realtime`…). O nome do
Realtime é usado pelo próprio Supabase como identificador interno, e o script de
backup usa `supabase-db`. Isso só vira problema se um **segundo projeto com
Supabase** entrar na VPS; nesse caso, tratar antes como etapa própria.

---

## 3. Etapas

Ordem obrigatória: 0 → 1 → (2, 3 em qualquer ordem) → 4 → 5.
As etapas 1, 2 e 3 cabem numa mesma janela de ~15 min (queda total ~40 s).
A etapa 4 vai numa janela separada, de pouco uso (queda de 1 a 3 min).

### Etapa 0 — Preparação (sem queda)

1. Backup do banco do MMGIA agora (`mmgia-backup`) e **teste de restauração**
   num container Postgres temporário (contar tabelas e linhas de `submissions`).
2. Cópia de segurança (`tar`) de: `/root/inji`, `/root/mmgia-static`,
   `/root/mmgia-supabase/.env` e `docker-compose.override.yml`, volumes
   `inji_caddy_data`, `inji_caddy_config` e `portainer_data`.
3. Criar `infra/README.md` no repositório com a convenção da seção 1 e a tabela
   de portas da seção 6.
4. Registrar o "antes": `docker ps`, `docker network ls`, `docker volume ls` e
   o status HTTP de cada domínio, para comparar no fim.

Verificação: restauração do backup bate com o banco de produção.

### Etapa 1 — `inji` → `edge` (queda ~30 s em todos os domínios)

1. `docker network create edge`.
2. Ligar à rede `edge`, **sem reiniciar**, os containers que o Caddy alcança:
   `supabase-envoy` (alias `mmgia-api`), `mmgia-static` (alias `mmgia-web`) e
   `portainer` (alias `portainer`).
3. Montar `/opt/stacks/edge/`:
   - `docker-compose.yml`: projeto `edge`, imagem do Caddy com versão fixa,
     portas 80/443, volumes `edge_caddy_data`/`edge_caddy_config`, rede `edge`;
   - `Caddyfile` só com as opções globais e `import sites/*.caddy`;
   - `sites/mmgia.caddy`: `governancadeia.ia.br`, `www` e
     `mmgia.governanca.tech` (redirecionamentos), `admin.governanca.tech`,
     `supabase.governanca.tech`, usando os aliases novos;
   - `sites/portainer.caddy`: `portainer.governanca.tech` com o `basic_auth`
     (mesmo hash de hoje).
4. Validar o Caddyfile num container temporário **ligado à rede `edge`** (para
   os nomes resolverem).
5. **Janela de queda:** parar `inji-caddy-1` → copiar os volumes de
   certificado para `edge_caddy_*` (evita reemitir os 6 certificados) → subir o
   `edge`.
6. Verificar: os 6 domínios respondem como no "antes", certificados válidos,
   redirecionamentos 301, `basic_auth` do Portainer pedindo senha.
7. Trocar `inji_web` → `edge` no `docker-compose.override.yml` do Supabase
   (alias `mmgia-api`) e recriar só o `api-gw` (alguns segundos sem API).
8. Atualizar os scripts `ativar-dominio*.sh` e `trocar-senha-operador.sh` para
   o novo caminho e o novo container.

Volta atrás: `docker compose -p edge down` e
`cd /root/inji && docker compose -p inji up -d caddy` (volumes antigos intactos).

### Etapa 2 — Portainer em compose (queda ~10 s só no Portainer)

1. `/opt/stacks/portainer/docker-compose.yml`: imagem `portainer-ce:2.45.5`,
   volume **existente** `portainer_data` (declarado como externo, sem copiar),
   `127.0.0.1:9443`, rede `edge` com alias `portainer`.
2. Remover o container atual (o volume fica) e subir a stack.
3. Verificar: login com as mesmas contas, as 3 stacks aparecem, o acesso pelo
   domínio funciona.

Volta atrás: o mesmo `docker run` de hoje (documentado em
`infra/supabase/README.md`, seção 10b).

### Etapa 3 — `mmgia-static` → `mmgia-web` (queda ~2 s no site e no admin)

1. `/opt/stacks/mmgia-web/` com o mesmo `Caddyfile` interno; projeto
   `mmgia-web`; rede `edge` com alias `mmgia-web`; `/srv/mmgia` somente leitura.
2. Derrubar `mmgia-static` e subir `mmgia-web` em sequência.
3. Verificar: site, admin, redirecionamentos e cabeçalhos de segurança (CSP,
   HSTS).
4. Nada muda no deploy: o usuário `mmgia-deploy` continua gravando em
   `/srv/mmgia`.

Volta atrás: `cd /root/mmgia-static && docker compose -p mmgia-static up -d`.

### Etapa 4 — `mmgia` → `mmgia-supabase` (janela própria; queda de 1 a 3 min)

Por que é a mais delicada: renomear a stack muda o nome dos volumes, e o
volume `mmgia_db-config` guarda a **chave de criptografia** do banco
(pgsodium). Os dados do banco ficam na pasta `volumes/db/data` (68 MB), que
precisa ser movida com o banco parado.

Pré-requisitos: etapa 0 com restauração testada **no mesmo dia**; aviso aos
admins; horário de pouco uso.

1. Backup final (`mmgia-backup`) imediatamente antes.
2. `docker compose -p mmgia down` (**sem `-v`**: os volumes ficam).
3. Mover `/root/mmgia-supabase` → `/opt/stacks/mmgia-supabase`.
4. Copiar `mmgia_db-config` → `mmgia-supabase_db-config` (o `deno-cache` não
   precisa: é cache e se recria).
5. No `.env`: `COMPOSE_PROJECT_NAME=mmgia-supabase` (o `COMPOSE_FILE` com o
   override continua).
6. `docker compose up -d` e aguardar todos os containers saudáveis.
7. Verificar:
   - login no admin;
   - painel público com dados;
   - envio de uma avaliação de teste e exclusão dela pelo admin;
   - e-mail de recuperação de senha chegando;
   - `mmgia-backup` rodando de ponta a ponta, inclusive o envio ao R2.

Volta atrás: `docker compose down`, mover a pasta de volta e
`docker compose -p mmgia up -d` (volume antigo intacto).

### Etapa 5 — Limpeza e documentação (sem queda)

1. `docker compose -p inji down` (remove o container antigo do Caddy e a rede
   `inji_web`, mantendo os volumes).
2. Arquivar `/root/inji` (com os backups do Inji) em `/var/backups/inji/`.
   Mover `/root/backups/mmgia` → `/var/backups/mmgia` e
   `/root/backups/portainer` → `/var/backups/portainer`, ajustando `BACKUP_DIR`
   em `/etc/mmgia-backup.env`.
3. **Depois de 30 dias sem problemas, e com confirmação:** apagar os volumes
   `inji_caddy_data`, `inji_caddy_config`, `inji_pgdata` e `mmgia_db-config`
   e as pastas antigas.
4. Atualizar:
   - `infra/supabase/README.md` e `infra/web/README.md`;
   - `CLAUDE.md`;
   - `HISTORICO_SESSOES.md` e a memória do projeto;
   - a aba Infraestrutura do admin (tirar "divide o servidor com outra
     aplicação");
   - o infográfico publicado.
5. Comparar com o "antes" da etapa 0.

---

## 4. Riscos e como cada um é coberto

| Risco | Cobertura |
|---|---|
| Caddy novo não sobe e todos os sites caem | config validada antes, na mesma rede; volta atrás em 1 comando, volumes antigos intactos |
| Certificados reemitidos em massa (limite do Let's Encrypt) | cópia dos volumes de certificado antes de subir o `edge` |
| Perder a chave de criptografia do banco | volume copiado, nunca movido; o original só é apagado após 30 dias |
| Dados do banco corrompidos na mudança de pasta | banco parado antes; backup final + restauração testada no dia |
| Alguém subir o compose antigo por engano | pastas antigas arquivadas na etapa 5 |

## 5. O que não muda

Domínios, DNS, certificados (copiados), senhas, contas do admin, chave de
deploy, workflow do GitHub, backup no R2, URLs da API.

## 6. Tabela de portas (manter atualizada)

| Porta (host) | Onde escuta | Stack | Uso |
|---|---|---|---|
| 80, 443 | público | `edge` | HTTP/HTTPS de todos os projetos |
| 22 | público | sistema | SSH (só chave) |
| 8001 | 127.0.0.1 | `mmgia-supabase` | gateway da API (túnel SSH) |
| 5432, 6543 | 127.0.0.1 | `mmgia-supabase` | Postgres via Supavisor (túnel SSH) |
| 9443 | 127.0.0.1 | `portainer` | Portainer direto (túnel SSH) |
