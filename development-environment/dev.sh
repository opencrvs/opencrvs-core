# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# OpenCRVS is also distributed under the terms of the Civil Registration
# & Healthcare Disclaimer located at http://opencrvs.org/license.
#
# Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.
set -e
DIR=$(cd "$(dirname "$0")"; pwd)

export LANGUAGES="en,fr"

if [  -n "$(uname -a | grep Ubuntu)" ]; then
  OS="UBUNTU"
  else
  OS="MAC"
fi

if [ ! $OS == "UBUNTU" ]; then
  export LOCAL_IP=host-gateway
fi

####
#
# SUPER USER MODE
# --only-dependencies / --only-services start only the dependencies or services,
# so more experienced users can run the stack across different terminal windows.
# --no-testland excludes the bundled testland countryconfig from the dev sweep,
# for devs running against an external countryconfig checkout (two-terminal, unchanged).
#
###
dependencies=false
services=false

for arg in "$@"
do
  case $arg in
    --only-dependencies)
      dependencies=true
      ;;
    --only-services)
      services=true
      ;;
    --no-testland)
      export OTHER_LERNA_FLAGS="--ignore @opencrvs/testland"
      ;;
    *)
      # Handle unknown option
      echo "Unknown option: $arg"
      exit 1
      ;;
  esac
done

# List of directories
dirs=(
  "data/elasticsearch"
  "data/rustfs"
  "data/backups"
  "data/postgres"
  # mosip-api keeps its record-only tokens in SQLite. Its dev default path
  # points here and better-sqlite3 will not create the directory itself.
  "data/sqlite"
)

for dir in "${dirs[@]}"; do
  if [ ! -d "$dir" ]; then
    echo "Creating $dir"
    mkdir -p "$dir"
    chmod 775 "$dir"
  else
    echo "$dir already exists"
  fi
done

PROJECT_ROOT=$(cd "$DIR/.."; pwd)
if [ ! -d "$PROJECT_ROOT/.secrets" ]; then
  echo "Creating $PROJECT_ROOT/.secrets"
  mkdir -p "$PROJECT_ROOT/.secrets"
  pnpm dev:secrets:gen
fi

# Added after the JWT keys, so existing checkouts get it without new JWT keys.
if [ ! -f "$PROJECT_ROOT/.secrets/core-request-signing-key.pem" ]; then
  pnpm dev:secrets:gen:request-signing
fi

# These are the credentials of the integrations for `pnpm dev`. Testland and
# mosip-api read them from the environment, and events gets the hashes of the
# secrets.
#
# A country config outside of core does not run this script. It uses the same
# values as dev defaults: see packages/countryconfig-template/src/environment.ts
# and packages/toolkit/src/migrations/add-country-config-client.ts.
export COUNTRY_CONFIG_CLIENT_ID="${COUNTRY_CONFIG_CLIENT_ID:-3c726498-2b2f-47ae-8e53-f6e406a0de13}"
export COUNTRY_CONFIG_CLIENT_SECRET="${COUNTRY_CONFIG_CLIENT_SECRET:-0fe62f63-657a-40fb-a406-cec6657dc0cc}"
export MOSIP_INTEGRATION_CLIENT_ID="${MOSIP_INTEGRATION_CLIENT_ID:-23953953-51aa-42ca-b443-2426a7d21c61}"
MOSIP_INTEGRATION_CLIENT_SECRET="${MOSIP_INTEGRATION_CLIENT_SECRET:-7ce63d9f-5014-4f68-a0e3-8f681d23d508}"
# mosip-api logs in to core as the MOSIP integration
export OPENCRVS_CLIENT_ID="$MOSIP_INTEGRATION_CLIENT_ID"
export OPENCRVS_CLIENT_SECRET="$MOSIP_INTEGRATION_CLIENT_SECRET"

