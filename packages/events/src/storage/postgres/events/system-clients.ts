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

import { Kysely, RawBuilder, sql } from 'kysely'
import * as z from 'zod/v4'
import { UUID } from '@opencrvs/commons'
import { getClient } from '@events/storage/postgres/events'
import { NewSystemClients } from './schema/app/SystemClients'
import Schema from './schema/Database'

/**
 * Who manages a system client. It also tells the type of `secretHash`:
 * - `ui`: a National System Admin made it on the Integrations page. bcrypt.
 * - `config`: the deployment declared it through the country configuration.
 *   SHA-256 in hex, with no salt.
 */
export const SystemClientSource = z.enum(['ui', 'config'])

function json<T>(object: T): RawBuilder<T> {
  return sql`cast (${JSON.stringify(object)} as jsonb)`
}

export async function createSystemClient(
  data: NewSystemClients,
  trx?: Kysely<Schema>
) {
  const db = trx ?? getClient()
  const row = await db
    .insertInto('systemClients')
    .values({
      ...data,
      scopes: json(data.scopes ?? [])
    })
    .returning(['id', 'name', 'scopes', 'status', 'shaSecret', 'createdAt'])
    .executeTakeFirstOrThrow()

  return row
}

export async function listSystemClients(
  filter?: { status?: 'active' | 'disabled' },
  trx?: Kysely<Schema>
) {
  const db = trx ?? getClient()
  let query = db
    .selectFrom('systemClients')
    .select([
      'id',
      'name',
      'scopes',
      'status',
      'legacyId',
      'createdAt',
      'createdBy'
    ])

  if (filter?.status) {
    query = query.where('status', '=', filter.status)
  }

  return query.execute()
}

export async function getSystemByLegacyId(
  legacyId: string,
  trx?: Kysely<Schema>
) {
  const db = trx ?? getClient()
  return db
    .selectFrom('systemClients')
    .selectAll()
    .where('legacyId', '=', legacyId)
    .executeTakeFirstOrThrow()
}

export async function getSystemClientById(id: UUID, trx?: Kysely<Schema>) {
  const db = trx ?? getClient()
  return db
    .selectFrom('systemClients')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow()
}

/** Existence check for callers that must not treat a missing row as an error. */
export async function systemClientExists(id: UUID, trx?: Kysely<Schema>) {
  const db = trx ?? getClient()
  const row = await db
    .selectFrom('systemClients')
    .select('id')
    .where('id', '=', id)
    .executeTakeFirst()

  return row !== undefined
}

export async function updateSystemClientStatus(
  id: UUID,
  status: 'active' | 'disabled',
  trx?: Kysely<Schema>
) {
  const db = trx ?? getClient()
  return db
    .updateTable('systemClients')
    .set({ status })
    .where('id', '=', id)
    .returning(['id', 'name', 'scopes', 'status'])
    .executeTakeFirstOrThrow()
}

export async function deleteSystemClient(id: UUID, trx?: Kysely<Schema>) {
  const db = trx ?? getClient()
  return db
    .deleteFrom('systemClients')
    .where('id', '=', id)
    .returning(['id', 'name'])
    .executeTakeFirstOrThrow()
}

export async function refreshSystemClientSecret(
  id: UUID,
  secretHash: string,
  salt: string,
  trx?: Kysely<Schema>
) {
  const db = trx ?? getClient()
  return db
    .updateTable('systemClients')
    .set({ secretHash, salt })
    .where('id', '=', id)
    .returning(['id', 'name', 'scopes', 'status'])
    .executeTakeFirstOrThrow()
}
