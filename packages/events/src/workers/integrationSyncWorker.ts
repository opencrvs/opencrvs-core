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

import { logger } from '@opencrvs/commons'
import { env } from '@events/environment'
import { syncIntegrationsFromCountryConfig } from '@events/service/integrations/declared-integrations'

/**
 * Makes the integrations in the database match the country configuration.
 *
 * A country configuration deploy does not restart events, and a change to the
 * hash file does not restart it either. So the worker runs the sync again after
 * `EVENT_CONFIG_CACHE_TTL_MS`, the same time that events keeps other
 * configuration. It does not use the configuration cache, because the cache
 * fetches again only when a request reads it, and no request reads the list of
 * integrations.
 *
 * A failed sync changes nothing and does not stop events. The next run tries
 * again.
 */
export function startIntegrationSyncWorker(): void {
  const tick = async () =>
    syncIntegrationsFromCountryConfig().catch((err) => {
      logger.error(
        `Integration sync worker: the sync failed: ${
          err instanceof Error ? err.message : String(err)
        }`
      )
    })

  logger.info('Integration sync worker: started')
  void tick()
  setInterval(tick, env.EVENT_CONFIG_CACHE_TTL_MS)
}
