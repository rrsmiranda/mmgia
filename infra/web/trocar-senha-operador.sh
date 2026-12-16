#!/bin/bash
# Troca a senha do usuário "operador" (basic_auth do Caddy na frente do
# Portainer). A senha é digitada sem eco e só o hash bcrypt vai para o
# Caddyfile. Rodar NA VPS, em um terminal interativo:
#   ssh -t -i ~/.ssh/mmgia_vps root@<IP> /root/mmgia-static/trocar-senha-operador.sh
set -euo pipefail
CF=/root/inji/Caddyfile
grep -qE '^\s+operador \$2' "$CF" || { echo "linha do operador não encontrada no Caddyfile"; exit 1; }
read -rsp "Nova senha do operador (mín. 16 caracteres): " P1; echo
read -rsp "Repita a senha: " P2; echo
[ "$P1" = "$P2" ] || { echo "As senhas não conferem. Nada foi alterado."; exit 1; }
[ ${#P1} -ge 16 ] || { echo "Senha curta demais. Nada foi alterado."; exit 1; }
HASH=$(printf '%s\n' "$P1" | docker exec -i inji-caddy-1 caddy hash-password 2>/dev/null | tail -1)
unset P1 P2
case "$HASH" in \$2*) ;; *) echo "Falha ao gerar o hash. Nada foi alterado."; exit 1;; esac
cp "$CF" "$CF.bak-$(date +%F-%H%M%S)"
TMP=$(mktemp)
awk -v h="$HASH" '{ if ($1=="operador" && $2 ~ /^\$2/) { sub(/\$2[^ ]*$/, h) } print }' "$CF" > "$TMP"
docker run --rm -v "$TMP":/c:ro caddy:2-alpine caddy validate --config /c --adapter caddyfile >/dev/null 2>&1 \
  || { echo "Caddyfile inválido. Nada foi alterado."; rm -f "$TMP"; exit 1; }
cat "$TMP" > "$CF"; rm -f "$TMP"   # cat > preserva o inode montado no container
docker exec inji-caddy-1 caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1
echo "Senha do operador trocada. A antiga deixou de valer."
