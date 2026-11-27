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
import * as z from 'zod/v4'
import { logger, UUID } from '@opencrvs/commons'
import { getClient } from '@events/storage/postgres/events'
import {
  createSystemClient,
  disableSystemClients,
  listSystemClientsForSync,
  lockDeclaredSystemClientSync,
  SystemClientSource,
  updateDeclaredSystemClient
} from '@events/storage/postgres/events/system-clients'

/** An integration that the country configuration declares. */
export interface DeclaredIntegration {
  name: string
  clientId: UUID
  scopes: string[]
}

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
 * A deployment from 2.1 has no such file. Then this returns an empty map, so
 * events still starts and the sync makes no declared integration. A file that
 * exists but is not valid is a fault in the deployment, so this throws.
 */
export async function readIntegrationSecretHashes(
  filePath: string | undefined
): Promise<Map<UUID, string>> {
  if (!filePath) {
    logger.warn(
      'INTEGRATION_SECRET_HASHES_PATH is not set. Events cannot make the integrations that the country configuration declares.'
    )
    return new Map()
  }

  let content: string
  try {
    content = await readFile(filePath, 'utf8')
  } catch (error) {
    if (isFileNotFound(error)) {
      logger.warn(
        `The integration secret hash file ${filePath} does not exist. Events cannot make the integrations that the country configuration declares.`
      )
      return new Map()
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
 *
 * It skips a declared integration and logs an error if the hash file has no
 * hash for it, or if a National System Admin made a row with the same client
 * id in the UI. It never changes a row with `source = 'ui'`.
 */
export async function syncDeclaredIntegrations(
  declared: DeclaredIntegration[],
  secretHashes: Map<UUID, string>
) {
  const declaredIds = new Set(declared.map(({ clientId }) => clientId))

  for (const clientId of secretHashes.keys()) {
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

        const secretHash = secretHashes.get(clientId)
        const row = rowsById.get(clientId)

        if (!secretHash) {
          logger.error(
            `The integration secret hash file has no hash for integration "${name}" (client id ${clientId}). Events does not make or update it.`
          )
          result.skipped.push(clientId)
          continue
        }

        if (row && row.source !== SystemClientSource.enum.config) {
          logger.error(
            `Integration "${name}" has client id ${clientId}, but an integration that a user made already has this id. Events does not change it.`
          )
          result.skipped.push(clientId)
          continue
        }

        if (row) {
          await updateDeclaredSystemClient(
            clientId,
            { name, scopes, secretHash },
            trx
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

      result.disabled = rows
        .filter(
          (row) =>
            row.source === SystemClientSource.enum.config &&
            row.status === 'active' &&
            !declaredIds.has(row.id)
        )
        .map((row) => row.id)
      await disableSystemClients(result.disabled, trx)

      for (const id of result.disabled) {
        logger.info(
          `Disabled integration ${id}, because the country configuration does not declare it any more`
        )
      }

      return result
    })
}
