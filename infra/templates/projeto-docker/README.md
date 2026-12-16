# Modelo: projeto novo com imagem Docker, gerenciado pelo Portainer

Para projetos **novos** na VPS (o MMGIA continua como está — ver
`infra/VPS.md`). O código vira uma imagem versionada no GitHub Container
Registry, e a stack é criada e editada direto no Portainer, com controle total.

```
push / tag v1.2.3 ─► GitHub Actions monta a imagem ─► ghcr.io/<dono>/<projeto>:1.2.3
                                                          │
Portainer (stack <projeto>-app) ──── "Pull and redeploy" ◄┘
        │ rede edge, alias <projeto>-app
        ▼
Caddy da stack edge (HTTPS) ◄── sites/<projeto>.caddy ◄── DNS do domínio → VPS
```

| Arquivo | Para onde vai |
|---|---|
| `.github/workflows/imagem.yml` | `.github/workflows/` do repositório do projeto |
| `Dockerfile.site-estatico` + `Caddyfile.site-estatico` | raiz do projeto, como `Dockerfile` e `Caddyfile` (site Vite/React…) |
| `Dockerfile.api-node` | raiz do projeto, como `Dockerfile` (API Node) |
| `stack-portainer.yml` | colar no Portainer: Stacks → Add stack → Web editor |
| `site.caddy.example` | VPS: `/opt/stacks/edge/sites/<projeto>.caddy` |

## Uma vez só: Portainer acessar imagens privadas

Se o repositório for público, a imagem também é e este passo não é preciso.

1. GitHub → Settings → Developer settings → Personal access tokens →
   **Tokens (classic)** → escopo **`read:packages`** só (nada de escrita).
2. Portainer → **Registries** → Add registry → **Custom registry**:
   nome `ghcr`, URL `ghcr.io`, autenticação com o usuário do GitHub e o token.
3. Ao criar a stack, o Portainer usa esse registro para baixar a imagem.

## Passo a passo de cada projeto

1. **Repositório:** copiar o workflow e o `Dockerfile` do tipo certo; push na
   `main`. Conferir a imagem em GitHub → perfil → Packages.
2. **Versão:** `git tag v1.0.0 && git push origin v1.0.0` gera `:1.0.0`.
3. **Portainer:** Stacks → Add stack, nome `<projeto>-<parte>`, colar
   `stack-portainer.yml` com o nome e a versão; segredos em *Environment
   variables*; **Deploy the stack**.
4. **Domínio:** registro A para o IP da VPS; criar
   `/opt/stacks/edge/sites/<projeto>.caddy` (modelo `site.caddy.example`),
   validar e recarregar o Caddy (comandos no próprio arquivo). Esta etapa é por
   SSH porque a stack `edge` não é editada pelo Portainer.
5. **Atualizar:** nova tag (`v1.0.1`) → no Portainer, editar a stack trocando
   a versão → **Update the stack** (marcar *Re-pull image*).
6. **Voltar versão:** editar a stack e pôr a versão anterior → Update.

## Regras

- Versão fixa na stack (`:1.0.1`), nunca `latest`.
- Segredos só nas variáveis da stack — nunca no `Dockerfile`, na imagem ou no
  git (quem tem a imagem lê tudo que está dentro dela).
- Dados (banco, uploads) em volumes, nunca na imagem; cada projeto com banco
  precisa do próprio backup (`<projeto>-backup`).
- Só o serviço público na rede `edge`, com alias `<projeto>-<serviço>`.
- Imagem base desatualizada = falha de segurança: refazer a imagem quando sair
  versão nova do Node/Caddy (o Dependabot do GitHub avisa).
- Registrar o projeto e as portas (se houver) em `infra/VPS.md`.
