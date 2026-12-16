# Hospedagem dos apps (site público e admin) na VPS

Desde 2026-12-16 os dois apps saem da VPS, não mais da Vercel. São só
arquivos estáticos (build do Vite); não há servidor de aplicação.

Domínio oficial do site público: **`governancadeia.ia.br`** (DNS no
Registro.br, modo básico: endereço do site = IP da VPS; o `www` já vem
junto). `www.governancadeia.ia.br` e o antigo `mmgia.governanca.tech`
respondem 301 para ele, mantendo caminho e parâmetros. O admin continua em
`admin.governanca.tech` (DNS na Hostinger).

```
internet ─443─► Caddy do Inji (/root/inji/Caddyfile, HTTPS automático)
                  ├─ governancadeia.ia.br ──► mmgia-static:8081 ─► /srv/mmgia/web
                  ├─ www.governancadeia.ia.br, mmgia.governanca.tech ─► 301 para o de cima
                  ├─ admin.governanca.tech ─► mmgia-static:8082 ─► /srv/mmgia/admin
                  └─ supabase.governanca.tech ─► supabase-envoy:8000 (API)
```

| Arquivo | Na VPS | Função |
|---|---|---|
| `Caddyfile` | `/root/mmgia-static/Caddyfile` | servidor interno: rotas da SPA, cache, cabeçalhos de segurança |
| `docker-compose.yml` | `/root/mmgia-static/` | container `mmgia-static` (rede `inji_web`, sem porta pública) |
| `ativar-dominio.sh` | `/root/mmgia-static/` | liga um domínio no Caddy da frente (backup + validação + reload) |
| `ativar-dominio-novo.sh` | `/root/mmgia-static/` | ligou `governancadeia.ia.br` e o redirecionamento do domínio antigo |

## Publicar uma versão

Os arquivos chegam por **rsync com o usuário `mmgia-deploy`**, cuja chave SSH
só consegue gravar em `/srv/mmgia` (`command="rrsync /srv/mmgia",restrict` no
`authorized_keys`; shell e caminhos fora dali são recusados).

- Automático: `.github/workflows/ci.yml` — checa tipos, testa, compila e envia
  a cada push na `main` (precisa dos segredos listados no topo do workflow).
- Manual (emergência), da raiz do repo, com a chave de deploy:
  ```sh
  npm run build
  for app in web admin; do
    rsync -rz --delay-updates -e "ssh -i <chave-deploy>" apps/$app/dist/ mmgia-deploy@<IP-da-VPS>:$app/
  done
  ```
  Sem `--delete` de propósito: chunks antigos (nome com hash) continuam
  disponíveis para quem está com a página aberta durante a troca.

**Nunca compilar sem `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY`**: o site sobe
em branco (aconteceu na Vercel em 2026-12-15). O workflow barra esse caso.

## Cabeçalhos de segurança

HSTS, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`,
`Permissions-Policy` e CSP — **CSP aplicado (bloqueando)** desde 2026-12-16,
depois de validado no navegador (painel com 11 chamadas ao banco, avaliação,
console limpo) e de conferir no build que `Function("return this")` das
libs é só fallback. Depois de editar o `Caddyfile`:
`cd /root/mmgia-static && docker compose -p mmgia-static restart`.

Se um app passar a usar um domínio externo novo (fonte, API, imagem), ele
precisa entrar na diretiva certa do CSP, senão o navegador bloqueia.

## Voltar para a Vercel (plano B)

Os projetos `mmgia` e `mmgia-admin` continuam na Vercel, parados. Para voltar:
na zona DNS de `governanca.tech` (Hostinger), trocar os registros A `mmgia` e
`admin` de volta pelos CNAMEs da Vercel (valores em Vercel → projeto →
Settings → Domains) e religar os domínios nos projetos. O
`governancadeia.ia.br` nunca esteve na Vercel: para ele, cadastrar o domínio
no projeto `mmgia` antes de trocar o endereço no Registro.br.