if [ -z "${INTEGRATION_SECRET_HASHES_PATH:-}" ]; then
  sha256() { printf '%s' "$1" | openssl dgst -sha256 -r | cut -d' ' -f1; }
  export INTEGRATION_SECRET_HASHES_PATH="$PROJECT_ROOT/.secrets/integration-secret-hashes.json"
  printf '{"%s":"%s","%s":"%s"}\n' \
    "$MOSIP_INTEGRATION_CLIENT_ID" "$(sha256 "$MOSIP_INTEGRATION_CLIENT_SECRET")" \
    "$COUNTRY_CONFIG_CLIENT_ID" "$(sha256 "$COUNTRY_CONFIG_CLIENT_SECRET")" \
    > "$INTEGRATION_SECRET_HASHES_PATH"
fi

if $dependencies; then
  concurrently "pnpm run compose:deps"
  exit 0
elif $services; then
  pnpm run start
  exit 0
fi

echo
echo -e "This command starts the OpenCRVS Core development environment, which consists of multiple NodeJS microservices running in parallel on many ports.  OpenCRVS requires a companion country configuration server to also be running. \n\nCore, by default, starts the testland countryconfig bundled with the core monorepo.\n\nIf you want to run your own countryconfig instead, run this command with --no-testland flag and do the following:\n\n1. Copy this command: \033[32mpnpm dev \033[0m\n\n2. Create another terminal window.\n\n3. cd into your country config directory and prepare to run the command in that terminal window \033[32mWHEN OPENCRVS CORE HAS FULLY STARTED UP\033[0m\n\nin order to start the country config server and be able to use OpenCRVS.\n\nOpenCRVS has started up fully when the terminal logs slow and stop. \n\nBrowse to this URL in Chrome to check the status:\033[32m\n\nhttps://is-my-opencrvs-up.netlify.app\033[0m \n\nIf your OpenCRVS database is not seeded, open another terminal window and cd into opencrvs-core.  Run this command in the opencrvs-core directory \033[32mWHEN OPENCRVS CORE HAS FULLY STARTED UP\033[0m in order to seed the database with data: \033[32m\n\npnpm seed:dev\033[0m\n\n"
echo

sleep 3

# Retrieve 2-step verification to continue
#-----------------------------------------
function ask_yes_or_no() {
    read -p "$1 ([y]es or [N]o): "
    case $(echo $REPLY | tr '[A-Z]' '[a-z]') in
        y|yes) echo "yes" ;;
        *)     echo "no" ;;
    esac
}

if [[ "no" == $(ask_yes_or_no "If you are ready to continue, type: yes.  If you dont know, type: no to exit.") ]]
then
    echo -e "\n\nExiting OpenCRVS."
    exit 0
fi

echo
echo -e "\033[32m:::::::::: Stopping any currently running Docker containers ::::::::::\033[0m"
echo
if [[ $(docker ps -aq) ]] ; then
  docker stop $(docker ps -aq)
  sleep 5
fi


echo
source "$(dirname "${BASH_SOURCE[0]}")/ports.sh"
for x in "${openCRVSPorts[@]}"
do
   :
    if lsof -nP -iTCP:$x -sTCP:LISTEN -iUDP:$x >/dev/null; then
      echo -e "OpenCRVS thinks that port: $x is in use by another application.\r"
      echo "You need to find out which application is using this port and quit the application."
      echo "You can find out the application by running:"
      echo "lsof -nP -iTCP:$x -sTCP:LISTEN -iUDP:$x"
      exit 1
    else
        echo -e "$x \033[32m port is available!\033[0m :)"
    fi
done



echo
echo -e "\033[32m:::::::::: STARTING OPENCRVS ::::::::::\033[0m"
echo
echo "If you did not previously run our setup command, Docker is downloading ElasticSearch docker images.  These are large files.  Then docker will build them.  If you did run our setup command, OpenCRVS will start much faster. Wait for the OpenCRVS stack to start up completely (output will slow and gradually stop ...), then OpenCRVS Core will be available."
echo
echo -e "\033[32m:::::::::: PLEASE WAIT for @opencrvs/client ::::::::::\033[0m"
echo
sleep 10

pnpm dev:secrets:gen

concurrently "pnpm run start" "pnpm run compose:deps"
