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

import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import path from 'path'
import { http, HttpResponse } from 'msw'
import {
  IntegrationConfig,
  UUID,
  encodeScope,
  getUUID
} from '@opencrvs/commons'
import { env } from '@events/environment'
import { getClient } from '@events/storage/postgres/events'
import {
  createSystemClient,
  SystemClientSource
} from '@events/storage/postgres/events/system-clients'
import { mswServer } from '@events/tests/msw'
import { createTestClient, setupTestCase } from '@events/tests/utils'
import {
  readIntegrationSecretHashes,
  syncDeclaredIntegrations,
  syncIntegrationsFromCountryConfig
} from './declared-integrations'

const SECRET = 'BD41kcXXb1qqzp8ghr8fBp2rW1IHKQfPckRA2XZFjjw'
const SECRET_HASH = // printf '%s' "$SECRET" | sha256sum
  'a2c6c2fec8c9d6b585dd6182776a309a615a35c86e1cd1c91dd359b19d1d008f'
const OTHER_SECRET_HASH = // printf '%s' 'other-secret' | sha256sum
  '9c0ee26e4a1fbb028187486a7ea91f81f8ab81fcf467cba75107dbd3a64244d7'

const importScope = encodeScope({ type: 'record.import' })

function declare(
  overrides: Partial<IntegrationConfig> = {}
): IntegrationConfig {
  return {
    name: 'MOSIP',
    clientId: getUUID(),
    scopes: [importScope],
    ...overrides
  }
}

async function getRow(id: UUID) {
  return getClient()
    .selectFrom('systemClients')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirst()
}

function writeHashFile(content: string) {
  const filePath = path.join(
    mkdtempSync(path.join(tmpdir(), 'integration-hashes-')),
    'hashes.json'
  )
  writeFileSync(filePath, content)
  return filePath
}

describe('readIntegrationSecretHashes', () => {
  test('returns null when no path is set', async () => {
    expect(await readIntegrationSecretHashes(undefined)).toBeNull()
  })

  test('returns null when the file does not exist', async () => {
    const filePath = path.join(tmpdir(), `missing-${getUUID()}.json`)

    expect(await readIntegrationSecretHashes(filePath)).toBeNull()
  })

  test('returns the hash of each client id in the file', async () => {
    const clientId = getUUID()
    const filePath = writeHashFile(JSON.stringify({ [clientId]: SECRET_HASH }))

    expect(await readIntegrationSecretHashes(filePath)).toEqual(
      new Map([[clientId, SECRET_HASH]])
    )
  })

  test('throws when a value in the file is not a SHA-256 hash in hex', async () => {
    const filePath = writeHashFile(JSON.stringify({ [getUUID()]: SECRET }))

    await expect(readIntegrationSecretHashes(filePath)).rejects.toThrow(
      /SHA-256/
    )
  })
})

