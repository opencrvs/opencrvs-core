#!/usr/bin/env bash

# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# OpenCRVS is also distributed under the terms of the Civil Registration
# & Healthcare Disclaimer located at http://opencrvs.org/license.
#
# Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.

set -eu
set -o pipefail

source "$(dirname "${BASH_SOURCE[0]}")/setup-helpers.sh"


# --------------------------------------------------------
# Users declarations
# All new users should be added to this list

declare -A users_passwords
users_passwords=(
  [$METRICBEAT_ELASTIC_USERNAME]="${METRICBEAT_ELASTIC_PASSWORD:-}"
  [$APM_ELASTIC_USERNAME]="${APM_ELASTIC_PASSWORD:-}"
  [$KIBANA_SYSTEM_ELASTIC_USERNAME]="${KIBANA_SYSTEM_PASSWORD:-}"
  [$KIBANA_USERNAME]="${KIBANA_PASSWORD:-}"
)

# -------------------------------------
# Role assignations for users
# ECK turns off the reserved realm, so a cluster that it manages has no built-in users.
# Then the script creates the monitoring users as native users, with the built-in role of the same kind.
# When the reserved realm is on, these users exist already, and the script changes only their password.
declare -A users_roles
users_roles=(
  [$KIBANA_USERNAME]='kibana_admin_user'
  [$KIBANA_SYSTEM_ELASTIC_USERNAME]='kibana_system'
  [$METRICBEAT_ELASTIC_USERNAME]='beats_system'
  [$APM_ELASTIC_USERNAME]='apm_system'
)

# --------------------------------------------------------
# Roles declarations

declare -A roles_files
roles_files=(
  [kibana_admin_user]='kibana_user.json'
)

# --------------------------------------------------------


echo "-------- $(date) --------"

log 'Waiting for availability of Elasticsearch'
wait_for_elasticsearch
sublog 'Elasticsearch is running'

for role in "${!roles_files[@]}"; do
  log "Role '$role'"

  declare body_file
  body_file="$(dirname "${BASH_SOURCE[0]}")/${roles_files[$role]:-}"
  if [[ ! -f "${body_file:-}" ]]; then
    sublog "No role body found at '${body_file}', skipping"
    continue
  fi

  sublog 'Creating/updating'
  ensure_role "$role" "$(<"${body_file}")"
done

for user in "${!users_passwords[@]}"; do
  log "User '$user'"
  if [[ -z "${users_passwords[$user]:-}" ]]; then
    sublog 'No password defined, skipping'
    continue
  fi

  declare user_kind
  user_kind="$(get_user_kind "$user")"

  case "$user_kind" in
    reserved)
      # Elasticsearch rejects a role change for a reserved user
      sublog 'Built-in user, updating password'
      update_user "$user" "${users_passwords[$user]}"
      ;;
    native)
      if [[ -z "${users_roles[$user]:-}" ]]; then
        err '  No role defined, skipping update'
        continue
      fi

      sublog 'User exists, updating user'
      # The password API rejects a native user that has a reserved name, so send the role with the password
      update_user "$user" "${users_passwords[$user]}" "${users_roles[$user]}"
      ;;
    missing)
      if [[ -z "${users_roles[$user]:-}" ]]; then
        err '  No role defined, skipping creation'
        continue
      fi

      sublog 'User does not exist, creating'
      create_user "$user" "${users_passwords[$user]}" "${users_roles[$user]}"
      ;;
    *)
      err "Unknown kind '${user_kind}' of user '${user}'"
      exit 1
      ;;
  esac
done
