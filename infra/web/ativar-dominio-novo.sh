#!/bin/sh
# Troca de domínio do site público (2026-12-16):
#   governancadeia.ia.br        -> site (mmgia-static:8081)
#   www.governancadeia.ia.br    -> 301 para governancadeia.ia.br
#   mmgia.governanca.tech       -> 301 para governancadeia.ia.br (mesmo caminho)
# Uso: ativar-dominio-novo.sh novo      (liga o domínio novo + www)
#      ativar-dominio-novo.sh redirect  (domínio antigo passa a redirecionar)
# Só rodar com o DNS já apontando para a VPS (certificado é emitido na hora).
set -eu
CF=/root/inji/Caddyfile
TMP=$(mktemp); cat "$CF" > "$TMP"
case "$1" in
  novo)
    grep -q '^governancadeia.ia.br {' "$CF" && { echo "já ativo"; rm -f "$TMP"; exit 0; }
    cat >> "$TMP" <<'BLK'

# MMGIA: site público no domínio oficial (container mmgia-static, ver infra/web/)
governancadeia.ia.br {
    reverse_proxy mmgia-static:8081
}
www.governancadeia.ia.br {
    redir https://governancadeia.ia.br{uri} permanent
}
BLK
    ;;
  redirect)
    grep -q 'redir https://governancadeia.ia.br{uri} permanent' "$TMP" || { echo "ative o domínio novo antes"; rm -f "$TMP"; exit 1; }
    # troca o bloco "mmgia.governanca.tech { reverse_proxy … }" por um redirecionamento
    awk '
      /^mmgia\.governanca\.tech \{/ { print "mmgia.governanca.tech {"; print "    redir https://governancadeia.ia.br{uri} permanent"; skip=1; next }
      skip && /^\}/ { print; skip=0; next }
      skip { next }
      { print }' "$TMP" > "$TMP.2" && mv "$TMP.2" "$TMP"
    ;;
  *) echo "uso: $0 novo|redirect"; exit 2 ;;
esac
cp "$CF" "$CF.bak-$(date +%F-%H%M%S)"
docker run --rm -v "$TMP":/c:ro caddy:2-alpine caddy validate --config /c --adapter caddyfile >/dev/null 2>&1 \
  || { echo "Caddyfile inválido, nada alterado"; rm -f "$TMP"; exit 1; }
cat "$TMP" > "$CF"; rm -f "$TMP"   # cat > preserva o inode montado no container
docker exec inji-caddy-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile 2>/dev/null
echo "ok: $1"
