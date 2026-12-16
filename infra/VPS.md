# Infraestrutura da VPS — mapa e convenção

A VPS (Hostinger, Ubuntu, Docker) hospeda o MMGIA e está pronta para outros
projetos. Tudo roda em stacks do Docker Compose, visíveis no Portainer.
Organização feita em 2026-12-16 (ver `PLANO_REORGANIZACAO_VPS.md`).

## Stacks atuais

| Stack | Pasta na VPS | Repo | O que é |
|---|---|---|---|
| `edge` | `/opt/stacks/edge` | `infra/edge/` | Caddy: única porta de entrada (80/443), HTTPS de todos os projetos |
| `portainer` | `/opt/stacks/portainer` | `infra/portainer/` | painel do Docker (`portainer.governanca.tech`) |
| `mmgia-supabase` | `/opt/stacks/mmgia-supabase` | `infra/supabase/` | banco, Auth e API do MMGIA |
| `mmgia-web` | `/opt/stacks/mmgia-web` | `infra/web/` | site (`governancadeia.ia.br`) e admin (`admin.governanca.tech`) |

```
internet ─80/443─► edge (Caddy) ── rede "edge" ──┬─► mmgia-web   (alias mmgia-web)
                                                  ├─► supabase-envoy (alias mmgia-api) ─► rede interna do mmgia-supabase
                                                  └─► portainer   (alias portainer)
```

## Convenção (todo projeto novo segue)

| Item | Padrão |
|---|---|
| Stack | `<projeto>-<parte>` (ex.: `fulano-api`, `fulano-web`); infraestrutura compartilhada com nome curto (`edge`, `portainer`) |
| Nome no compose | `name: <stack>` no topo do `docker-compose.yml` (ou `COMPOSE_PROJECT_NAME` no `.env`), para não depender de `-p` |
| Pasta | `/opt/stacks/<stack>/` (compose, `.env`, configs) |
| Arquivos publicados | `/srv/<projeto>/` |
| Backups | `/var/backups/<projeto>/` (permissão 700) |
| Rede compartilhada | só `edge`, e só para o serviço que o Caddy precisa alcançar; o resto fica na rede interna da stack |
| Nome na rede `edge` | alias `<projeto>-<serviço>` — nunca nomes genéricos (`web`, `db`, `api`), que colidem entre projetos |
| Domínios | um arquivo por projeto em `/opt/stacks/edge/sites/<projeto>.caddy` |
| Portas | nenhuma pública além de 80/443 do `edge`; manutenção só em `127.0.0.1`, registrada na tabela abaixo |
| Deploy | usuário `<projeto>-deploy` com chave restrita por `rrsync` a `/srv/<projeto>` |
| Backup | `/usr/local/bin/<projeto>-backup`, `/etc/cron.d/<projeto>-backup`, bucket R2 `<projeto>-backups` |
| Imagens | versão fixa, nunca `latest` |
| Segredos | só no `.env` da pasta da stack (permissão 600), nunca no git |

### Colocar um projeto novo no ar

1. Criar `/opt/stacks/<stack>/docker-compose.yml` com `name: <stack>`, o
   serviço público na rede `edge` (externa) com alias `<projeto>-<serviço>`.
2. `docker compose up -d` na pasta.
3. Criar `/opt/stacks/edge/sites/<projeto>.caddy` com os domínios apontando
   para o alias. Validar e recarregar:
   ```sh
   docker exec edge-caddy-1 caddy validate --config /etc/caddy/Caddyfile
   docker exec edge-caddy-1 caddy reload --config /etc/caddy/Caddyfile
   ```
4. DNS: registro A do domínio para o IP da VPS. O certificado sai sozinho no
   primeiro acesso.
5. Registrar portas (se houver) na tabela abaixo e o projeto na tabela de stacks.

### Projetos novos com imagem Docker e Portainer (recomendado)

O MMGIA fica como está (linha de comando, "Limited" no Portainer). Projetos
novos podem nascer como **imagem versionada no `ghcr.io` + stack criada no
Portainer**, com controle total (editar, atualizar versão, voltar versão pela
tela). Modelos prontos e passo a passo: `infra/templates/projeto-docker/`.
A convenção acima vale igual (nome da stack, alias na rede `edge`, um arquivo
de site no `edge`, segredos fora do git e da imagem).

**Atenção:** o Supabase do MMGIA usa nomes de container fixos (`supabase-db`,
`supabase-envoy`, `realtime-dev.supabase-realtime`…). Um segundo projeto com
Supabase na mesma VPS precisa trocar esses nomes no override dele antes de
subir, senão os dois brigam pelo mesmo nome.

## Portas

| Porta (host) | Onde escuta | Stack | Uso |
|---|---|---|---|
| 80, 443 | público | `edge` | HTTP/HTTPS de todos os projetos |
| 22 | público | sistema | SSH (só chave) |
| 8001 | 127.0.0.1 | `mmgia-supabase` | gateway da API / Studio (túnel SSH) |
| 5432, 6543 | 127.0.0.1 | `mmgia-supabase` | Postgres via Supavisor (túnel SSH) |
| 9443 | 127.0.0.1 | `portainer` | Portainer direto (túnel SSH) |

## Regras

- Portainer: nas stacks criadas por linha de comando ("Limited": `edge`,
  `portainer`, `mmgia-*`), só olhar, ver logs e reiniciar — não recriar por ele.
  Stacks criadas pelo próprio Portainer (projetos novos) podem ser editadas lá.
- Mudança no Caddy: sempre validar antes de recarregar; um erro derruba todos
  os sites.
- Volumes antigos da reorganização (`inji_*`, `mmgia_db-config`,
  `mmgia_deno-cache`) ficam até 2027-01-15; apagar só com confirmação.
