#!/bin/bash
# Troca a senha do usuário "operador" (basic_auth do Caddy na frente do
# Portainer). A senha é digitada sem eco e só o hash bcrypt vai para o
# arquivo do site do Portainer na stack "edge". Rodar NA VPS, em um terminal
# interativo:
#   ssh -t -i ~/.ssh/mmgia_vps root@<IP> /opt/stacks/edge/trocar-senha-operador.sh
set -euo pipefail
CF=/opt/stacks/edge/sites/portainer.caddy
C=edge-caddy-1
grep -qE '^\s+operador \$2' "$CF" || { echo "linha do operador não encontrada em $CF"; exit 1; }
read -rsp "Nova senha do operador (mín. 16 caracteres): " P1; echo
read -rsp "Repita a senha: " P2; echo
[ "$P1" = "$P2" ] || { echo "As senhas não conferem. Nada foi alterado."; exit 1; }
[ ${#P1} -ge 16 ] || { echo "Senha curta demais. Nada foi alterado."; exit 1; }
HASH=$(printf '%s\n' "$P1" | docker exec -i "$C" caddy hash-password 2>/dev/null | tail -1)
unset P1 P2
case "$HASH" in \$2*) ;; *) echo "Falha ao gerar o hash. Nada foi alterado."; exit 1;; esac
cp "$CF" "$CF.bak-$(date +%F-%H%M%S)"
TMP=$(mktemp)
awk -v h="$HASH" '{ if ($1=="operador" && $2 ~ /^\$2/) { sub(/\$2[^ ]*$/, h) } print }' "$CF" > "$TMP"
cat "$TMP" > "$CF"; rm -f "$TMP"
if ! docker exec "$C" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
  cp "$(ls -t "$CF".bak-* | head -1)" "$CF"; echo "Configuração inválida; arquivo anterior restaurado."; exit 1
fi
docker exec "$C" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1
echo "Senha do operador trocada. A antiga deixou de valer."
