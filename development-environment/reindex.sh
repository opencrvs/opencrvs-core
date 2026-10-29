#!/usr/bin/env bash
# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# OpenCRVS is also distributed under the terms of the Civil Registration
# & Healthcare Disclaimer located at http://opencrvs.org/license.
#
# Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.

set -euo pipefail

print_usage_and_exit () {
  echo 'Usage: pnpm reindex [--env <name>]'
  echo
  echo "Rebuilds ONE environment's Elasticsearch indices from its database."
  echo "With no --env, that is the environment this git worktree owns."
  echo "Run 'pnpm env:list' to see which environments exist."
  exit 1
}

DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.."; pwd)
cd "$DIR"

# The environment contract gives the events reindex job the database, the
# Elasticsearch index names and the country config URL of one environment.
# See development-environment/environment.sh.
source "$DIR/development-environment/environment.sh"
opencrvs_env_load "$@" || print_usage_and_exit

echo "Reindexing environment ${OPENCRVS_ENV_NAME} (slot ${OPENCRVS_ENV_SLOT})"
echo "  database       ${TARGET_DB}"
echo "  index prefix   ${ES_INDEX_PREFIX}"
echo "  country config ${COUNTRY_CONFIG_URL}"

exec pnpm --filter @opencrvs/events reindex
