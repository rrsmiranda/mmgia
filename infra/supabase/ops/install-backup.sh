#!/usr/bin/env bash
# Instala o backup diário na VPS. Rodar como root, a partir desta pasta:
#   bash install-backup.sh
# Idempotente: pode rodar de novo sem duplicar nada.
set -euo pipefail
cd "$(dirname "$0")"

command -v rclone >/dev/null || { apt-get update -qq && apt-get install -y -qq rclone; }

install -m 755 mmgia-backup.sh /usr/local/bin/mmgia-backup

if [ ! -f /etc/mmgia-backup.env ]; then
  cat >/etc/mmgia-backup.env <<'EOF'
# Configuração do backup do MMGIA — ver infra/supabase/README.md, seção "Backups".
DB_CONTAINER=supabase-db
BACKUP_DIR=/root/backups/mmgia
LOCAL_DAYS=14
REMOTE_DAYS=60
# Destino externo (rclone remote:bucket). Vazio = só local.
RCLONE_REMOTE=
EOF
  chmod 600 /etc/mmgia-backup.env
fi

# 03:30 UTC (00:30 em Brasília), fora do horário de uso.
cat >/etc/cron.d/mmgia-backup <<'EOF'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 3 * * * root /usr/local/bin/mmgia-backup >>/var/log/mmgia-backup.log 2>&1
EOF
chmod 644 /etc/cron.d/mmgia-backup

cat >/etc/logrotate.d/mmgia-backup <<'EOF'
/var/log/mmgia-backup.log {
  monthly
  rotate 6
  compress
  missingok
  notifempty
}
EOF

echo "Instalado. Teste agora com: mmgia-backup && tail /var/log/mmgia-backup.log"
