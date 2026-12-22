#!/usr/bin/env bash

# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# OpenCRVS is also distributed under the terms of the Civil Registration
# & Healthcare Disclaimer located at http://opencrvs.org/license.
#
# Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.

. /scripts/backup-functions.sh

set -euo pipefail

# Local directory inside the sidecar where the store data is mounted
DATA_DIR=/data
# Private key of the backup server user, copied here when the sidecar starts
SSH_KEY=/root/.ssh/id_rsa
# SSH host keys of the backup server, from the secret that the sidecar mounts
KNOWN_HOSTS=/ssh/known_hosts
MODE="${1:-}"

case "$MODE" in
  backup | restore) ;;
  *) fail "Usage: $0 backup|restore" ;;
esac

for variable in ENCRYPT_PASS BACKUP_USER BACKUP_HOST BACKUP_DIR RUN_AS_ID; do
  [ -n "${!variable:-}" ] || fail "Must provide $variable environment variable"
done

[ -s "$KNOWN_HOSTS" ] || fail "SSH host keys of the backup server not found: $KNOWN_HOSTS is missing or empty"

REMOTE_DIR="${BACKUP_REMOTE_DIR:-"/home/$BACKUP_USER"}/$BACKUP_DIR"

# The utilities image of this chart version has rclone. Older images do not.
ensure_rclone() {
  command -v rclone > /dev/null 2>&1 \
    || fail "rclone is not installed, make sure helm value for utilities.image.tag > v2.2.0+"
}


configure_rclone() {
  # rclone wants the passwords of a crypt remote in its "obscured" form.
  local password salt
  password=$(printf '%s' "$ENCRYPT_PASS" | rclone obscure -)
  salt=$(printf 'opencrvs-s3-differential:%s' "$ENCRYPT_PASS" | sha256sum | cut -d' ' -f1 | rclone obscure -)

  export RCLONE_CONFIG=/dev/null
  export RCLONE_CONFIG_BACKUP_TYPE=sftp
  export RCLONE_CONFIG_ENCRYPTED_FILENAME_ENCRYPTION=standard
  export RCLONE_CONFIG_ENCRYPTED_DIRECTORY_NAME_ENCRYPTION=true
  export RCLONE_CONFIG_BACKUP_SHELL_TYPE=none
  export RCLONE_CONFIG_BACKUP_DISABLE_HASHCHECK=true
  export RCLONE_CONFIG_ENCRYPTED_TYPE=crypt
  export RCLONE_CONFIG_BACKUP_HOST="$BACKUP_HOST"
  export RCLONE_CONFIG_BACKUP_USER="$BACKUP_USER"
  export RCLONE_CONFIG_BACKUP_KEY_FILE="$SSH_KEY"
  export RCLONE_CONFIG_BACKUP_KNOWN_HOSTS_FILE="$KNOWN_HOSTS"
  export RCLONE_CONFIG_ENCRYPTED_REMOTE="backup:$REMOTE_DIR"
  export RCLONE_CONFIG_ENCRYPTED_PASSWORD="$password"
  export RCLONE_CONFIG_ENCRYPTED_PASSWORD2="$salt"
}

# check_key reads every error of rclone as "no backup", so find out first that
# the connection works:
# - the host key is in known_hosts
# - the SSH key is accepted
# - the backup server is reachable.
check_connection() {
  local output

  output=$(rclone lsf backup: --max-depth 1 2>&1 > /dev/null) \
    || fail "Could not connect to $BACKUP_HOST as $BACKUP_USER: $output"
}

# rclone skips a file name that the key cannot decrypt without an error, so a
# restore with a wrong key would copy nothing and still succeed, and a backup
# with a changed key would write a second set of files next to the first.
# Stop in both cases.
check_key() {
  local files readable

  files=$(rclone lsf "backup:$REMOTE_DIR" --max-depth 1 2> /dev/null | head -n 1 || true)
  if [ -z "$files" ]; then
    [ "$MODE" = backup ] && return 0
    fail "There is no backup in $BACKUP_HOST:$REMOTE_DIR"
  fi

  readable=$(rclone lsf encrypted: --max-depth 1 2> /dev/null | head -n 1 || true)
  [ -n "$readable" ] \
    || fail "$BACKUP_HOST:$REMOTE_DIR has files that the encryption key cannot decrypt. Check that the key is the one of the backup."
}

backup() {
  check_connection
  check_key
  # sync deletes the files of the backup that are not in the source.
  # Do not sync an empty directory, for example a volume that is not mounted, as it would delete the backup.
  [ -n "$(ls -A "$DATA_DIR")" ] || fail "$DATA_DIR is empty, it is not synced to the backup"
  backup_log "Syncing $DATA_DIR to $BACKUP_HOST:$REMOTE_DIR, encrypted"
  # The IAM configuration of the store is not part of the backup
  rclone sync "$DATA_DIR" encrypted: \
    --exclude '/.minio.sys/config/iam/**' \
    --exclude '/.rustfs.sys/config/iam/**' \
    --create-empty-src-dirs \
    --stats 60s --stats-one-line -v \
    || fail "Failed to sync $DATA_DIR to $BACKUP_HOST:$REMOTE_DIR"
  backup_log "Backup synced to $BACKUP_HOST:$REMOTE_DIR"
}

restore() {
  check_connection
  check_key
  backup_log "Copying $BACKUP_HOST:$REMOTE_DIR to $DATA_DIR, decrypted"
  rclone copy encrypted: "$DATA_DIR" \
    --create-empty-src-dirs \
    --stats 60s --stats-one-line -v \
    || fail "Failed to copy $BACKUP_HOST:$REMOTE_DIR to $DATA_DIR"

  # The backup server does not keep the owner of a file, and RustFS does not
  # start on files that it does not own.
  backup_log "Handing the restored files to $RUN_AS_ID:$RUN_AS_ID"
  find "$DATA_DIR" \( ! -user "$RUN_AS_ID" -o ! -group "$RUN_AS_ID" \) \
    -exec chown "$RUN_AS_ID:$RUN_AS_ID" {} +
  backup_log "Restore completed"
}

ensure_rclone
configure_rclone
"$MODE"