describe('syncDeclaredIntegrations', () => {
  test('makes a declared integration that can authenticate with its secret', async () => {
    const { user } = await setupTestCase()
    const integration = declare()

    const result = await syncDeclaredIntegrations(
      [integration],
      new Map([[integration.clientId, SECRET_HASH]])
    )

    expect(result.created).toEqual([integration.clientId])
    expect(await getRow(integration.clientId)).toMatchObject({
      name: 'MOSIP',
      scopes: [importScope],
      status: 'active',
      source: SystemClientSource.enum.config,
      secretHash: SECRET_HASH,
      salt: null,
      createdBy: null
    })

    const client = createTestClient(user, [])
    const authenticated = await client.integrations.authenticate({
      client_id: integration.clientId,
      client_secret: SECRET
    })
    expect(authenticated.scope).toEqual([importScope])
  })

  test('does not make a declared integration that has no hash', async () => {
    const integration = declare()

    const result = await syncDeclaredIntegrations([integration], new Map())

    expect(result.skipped).toEqual([integration.clientId])
    expect(await getRow(integration.clientId)).toBeUndefined()
  })

  test('updates the name, the scopes and the hash of a declared integration', async () => {
    const integration = declare()
    await syncDeclaredIntegrations(
      [integration],
      new Map([[integration.clientId, SECRET_HASH]])
    )

    const result = await syncDeclaredIntegrations(
      [{ ...integration, name: 'MOSIP 2', scopes: [] }],
      new Map([[integration.clientId, OTHER_SECRET_HASH]])
    )

    expect(result.updated).toEqual([integration.clientId])
    expect(await getRow(integration.clientId)).toMatchObject({
      name: 'MOSIP 2',
      scopes: [],
      secretHash: OTHER_SECRET_HASH
    })
  })

  test('does not write a declared integration that did not change', async () => {
    const integration = declare()
    const hashes = new Map([[integration.clientId, SECRET_HASH]])
    await syncDeclaredIntegrations([integration], hashes)

    const result = await syncDeclaredIntegrations([integration], hashes)

    expect(result).toEqual({
      created: [],
      updated: [],
      disabled: [],
      skipped: []
    })
  })

  test('disables a declared integration that leaves the list, and activates it when it comes back', async () => {
    const integration = declare()
    const hashes = new Map([[integration.clientId, SECRET_HASH]])
    await syncDeclaredIntegrations([integration], hashes)

    const removed = await syncDeclaredIntegrations([], hashes)

    expect(removed.disabled).toEqual([integration.clientId])
    expect(await getRow(integration.clientId)).toMatchObject({
      status: 'disabled'
    })

    await syncDeclaredIntegrations([integration], hashes)

    expect(await getRow(integration.clientId)).toMatchObject({
      status: 'active'
    })
  })

  test('disables a declared integration when the hash file no longer has its hash, and activates it when the hash comes back', async () => {
    const { user } = await setupTestCase()
    const client = createTestClient(user, [])
    const integration = declare()
    const hashes = new Map([[integration.clientId, SECRET_HASH]])
    await syncDeclaredIntegrations([integration], hashes)

    const revoked = await syncDeclaredIntegrations([integration], new Map())

    expect(revoked.disabled).toEqual([integration.clientId])
    expect(await getRow(integration.clientId)).toMatchObject({
      status: 'disabled',
      secretHash: SECRET_HASH
    })
    const authenticated = await client.integrations.authenticate({
      client_id: integration.clientId,
      client_secret: SECRET
    })
    expect(authenticated.status).toBe('disabled')

    const restored = await syncDeclaredIntegrations([integration], hashes)

    expect(restored.updated).toEqual([integration.clientId])
    expect(await getRow(integration.clientId)).toMatchObject({
      status: 'active'
    })
  })

  test('does not disable a declared integration when events cannot read the hash file', async () => {
    const integration = declare()
    await syncDeclaredIntegrations(
      [integration],
      new Map([[integration.clientId, SECRET_HASH]])
    )

    const result = await syncDeclaredIntegrations([integration], null)

    expect(result).toEqual({
      created: [],
      updated: [],
      disabled: [],
      skipped: [integration.clientId]
    })
    expect(await getRow(integration.clientId)).toMatchObject({
      status: 'active',
      secretHash: SECRET_HASH
    })
  })

  test('does not change an integration that a user made, even with the same client id', async () => {
    const { user } = await setupTestCase()
    const client = createTestClient(user, [
      encodeScope({ type: 'integration.create' })
    ])
    const created = await client.integrations.create({
      name: 'UI Integration',
      scopes: [importScope]
    })
    const clientId = created.clientId as UUID
    const before = await getRow(clientId)

    const result = await syncDeclaredIntegrations(
      [declare({ clientId, name: 'MOSIP', scopes: [] })],
      new Map([[clientId, SECRET_HASH]])
    )
    // Not in the list any more, but the sync disables only `config` rows
    await syncDeclaredIntegrations([], new Map())

    expect(result.skipped).toEqual([clientId])
    expect(await getRow(clientId)).toEqual(before)
  })

  test('makes one row when the list declares a client id more than one time', async () => {
    const integration = declare()

    const result = await syncDeclaredIntegrations(
      [integration, { ...integration, name: 'MOSIP copy' }],
      new Map([[integration.clientId, SECRET_HASH]])
    )

    expect(result.created).toEqual([integration.clientId])
    expect(await getRow(integration.clientId)).toMatchObject({ name: 'MOSIP' })
  })

  test('gives the same result when two syncs run at the same time', async () => {
    const integration = declare()
    const hashes = new Map([[integration.clientId, SECRET_HASH]])

    const results = await Promise.all([
      syncDeclaredIntegrations([integration], hashes),
      syncDeclaredIntegrations([integration], hashes)
    ])

    expect(results.flatMap((r) => r.created)).toEqual([integration.clientId])
    expect(results.flatMap((r) => r.updated)).toEqual([])
  })

  test('keeps the rows that a previous system/ready call made', async () => {
    const clientId = getUUID()
    // system/ready calls integrations.create with a system token, so the row
    // has the default source and no creator. #14241 removes system/ready.
    // Until then, its rows must keep working with their bcrypt secret.
    await createSystemClient({
      id: clientId,
      name: 'Legacy MOSIP',
      scopes: [importScope],
      createdBy: null,
      secretHash: '$2a$10$legacy',
      salt: '$2a$10$',
      shaSecret: getUUID()
    })

    await syncDeclaredIntegrations([], new Map())

    expect(await getRow(clientId)).toMatchObject({
      status: 'active',
      source: SystemClientSource.enum.api
    })
  })

  test('takes over a row that system/ready made when the country configuration declares its client id', async () => {
    const { user } = await setupTestCase()
    const systemClient = createTestClient(user, [
      encodeScope({ type: 'integration.create' })
    ])
    const integration = declare()
    // The country configuration calls integrations.create with a system
    // token and a pre-shared client id, so the row has no creator
    await createSystemClient({
      id: integration.clientId,
      name: 'Legacy MOSIP',
      scopes: [],
      createdBy: null,
      secretHash: '$2a$10$legacy',
      salt: '$2a$10$',
      shaSecret: getUUID()
    })

    const result = await syncDeclaredIntegrations(
      [integration],
      new Map([[integration.clientId, SECRET_HASH]])
    )

    expect(result.updated).toEqual([integration.clientId])
    expect(await getRow(integration.clientId)).toMatchObject({
      name: 'MOSIP',
      scopes: [importScope],
      status: 'active',
      source: SystemClientSource.enum.config,
      secretHash: SECRET_HASH,
      salt: null,
      createdBy: null
    })

    const authenticated = await systemClient.integrations.authenticate({
      client_id: integration.clientId,
      client_secret: SECRET
    })
    expect(authenticated.scope).toEqual([importScope])
  })
})

