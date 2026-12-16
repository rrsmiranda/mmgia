#!/bin/sh
# Liga um domínio do MMGIA no Caddy da frente (/root/inji/Caddyfile, do Inji),
# repassando para o container mmgia-static. Idempotente.
#   ativar-dominio.sh admin.governanca.tech 8082
#   ativar-dominio.sh mmgia.governanca.tech 8081
# Só rodar DEPOIS que o DNS do domínio já apontar para a VPS: o Caddy emite o
# certificado na hora (HTTP-01), e sem o DNS certo a emissão falha.
set -eu
HOST="$1"; PORT="$2"
CF=/root/inji/Caddyfile
if grep -q "^$HOST {" "$CF"; then echo "$HOST já ativo"; exit 0; fi
cp "$CF" "$CF.bak-$(date +%F-%H%M%S)"
TMP=$(mktemp)
cat "$CF" > "$TMP"
printf '\n# MMGIA: arquivos estáticos (container mmgia-static, ver infra/web/)\n%s {\n    reverse_proxy mmgia-static:%s\n}\n' "$HOST" "$PORT" >> "$TMP"
docker run --rm -v "$TMP":/c:ro caddy:2-alpine caddy validate --config /c --adapter caddyfile >/dev/null 2>&1 \
  || { echo "Caddyfile inválido, nada alterado"; rm -f "$TMP"; exit 1; }
# cat > (e não mv/sed -i): o arquivo é montado no container pelo inode.
cat "$TMP" > "$CF"; rm -f "$TMP"
docker exec inji-caddy-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
echo "$HOST ativado"
