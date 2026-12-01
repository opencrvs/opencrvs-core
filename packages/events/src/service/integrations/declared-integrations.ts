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

import { randomUUID } from 'crypto'
import { readFile } from 'fs/promises'
import { isEqual } from 'lodash'
import * as z from 'zod/v4'
import { fromZodError } from 'zod-validation-error'
import { IntegrationConfig, logger, UUID } from '@opencrvs/commons'
import { env } from '@events/environment'
import { fetchConfig } from '@events/service/config/config'
import { getClient } from '@events/storage/postgres/events'
import {
  createSystemClient,
  disableSystemClients,
  listSystemClientsForSync,
  lockDeclaredSystemClientSync,
  SystemClientSource,
  updateDeclaredSystemClient
} from '@events/storage/postgres/events/system-clients'

const SecretHashFile = z.record(
  UUID,
  z.string().regex(/^[0-9a-f]{64}$/, 'Expected a SHA-256 hash in lowercase hex')
)

function isFileNotFound(error: unknown) {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

/**
 * Reads the file that maps the client id of each declared integration to the
 * SHA-256 hash of its secret.
 *
 * A deployment from 2.1 has no such file. Then this returns `null`, so events
 * still starts, and the sync makes no declared integration and disables none.
 * A file that exists but is not valid is a fault in the deployment, so this
 * throws.
 */
export async function readIntegrationSecretHashes(
  filePath: string | undefined
): Promise<Map<UUID, string> | null> {
  if (!filePath) {
    logger.warn(
      'INTEGRATION_SECRET_HASHES_PATH is not set. Events cannot make the integrations that the country configuration declares.'
    )
    return null
  }

  let content: string
  try {
    content = await readFile(filePath, 'utf8')
  } catch (error) {
    if (isFileNotFound(error)) {
      logger.warn(
        `The integration secret hash file ${filePath} does not exist. Events cannot make the integrations that the country configuration declares.`
      )
      return null
    }
    throw error
  }

  const hashes = SecretHashFile.parse(JSON.parse(content))
  return new Map(Object.entries(hashes) as [UUID, string][])
}

/**
 * Makes the rows in `system_clients` match the integrations that the country
 * configuration declares. It finds a row by its client id, not by its name:
 * - A declared integration with no row: make the row, with `source = 'config'`.
 * - A declared integration with a row: update the name, the scopes and the
 *   hash, and activate the row again if a previous sync disabled it.
 * - A row with `source = 'config'` that is not declared: disable it. Do not
 *   delete it, because the audit log refers to it.
 * - A declared integration with a row that `/trigger/system/ready` made
 *   (`source = 'api'` and no `created_by`): take over the row. Set
 *   `source = 'config'` and replace the bcrypt hash with the SHA-256 hash.
 * - A declared integration with a row with `source = 'config'`, but the hash
 *   file has no hash for it: disable the row, so that a revoked secret stops
 *   working. When the file has the hash again, activate the row again.
 *
 * `secretHashes` is `null` if events could not read the hash file. Then the
 * sync does not disable a row because it has no hash. A deployment that lost
 * the file must not disable every integration.
 *
 * It skips a declared integration and logs an error if the hash file has no
 * hash for it, or if a National System Admin made a row with the same client
 * id in the UI. It never changes a row that a user made.
 */
export async function syncDeclaredIntegrations(
  declared: IntegrationConfig[],
  secretHashes: Map<UUID, string> | null
) {
  const declaredIds = new Set(declared.map(({ clientId }) => clientId))

  for (const clientId of secretHashes?.keys() ?? []) {
    if (!declaredIds.has(clientId)) {
      logger.warn(
        `The integration secret hash file has a hash for client id ${clientId}, but the country configuration does not declare it. Events ignores the hash.`
      )
    }
  }

  return getClient()
    .transaction()
    .execute(async (trx) => {
      await lockDeclaredSystemClientSync(trx)

      const rows = await listSystemClientsForSync([...declaredIds], trx)
      const rowsById = new Map(rows.map((row) => [row.id, row]))
      const result = {
        created: [] as UUID[],
        updated: [] as UUID[],
        disabled: [] as UUID[],
        skipped: [] as UUID[]
      }
      const seen = new Set<UUID>()

      for (const { clientId, name, scopes } of declared) {
        if (seen.has(clientId)) {
          logger.error(
            `The country configuration declares client id ${clientId} more than one time. Events uses only the first one.`
          )
          continue
        }
        seen.add(clientId)

        const secretHash = secretHashes?.get(clientId)
        const row = rowsById.get(clientId)

        if (
          !secretHash &&
          secretHashes !== null &&
          row?.source === SystemClientSource.enum.config &&
          row.status === 'active'
        ) {
          logger.error(
            `The integration secret hash file has no hash for integration "${name}" (client id ${clientId}). Events disables it, so that its old secret does not work.`
          )
          result.disabled.push(clientId)
          continue
        }

        if (!secretHash) {
          logger.error(
            `The integration secret hash file has no hash for integration "${name}" (client id ${clientId}). Events does not make or update it.`
          )
          result.skipped.push(clientId)
          continue
        }

        if (
          row &&
          row.source !== SystemClientSource.enum.config &&
          row.createdBy !== null
        ) {
          logger.error(
            `Integration "${name}" has client id ${clientId}, but an integration that a user made already has this id. Events does not change it.`
          )
          result.skipped.push(clientId)
          continue
        }

        if (
          row &&
          row.source === SystemClientSource.enum.config &&
          row.name === name &&
          isEqual(row.scopes, scopes) &&
          row.secretHash === secretHash &&
          row.status === 'active'
        ) {
          // The sync runs again and again, so it writes only what changed
          continue
        }

        if (row) {
          await updateDeclaredSystemClient(
            clientId,
            { name, scopes, secretHash },
            trx
          )
          logger.info(
            row.source === SystemClientSource.enum.config
              ? `Updated declared integration "${name}" (${clientId})`
              : `Took over integration "${name}" (${clientId}) that /trigger/system/ready made. The country configuration now manages it.`
          )
          result.updated.push(clientId)
          continue
        }

        await createSystemClient(
          {
            id: clientId,
            name,
            scopes,
            createdBy: null,
            secretHash,
            salt: null,
            shaSecret: randomUUID(),
            status: 'active',
            source: SystemClientSource.enum.config
          },
          trx
        )
        logger.info(`Made declared integration "${name}" (${clientId})`)
        result.created.push(clientId)
      }

      const undeclared = rows
        .filter(
          (row) =>
            row.source === SystemClientSource.enum.config &&
            row.status === 'active' &&
            !declaredIds.has(row.id)
        )
        .map((row) => row.id)

      for (const id of undeclared) {
        logger.info(
          `Disabled integration ${id}, because the country configuration does not declare it any more`
        )
      }

      result.disabled.push(...undeclared)
      await disableSystemClients(result.disabled, trx)

      return result
    })
}

/** The next sync starts only after this one ends, so a fetch must not hang. */
const FETCH_TIMEOUT_MS = 5_000

/**
 * Reads the integrations that the country configuration declares. Returns
 * `null` if the country configuration does not have the route, for example a
 * country configuration from 2.1.
 *
 * If one item is not valid, this throws and the sync changes nothing. Skipping
 * only that item is not safe: the sync disables each integration that is not in
 * the list, so a typo would disable an integration that works now.
 */
async function fetchDeclaredIntegrations() {
  const res = await fetchConfig('/config/integrations', {
    timeout: FETCH_TIMEOUT_MS
  })

  if (res.status === 404) {
    return null
  }

  if (!res.ok) {
    throw new Error(
      `Failed to fetch integrations config: ${res.status} ${res.statusText}`
    )
  }

  const result = z.array(IntegrationConfig).safeParse(await res.json())
  if (!result.success) {
    throw new Error(
      `GET /config/integrations returned integrations that are not valid. Events does not change any integration. ${fromZodError(result.error, { prefix: null }).message}`
    )
  }

  return result.data
}

/**
 * Reads the declared integrations and the hash file, and syncs them. Returns
 * `null` if the country configuration does not have the route.
 */
export async function syncIntegrationsFromCountryConfig(
  secretHashesPath = env.INTEGRATION_SECRET_HASHES_PATH
) {
  const declared = await fetchDeclaredIntegrations()

  if (declared === null) {
    logger.debug(
      'The country configuration has no GET /config/integrations. Events does not sync integrations.'
    )
    return null
  }

  const secretHashes = await readIntegrationSecretHashes(secretHashesPath)

  return syncDeclaredIntegrations(declared, secretHashes)
}
