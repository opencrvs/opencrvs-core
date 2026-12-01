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
import { Kysely } from 'kysely'
import { isEqual } from 'lodash'
import * as z from 'zod/v4'
import { fromZodError } from 'zod-validation-error'
import { IntegrationConfig, logger, UUID } from '@opencrvs/commons'
import { env } from '@events/environment'
import { fetchConfig } from '@events/service/config/config'
import { getClient } from '@events/storage/postgres/events'
import Schema from '@events/storage/postgres/events/schema/Database'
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

type SystemClientRow = Awaited<
  ReturnType<typeof listSystemClientsForSync>
>[number]

type DesiredIntegration = Pick<IntegrationConfig, 'name' | 'scopes'> & {
  secretHash: string
}

/**
 * The sync may write a row with `source = 'config'`, or a row that
 * `/trigger/system/ready` made (`source = 'api'` and no `created_by`). It never
 * writes a row that a National System Admin made.
 */
function isManagedBySync(row: SystemClientRow) {
  return row.source === SystemClientSource.enum.config || row.createdBy === null
}

/**
 * Prepares the declared integrations for the sync. It compares them with the
 * hash file and the rows. It returns the integrations that the sync writes, the
 * rows that stay active, and the integrations that the sync skips. It writes
 * nothing.
 */
function prepareDeclaredIntegrations(
  declared: IntegrationConfig[],
  secretHashes: Map<UUID, string> | null,
  rowsById: Map<UUID, SystemClientRow>
) {
  const declaredIds = new Set(declared.map(({ clientId }) => clientId))
  for (const clientId of secretHashes?.keys() ?? []) {
    if (!declaredIds.has(clientId)) {
      logger.warn(
        `The integration secret hash file has a hash for client id ${clientId}, but the country configuration does not declare it. Events ignores the hash.`
      )
    }
  }

  const upserts = new Map<UUID, DesiredIntegration>()
  const keepActive = new Set<UUID>()
  const skipped: UUID[] = []
  const seen = new Set<UUID>()

  for (const { clientId, name, scopes } of declared) {
    if (seen.has(clientId)) {
      logger.error(
        `The country configuration declares client id ${clientId} more than one time. Events uses only the first one.`
      )
      continue
    }
    seen.add(clientId)

    // When events could not read the hash file, a missing hash does not mean
    // that the secret was revoked. Then every declared row stays active, so
    // that a lost file does not disable every integration.
    if (secretHashes === null) {
      keepActive.add(clientId)
    }

    const row = rowsById.get(clientId)
    if (row && !isManagedBySync(row)) {
      logger.error(
        `Integration "${name}" has client id ${clientId}, but an integration that a user made already has this id. Events does not change it.`
      )
      skipped.push(clientId)
      continue
    }

    const secretHash = secretHashes?.get(clientId)
    if (!secretHash) {
      logger.error(
        `The integration secret hash file has no hash for integration "${name}" (client id ${clientId}). Events does not make or update it.`
      )
      skipped.push(clientId)
      continue
    }

    upserts.set(clientId, { name, scopes, secretHash })
    keepActive.add(clientId)
  }

  return { upserts, keepActive, skipped }
}

function isUnchanged(row: SystemClientRow, desired: DesiredIntegration) {
  return (
    row.source === SystemClientSource.enum.config &&
    row.status === 'active' &&
    row.name === desired.name &&
    isEqual(row.scopes, desired.scopes) &&
    row.secretHash === desired.secretHash
  )
}

/** Makes or updates a row for each integration in `upserts`. */
async function upsertDeclared(
  upserts: Map<UUID, DesiredIntegration>,
  rowsById: Map<UUID, SystemClientRow>,
  trx: Kysely<Schema>
) {
  const created: UUID[] = []
  const updated: UUID[] = []

  for (const [clientId, desired] of upserts) {
    const row = rowsById.get(clientId)

    if (!row) {
      await createSystemClient(
        {
          id: clientId,
          ...desired,
          createdBy: null,
          salt: null,
          shaSecret: randomUUID(),
          status: 'active',
          source: SystemClientSource.enum.config
        },
        trx
      )
      logger.info(`Made declared integration "${desired.name}" (${clientId})`)
      created.push(clientId)
      continue
    }

    // The sync runs again and again, so it writes only what changed
    if (isUnchanged(row, desired)) {
      continue
    }

    // The update sets `source = 'config'` and `status = 'active'`. So it also
    // takes over a row that `/trigger/system/ready` made, and replaces its
    // bcrypt hash with the SHA-256 hash. It also activates a row that a
    // previous sync disabled.
    await updateDeclaredSystemClient(clientId, desired, trx)
    logger.info(
      row.source === SystemClientSource.enum.config
        ? `Updated declared integration "${desired.name}" (${clientId})`
        : `Took over integration "${desired.name}" (${clientId}) that /trigger/system/ready made. The country configuration now manages it.`
    )
    updated.push(clientId)
  }

  return { created, updated }
}

/**
 * Disables each active row with `source = 'config'` that is not in
 * `keepActive`. That is a row that the country configuration does not declare
 * any more, or a row whose hash is not in the hash file because its secret was
 * revoked. The sync does not delete the row, because the audit log refers to it.
 */
async function disableRevokedIntegrations(
  rows: SystemClientRow[],
  keepActive: Set<UUID>,
  trx: Kysely<Schema>
) {
  const ids = rows
    .filter(
      (row) =>
        row.source === SystemClientSource.enum.config &&
        row.status === 'active' &&
        !keepActive.has(row.id)
    )
    .map((row) => row.id)

  for (const id of ids) {
    logger.info(
      `Disabled integration ${id}, because the country configuration does not declare it or the hash file has no hash for it`
    )
  }

  await disableSystemClients(ids, trx)
  return ids
}

/**
 * Makes the rows in `system_clients` match the integrations that the country
 * configuration declares. It finds a row by its client id, not by its name.
 */
export async function syncDeclaredIntegrations(
  declared: IntegrationConfig[],
  secretHashes: Map<UUID, string> | null
) {
  return getClient()
    .transaction()
    .execute(async (trx) => {
      await lockDeclaredSystemClientSync(trx)

      const rows = await listSystemClientsForSync(
        declared.map(({ clientId }) => clientId),
        trx
      )
      const rowsById = new Map(rows.map((row) => [row.id, row]))

      const { upserts, keepActive, skipped } = prepareDeclaredIntegrations(
        declared,
        secretHashes,
        rowsById
      )
      const { created, updated } = await upsertDeclared(upserts, rowsById, trx)
      const disabled = await disableRevokedIntegrations(rows, keepActive, trx)

      return { created, updated, disabled, skipped }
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
