/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * OpenCRVS is also distributed under the terms of the Civil Registration
 * & Healthcare Disclaimer located at http://opencrvs.org/license.
 *
 * Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.
 */

// Must stay first: the pino instrumentation only patches loggers created after the SDK starts.
import '@opencrvs/commons/monitoring'
import { logger } from '@opencrvs/commons'
import { env } from './environment'
import { server } from './server'
import {
  getInMemoryRoles,
  getInMemoryVersionedEventConfigurations
} from './service/config/config'
import { triggerSystemReady } from './service/config/systemReady'
import { ensureIndexExists } from './service/indexing/indexing'
import { ensureConnection } from './storage/postgres/events'
import { startAnnouncementWorker } from './workers/announcementWorker'
import { startIntegrationSyncWorker } from './workers/integrationSyncWorker'
import { startTelemetryWorker } from './workers/telemetryWorker'
import { getCoreSigningKey } from './request-signing'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('path')
// eslint-disable-next-line @typescript-eslint/no-require-imports
const appModulePath = require('app-module-path')

appModulePath.addPath(path.join(__dirname, '../'))

export async function main() {
  // Fail at startup rather than on the first request to country config.
  getCoreSigningKey()
  try {
    await ensureConnection()
    const configurations = await getInMemoryVersionedEventConfigurations()

    // Fetch roles here to validate them early on
    await getInMemoryRoles()

    for (const configuration of configurations) {
      logger.info(`Loaded event configuration: ${configuration.id}`)
      await ensureIndexExists(configuration)
    }
  } catch (error) {
    if (error instanceof Error) {
      logger.error(error.message)
    }
    if (env.isProd) {
      process.exit(1)
    }
    setTimeout(() => void main(), 5000)

    return
  }
  startAnnouncementWorker()
  startTelemetryWorker()
  startIntegrationSyncWorker()
  server().listen(env.EVENTS_PORT)
  void triggerSystemReady()
}

// Execute when the file is run directly e.g. (ts-node -r tsconfig-paths/register src/index.ts)
if (require.main === module) {
  void main()
}
