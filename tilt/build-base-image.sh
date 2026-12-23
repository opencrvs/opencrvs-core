#!/bin/bash

# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# OpenCRVS is also distributed under the terms of the Civil Registration
# & Healthcare Disclaimer located at http://opencrvs.org/license.
#
# Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.

# Builds the base image for the Tiltfile. Tilt runs this script from custom_build, and sets EXPECTED_REF.
#
# Tilt builds an image again when a file in its build context changes, and it tracks the same files
# that it sends to Docker. The base image needs packages/commons/src, and each service image starts from
# the base image. With docker_build, one edit in commons/src built every image.
# This script sends the same files to Docker as that docker_build did. The Tiltfile tells Tilt to watch
# only the dependency files of the base image. The `commons` resource builds commons on the host, and
# Tilt copies the output into the running containers.
set -euo pipefail

cd "$(dirname "$0")/.."

: "${EXPECTED_REF:?Tilt sets EXPECTED_REF}"

# Keep the excludes in line with COMMON_IGNORE in tilt/images.tilt.
# COPYFILE_DISABLE stops tar on macOS from adding ._ files.
# The ustar format has no extended headers. Docker does not detect an archive on stdin when the first
# entry is an extended header, and macOS writes one for a file that has extended attributes.
COPYFILE_DISABLE=1 tar --format=ustar -cf - \
  --exclude='node_modules' \
  --exclude='coverage' \
  --exclude='*.log' \
  --exclude='*.md' \
  --exclude='*.tsbuildinfo' \
  --exclude='.tsc-tests' \
  --exclude='.DS_Store' \
  --exclude='.env*' \
  --exclude='packages/commons/build' \
  ./*.json \
  .pnpmfile.cjs \
  pnpm-lock.yaml \
  pnpm-workspace.yaml \
  patches \
  development-environment/link-ts6-api.js \
  packages/Dockerfile.base \
  packages/commons |
  docker build --file packages/Dockerfile.base --tag "$EXPECTED_REF" -
