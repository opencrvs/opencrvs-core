#!/usr/bin/env bash

# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# OpenCRVS is also distributed under the terms of the Civil Registration
# & Healthcare Disclaimer located at http://opencrvs.org/license.
#
# Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.

# Differential backup and restore of the data directory of the S3 store.
#
# rclone copies the data directory to the backup server over SFTP and encrypts
# the content and the names of the files on the way (rclone crypt, with the
# backup encryption key). The backup server stores encrypted files only.
# Only new and changed files are copied, and files that are deleted from the
# store stay in the backup, like they did with rsync.
#
# Usage: differential.sh backup|restore
#
# Runs in the rclone sidecar of the RustFS pod, which sets:
#   BACKUP_USER, BACKUP_HOST  user and host of the backup server
#   BACKUP_REMOTE_DIR         directory on the backup server
#   BACKUP_DIR                name of the directory below BACKUP_REMOTE_DIR
#   ENCRYPT_PASS              the backup (or restore) encryption key
#   RUN_AS_ID                 the user that RustFS runs as, owner of restored files

. /scripts/backup-functions.sh

set -euo pipefail

# Local directory inside the sidecar where the store data is mounted
DATA_DIR=/data
# Private key of the backup server user, copied here when the sidecar starts
SSH_KEY=/root/.ssh/id_rsa
MODE="${1:-}"

fail() {
  backup_log "[ERROR] $*" >&2
  exit 1
}

case "$MODE" in
  backup | restore) ;;
  *) fail "Usage: $0 backup|restore" ;;
esac

for variable in ENCRYPT_PASS BACKUP_USER BACKUP_HOST BACKUP_DIR RUN_AS_ID; do
  [ -n "${!variable:-}" ] || fail "Must provide $variable environment variable"
done

# The encrypted files go to a directory of their own, so they are never mixed
# with the unencrypted rsync backups that earlier versions of the chart made in
# $BACKUP_REMOTE_DIR/$BACKUP_DIR.
UNENCRYPTED_DIR="${BACKUP_REMOTE_DIR:-"/home/$BACKUP_USER"}/$BACKUP_DIR"
REMOTE_DIR="$UNENCRYPTED_DIR-encrypted"

# The utilities image of this chart version has rclone. Older images do not.
ensure_rclone() {
  command -v rclone > /dev/null 2>&1 && return 0

  backup_log "rclone is not in the image, installing it"
  if ! apk add --no-cache rclone; then
    fail "Could not install rclone. Ensure the container can access its package repositories, or include rclone in the utilities image for air-gapped deployments."
  fi
}

# rclone gets its remotes from the environment, so that neither the key nor
# its obscured form is written to a configuration file.
#   backup:    the backup server, over SFTP
#   encrypted: the directory for the encrypted files on the backup server
configure_rclone() {
  local password salt

  # rclone wants the passwords of a crypt remote in its "obscured" form.
  # The salt is derived from the key, so that a restore on another environment
  # with the same key reads the files of the backup.
  password=$(printf '%s' "$ENCRYPT_PASS" | rclone obscure -)
  salt=$(printf 'opencrvs-s3-differential:%s' "$ENCRYPT_PASS" | sha256sum | cut -d' ' -f1 | rclone obscure -)

  export RCLONE_CONFIG=/dev/null

  export RCLONE_CONFIG_BACKUP_TYPE=sftp
  export RCLONE_CONFIG_BACKUP_HOST="$BACKUP_HOST"
  export RCLONE_CONFIG_BACKUP_USER="$BACKUP_USER"
  export RCLONE_CONFIG_BACKUP_KEY_FILE="$SSH_KEY"
  # Do not run commands on the backup server to detect its shell or to compare checksums
  export RCLONE_CONFIG_BACKUP_SHELL_TYPE=none
  export RCLONE_CONFIG_BACKUP_DISABLE_HASHCHECK=true
  # The host key of the backup server is not verified, like in the other backup
  # and restore jobs. Setting RCLONE_CONFIG_BACKUP_KNOWN_HOSTS_FILE turns it on.

  export RCLONE_CONFIG_ENCRYPTED_TYPE=crypt
  export RCLONE_CONFIG_ENCRYPTED_REMOTE="backup:$REMOTE_DIR"
  export RCLONE_CONFIG_ENCRYPTED_FILENAME_ENCRYPTION=standard
  export RCLONE_CONFIG_ENCRYPTED_DIRECTORY_NAME_ENCRYPTION=true
  export RCLONE_CONFIG_ENCRYPTED_PASSWORD="$password"
  export RCLONE_CONFIG_ENCRYPTED_PASSWORD2="$salt"
}

# An earlier version of the chart left the files of the store on the backup
# server as plain files. Say so, because they stay there until somebody deletes them.
warn_about_unencrypted_backup() {
  if [ -n "$(rclone lsf "backup:$UNENCRYPTED_DIR" --max-depth 1 2> /dev/null | head -n 1)" ]; then
    backup_log "[WARNING] $UNENCRYPTED_DIR on the backup server has an unencrypted backup that an earlier version of the chart made with rsync. It is not used any more. Delete it after you have checked the encrypted backup in $REMOTE_DIR."
  fi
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
    if [ -n "$(rclone lsf "backup:$UNENCRYPTED_DIR" --max-depth 1 2> /dev/null | head -n 1 || true)" ]; then
      fail "There is no encrypted backup in $BACKUP_HOST:$REMOTE_DIR. $UNENCRYPTED_DIR has an unencrypted backup of an earlier version of the chart, which this restore does not read."
    fi
    fail "There is no backup in $BACKUP_HOST:$REMOTE_DIR"
  fi

  readable=$(rclone lsf encrypted: --max-depth 1 2> /dev/null | head -n 1 || true)
  [ -n "$readable" ] \
    || fail "$BACKUP_HOST:$REMOTE_DIR has files that the encryption key cannot decrypt. Check that the key is the one of the backup."
}

backup() {
  check_key
  backup_log "Copying $DATA_DIR to $BACKUP_HOST:$REMOTE_DIR, encrypted"
  # The IAM configuration of the store is not part of the backup
  rclone copy "$DATA_DIR" encrypted: \
    --exclude '/.minio.sys/config/iam/**' \
    --exclude '/.rustfs.sys/config/iam/**' \
    --create-empty-src-dirs \
    --stats 60s --stats-one-line -v \
    || fail "Failed to copy $DATA_DIR to $BACKUP_HOST:$REMOTE_DIR"
  backup_log "Backup copied to $BACKUP_HOST:$REMOTE_DIR"
  warn_about_unencrypted_backup
}

restore() {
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
