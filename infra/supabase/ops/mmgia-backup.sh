#!/usr/bin/env bash
# Backup diário do banco do MMGIA (Supabase self-hosted).
#
# Instalado em /usr/local/bin/mmgia-backup e chamado pelo cron
# (/etc/cron.d/mmgia-backup). Faz:
#   1. pg_dump do banco inteiro (schemas public + auth + storage) em formato
#      custom (-Fc), que o pg_restore consegue restaurar seletivamente;
#   2. guarda em $BACKUP_DIR com retenção local de $LOCAL_DAYS dias;
#   3. envia uma cópia para o bucket R2 (rclone remote "$RCLONE_REMOTE"), com
#      retenção remota de $REMOTE_DAYS dias.
#
# Configuração em /etc/mmgia-backup.env (permissão 600, nunca no git).
# Restauração: ver infra/supabase/README.md, seção "Backups".
set -euo pipefail

ENV_FILE=/etc/mmgia-backup.env
# shellcheck source=/dev/null
[ -f "$ENV_FILE" ] && . "$ENV_FILE"

DB_CONTAINER="${DB_CONTAINER:-supabase-db}"
BACKUP_DIR="${BACKUP_DIR:-/root/backups/mmgia}"
LOCAL_DAYS="${LOCAL_DAYS:-14}"
REMOTE_DAYS="${REMOTE_DAYS:-60}"
RCLONE_REMOTE="${RCLONE_REMOTE:-}"   # ex.: r2:mmgia-backups  (vazio = só local)

log() { echo "[$(date -Is)] $*"; }

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

STAMP="$(date +%F_%H%M)"
FILE="$BACKUP_DIR/mmgia-$STAMP.dump"
TMP="$FILE.partial"

log "pg_dump -> $FILE"
docker exec "$DB_CONTAINER" pg_dump -U postgres -d postgres -Fc --no-owner >"$TMP"

# Um dump válido em formato custom começa com "PGDMP"; arquivo vazio ou
# truncado não pode substituir os backups bons da retenção.
if [ "$(head -c 5 "$TMP")" != "PGDMP" ] || [ "$(stat -c %s "$TMP")" -lt 10000 ]; then
  log "ERRO: dump inválido ou pequeno demais ($(stat -c %s "$TMP") bytes) — abortando"
  rm -f "$TMP"
  exit 1
fi
mv "$TMP" "$FILE"
chmod 600 "$FILE"
log "ok: $(du -h "$FILE" | cut -f1)"

find "$BACKUP_DIR" -name 'mmgia-*.dump' -mtime +"$LOCAL_DAYS" -print -delete

if [ -n "$RCLONE_REMOTE" ]; then
  log "upload -> $RCLONE_REMOTE"
  # --s3-no-head: depois do PUT, o rclone confere o objeto com
  # HEAD ?versionId=…, que o R2 não implementa (501). A integridade já é
  # garantida pelo Content-MD5 do PUT, que o R2 valida.
  rclone copy "$FILE" "$RCLONE_REMOTE/" --s3-no-check-bucket --s3-no-head
  rclone delete "$RCLONE_REMOTE/" --min-age "${REMOTE_DAYS}d" --include 'mmgia-*.dump'
  log "upload ok"
else
  log "AVISO: RCLONE_REMOTE vazio — backup só local"
fi