describe('syncIntegrationsFromCountryConfig', () => {
  function serveIntegrations(response: () => Response) {
    mswServer.use(
      http.get(`${env.COUNTRY_CONFIG_URL}/config/integrations`, response)
    )
  }

  async function syncOnce(integration: IntegrationConfig) {
    serveIntegrations(() => HttpResponse.json([integration]))
    await syncIntegrationsFromCountryConfig(
      writeHashFile(JSON.stringify({ [integration.clientId]: SECRET_HASH }))
    )
  }

  test('gives the new scopes to an integration when the country configuration changes them', async () => {
    const integration = declare()
    await syncOnce(integration)
    const userScope = encodeScope({ type: 'user.read' })

    await syncOnce({ ...integration, scopes: [userScope] })

    expect(await getRow(integration.clientId)).toMatchObject({
      scopes: [userScope],
      status: 'active'
    })
  })

  test('changes nothing when the country configuration does not have the route', async () => {
    const integration = declare()
    await syncOnce(integration)
    serveIntegrations(() => new HttpResponse(null, { status: 404 }))

    const result = await syncIntegrationsFromCountryConfig(undefined)

    expect(result).toBeNull()
    expect(await getRow(integration.clientId)).toMatchObject({
      status: 'active'
    })
  })

  test('changes nothing when the country configuration returns an error', async () => {
    const integration = declare()
    await syncOnce(integration)
    serveIntegrations(() => new HttpResponse(null, { status: 500 }))

    await expect(syncIntegrationsFromCountryConfig(undefined)).rejects.toThrow(
      /500/
    )
    expect(await getRow(integration.clientId)).toMatchObject({
      status: 'active'
    })
  })

  test('changes nothing when one declared integration is not valid', async () => {
    const integration = declare()
    await syncOnce(integration)
    serveIntegrations(() =>
      HttpResponse.json([
        integration,
        { ...declare(), scopes: ['type=not-a-scope'] }
      ])
    )

    await expect(syncIntegrationsFromCountryConfig(undefined)).rejects.toThrow(
      /Invalid scope/
    )
    expect(await getRow(integration.clientId)).toMatchObject({
      status: 'active',
      scopes: [importScope]
    })
  })
})
