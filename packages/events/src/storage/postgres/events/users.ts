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
import { Kysely, sql } from 'kysely'
import { TRPCError } from '@trpc/server'
import { UUID } from '@opencrvs/commons/events'
import { getClient } from '@events/storage/postgres/events'
import { SearchUsersPayload } from '@events/service/users/api'
import { getAdministrativeHierarchyByIdCte } from '@events/storage/postgres/administrative-hierarchy/locations'
import { getViolatedConstraint } from '@events/storage/postgres/unique-violation'
import { NewUsers, UsersUpdate } from './schema/app/Users'
import Schema from './schema/Database'
import { NewUserCredentials } from './schema/app/UserCredentials'

export interface SecurityQuestion {
  questionKey: string
  answerHash: string
}

/**
 * The field each unique constraint on the user tables protects. Only the name
 * of the tripped constraint says which value was the duplicate, so the map is
 * keyed by it. Constraints absent here — the primary keys, `users_legacy_id_key`
 * — are none of a caller's business and stay unmapped.
 */
const UNIQUE_CONSTRAINT_FIELDS: Record<string, string> = {
  users_email_key: 'email',
  users_mobile_key: 'mobile',
  user_credentials_username_key: 'username'
}

/**
 * Runs a write against the user tables, turning a unique violation on one of
 * the constraints above into a conflict naming the offending field. Anything
 * else is rethrown untouched.
 *
 * Every write here that can trip one of those constraints goes through this,
 * so the translation holds whichever caller raced. The application-level
 * duplicate checks are broader, but they run outside the writing transaction,
 * so a duplicate landing between check and write reaches the constraint —
 * where, unmapped, it would surface as an internal server error whose cause
 * production masks entirely.
 */
async function withUserConflicts<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    const constraint = getViolatedConstraint(error)
    const field = constraint && UNIQUE_CONSTRAINT_FIELDS[constraint]

    if (!field) {
      throw error
    }

    throw new TRPCError({
      code: 'CONFLICT',
      message: `A user with the same ${field} already exists`
    })
  }
}

/**
 * Returns only id, role, and status for the given user id.
 *
 * System clients live in a separate `systemClients` table, so passing a system
 * client id here will always return undefined — they are excluded by
 * construction, not by any runtime type-check.
 */
export async function getUserRoleAndStatus(
  id: UUID
): Promise<{ id: string; role: string; status: string } | undefined> {
  const db = getClient()
  return db
    .selectFrom('users')
    .select(['id', 'role', 'status'])
    .where('id', '=', id)
    .executeTakeFirst()
}

export async function getUserByMobileOrEmail(
  params: { mobile: string } | { email: string }
) {
  const db = getClient()
  const query = db
    .selectFrom('users')
    .innerJoin('userCredentials', 'userCredentials.userId', 'users.id')
    .select([
      'users.id',
      'users.firstname',
      'users.surname',
      'users.mobile',
      'users.email',
      'users.role',
      'users.status',
      'userCredentials.username',
      'userCredentials.securityQuestions'
    ])

  if ('mobile' in params) {
    return query.where('users.mobile', '=', params.mobile).executeTakeFirst()
  }

  return query
    .where('users.email', '=', params.email.toLowerCase())
    .executeTakeFirst()
}

export async function getUserByIdInTrx(trx: Kysely<Schema>, userId: UUID) {
  return trx
    .selectFrom('users')
    .innerJoin('userCredentials', 'userCredentials.userId', 'users.id')
    .innerJoin('locations', 'locations.id', 'users.officeId')
    .select([
      'users.id',
      'users.firstname',
      'users.surname',
      'users.fullHonorificName',
      'users.mobile',
      'users.email',
      'users.device',
      'users.role',
      'users.status',
      'users.officeId',
      'users.signaturePath',
      'users.profileImagePath',
      'users.data',
      'locations.administrativeAreaId',
      'userCredentials.username'
    ])
    .where('users.id', '=', userId)
    .executeTakeFirst()
}

/**
 * Returns the id, role and status for the given user id, and when the user's
 * credentials last changed. A password change sets `credentialsUpdatedAt`, and
 * auth refuses to refresh a token that was issued before it.
 * `credentialsUpdatedAt` is null until the first change. A new row has the
 * same `created_at` and `updated_at`, and a token from the second in which the
 * user was created must not count as older than a change.
 *
 * System clients live in a separate `systemClients` table, so passing a system
 * client id here will always return undefined.
 */
export async function getUserRoleAndStatus(id: UUID): Promise<
  | {
      id: string
      role: string
      status: string
      credentialsUpdatedAt: string | null
    }
  | undefined
> {
  const db = getClient()
  return db
    .selectFrom('users')
    .leftJoin('userCredentials', 'userCredentials.userId', 'users.id')
    .select([
      'users.id',
      'users.role',
      'users.status',
      sql<string | null>`case
        when ${sql.ref('userCredentials.updatedAt')} > ${sql.ref('userCredentials.createdAt')}
        then ${sql.ref('userCredentials.updatedAt')}
      end`.as('credentialsUpdatedAt')
    ])
    .where('users.id', '=', id)
    .executeTakeFirst()
}

export async function getUserById(userId: UUID) {
  const db = getClient()
  return getUserByIdInTrx(db, userId)
}

export async function getUserCredentialsByUsername(username: string) {
  const db = getClient()
  return db
    .selectFrom('users')
    .innerJoin('userCredentials', 'userCredentials.userId', 'users.id')
    .select([
      'users.id',
      'users.firstname',
      'users.surname',
      'users.mobile',
      'users.email',
      'users.role',
      'users.status',
      'users.officeId',
      'userCredentials.salt',
      'userCredentials.passwordHash'
    ])
    .where('userCredentials.username', '=', username)
    .executeTakeFirst()
}

export async function getUserCredentialsByUserId(userId: UUID) {
  const db = getClient()
  return db
    .selectFrom('users')
    .innerJoin('userCredentials', 'userCredentials.userId', 'users.id')
    .select([
      'users.id',
      'users.status',
      'userCredentials.salt',
      'userCredentials.passwordHash',
      'userCredentials.securityQuestions'
    ])
    .where('users.id', '=', userId)
    .where('users.status', '=', 'active')
    .executeTakeFirst()
}

export async function updatePasswordHash(userId: UUID, passwordHash: string) {
  const db = getClient()
  return db
    .updateTable('userCredentials')
    .set({ passwordHash, updatedAt: sql`now()` })
    .where('userId', '=', userId)
    .execute()
}

export async function updatePasswordHashAndSalt(
  userId: UUID,
  passwordHash: string,
  salt: string
) {
  const db = getClient()
  return db
    .updateTable('userCredentials')
    .set({ passwordHash, salt, updatedAt: sql`now()` })
    .where('userId', '=', userId)
    .execute()
}

export async function resetUserCredentialsAndStatus(
  userId: UUID,
  passwordHash: string,
  salt: string
): Promise<void> {
  const db = getClient()
  await db.transaction().execute(async (trx) => {
    await trx
      .updateTable('userCredentials')
      .set({ passwordHash, salt, updatedAt: sql`now()` })
      .where('userId', '=', userId)
      .execute()

    await trx
      .updateTable('users')
      .set({ status: 'pending' })
      .where('id', '=', userId)
      .execute()
  })
}

async function createUserInTrx(user: NewUsers, trx: Kysely<Schema>) {
  const { id } = await trx
    .insertInto('users')
    .values(user)
    .onConflict((oc) => oc.column('legacyId').doNothing())
    .returning('id')
    .executeTakeFirstOrThrow()

  return id
}

async function createUserCredentialInTrx(
  cred: NewUserCredentials,
  trx: Kysely<Schema>
) {
  const { id } = await trx
    .insertInto('userCredentials')
    .values(cred)
    .returning('id')
    .executeTakeFirstOrThrow()

  return id
}

export async function createUserWithCredentials(
  user: NewUsers,
  cred: Omit<NewUserCredentials, 'userId'>
): Promise<UUID> {
  if (user.email) {
    user.email = user.email.toLowerCase()
  }
  const db = getClient()
  return withUserConflicts(async () =>
    db.transaction().execute(async (trx) => {
      const userId = await createUserInTrx(user, trx)
      await createUserCredentialInTrx({ ...cred, userId }, trx)
      return userId
    })
  )
}

const sortColumn = {
  createdAt: 'users.createdAt',
  firstname: 'users.firstname',
  surname: 'users.surname',
  username: 'userCredentials.username',
  email: 'users.email',
  status: 'users.status',
  role: 'users.role'
} as const

function buildSearchUsersBaseQuery(
  input: Omit<SearchUsersPayload, 'skip' | 'count'>
) {
  const db = getClient()

  let query = db
    .selectFrom('users')
    .innerJoin('userCredentials', 'userCredentials.userId', 'users.id')
    .innerJoin('locations', 'locations.id', 'users.officeId')
    .select([
      'users.id',
      'users.firstname',
      'users.surname',
      'users.email',
      'users.mobile',
      'users.device',
      'users.status',
      'userCredentials.username',
      'users.signaturePath',
      'users.role',
      'users.officeId',
      'users.profileImagePath',
      'users.fullHonorificName',
      'users.data',
      'locations.administrativeAreaId'
    ])

  /*
   * Emails and usernames are lowercase in storage, so lowercasing the input
   * keeps matching case-insensitive. Mobile numbers are stored verbatim.
   */
  if (input.username) {
    query = query.where(
      'userCredentials.username',
      '=',
      input.username.toLowerCase()
    )
  }

  if (input.mobile) {
    query = query.where('users.mobile', '=', input.mobile)
  }

  if (input.email) {
    query = query.where('users.email', '=', input.email.toLowerCase())
  }

  if (input.status) {
    query = query.where('users.status', '=', input.status)
  }

  if (input.primaryOfficeId) {
    query = query.where('users.officeId', '=', input.primaryOfficeId)
  }

  if (input.administrativeAreaId) {
    const areaId = input.administrativeAreaId
    query = query.where(
      () =>
        sql`EXISTS (
        ${getAdministrativeHierarchyByIdCte(sql.ref('users.office_id'))}
        SELECT 1 FROM area_chain WHERE id = ${areaId}
      )`
    )
  }

  return query
}

export async function searchUsersWithInput(input: SearchUsersPayload) {
  let query = buildSearchUsersBaseQuery(input).orderBy(
    sortColumn[input.sortBy],
    input.sortOrder
  )
  if (input.count !== undefined) {
    query = query.limit(input.count)
  }
  if (input.skip) {
    query = query.offset(input.skip)
  }
  return query.execute()
}

export async function searchAllUsersWithInput(
  input: Omit<SearchUsersPayload, 'skip' | 'count'>
) {
  return buildSearchUsersBaseQuery(input)
    .orderBy(sortColumn[input.sortBy], input.sortOrder)
    .execute()
}

/**
 * Callers that go on to write the username in a transaction must pass that
 * transaction, so the check sees the writes it has already made. Reading
 * through the pooled client instead would answer from a second connection,
 * blind to them.
 */
export async function isUsernameTaken(username: string, trx?: Kysely<Schema>) {
  const db = trx ?? getClient()

  const query = db
    .selectFrom('userCredentials')
    .select('username')
    .where('username', '=', username)

  const user = await query.executeTakeFirst()
  return !!user
}

export async function updateUserByIdInTrx(
  trx: Kysely<Schema>,
  userId: UUID,
  fields: UsersUpdate
) {
  if (fields.email) {
    fields.email = fields.email.toLowerCase()
  }

  return withUserConflicts(async () =>
    trx.updateTable('users').set(fields).where('id', '=', userId).execute()
  )
}

export async function updateUserById(userId: UUID, fields: UsersUpdate) {
  const db = getClient()

  return updateUserByIdInTrx(db, userId, fields)
}

export async function updateUsernameByIdInTrx(
  trx: Kysely<Schema>,
  userId: UUID,
  username: string
) {
  return withUserConflicts(async () =>
    trx
      .updateTable('userCredentials')
      .set({ username })
      .where('userId', '=', userId)
      .execute()
  )
}

export async function updateUsernameById(userId: UUID, username: string) {
  const db = getClient()

  return updateUsernameByIdInTrx(db, userId, username)
}

export async function getUsersAndSystemsByIds(ids: string[]) {
  if (ids.length === 0) {
    return { users: [], systems: [] }
  }
  const legacyIds = ids.filter((id) => !UUID.safeParse(id).success)
  const uuidIds = ids.filter((id) => UUID.safeParse(id).success) as UUID[]
  const db = getClient()

  const usersQuery =
    uuidIds.length > 0
      ? db
          .selectFrom('users')
          .innerJoin('userCredentials', 'userCredentials.userId', 'users.id')
          .innerJoin('locations', 'locations.id', 'users.officeId')
          .select([
            'users.id',
            'users.firstname',
            'users.surname',
            'users.fullHonorificName',
            'users.mobile',
            'users.email',
            'users.device',
            'users.role',
            'users.status',
            'users.officeId',
            'users.signaturePath',
            'users.profileImagePath',
            'users.data',
            'locations.administrativeAreaId',
            'userCredentials.username'
          ])
          .where('users.id', 'in', uuidIds)
          .execute()
      : Promise.resolve([])

  const systemsQuery = db
    .selectFrom('systemClients')
    .select(['id', 'name', 'legacyId'])
    .where((eb) => {
      const conditions = [
        ...(uuidIds.length > 0 ? [eb('id', 'in', uuidIds)] : []),
        ...(legacyIds.length > 0 ? [eb('legacyId', 'in', legacyIds)] : [])
      ]
      return eb.or(conditions)
    })
    .execute()

  const [users, systems] = await Promise.all([usersQuery, systemsQuery])
  return { users, systems }
}

export async function activateUserWithCredentials(
  userId: UUID,
  passwordHash: string,
  salt: string,
  securityQuestions: SecurityQuestion[]
): Promise<void> {
  const db = getClient()
  await db.transaction().execute(async (trx) => {
    const user = await trx
      .selectFrom('users')
      .select(['users.id', 'users.status'])
      .where('users.id', '=', userId)
      .executeTakeFirst()

    if (!user) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: `User not found with id: ${userId}`
      })
    }

    if (user.status !== 'pending') {
      throw new TRPCError({
        code: 'CONFLICT',
        message: `User is not in pending state: ${userId}`
      })
    }

    await trx
      .updateTable('userCredentials')
      .set({
        passwordHash,
        salt,
        securityQuestions: sql`cast (${JSON.stringify(securityQuestions)} as jsonb)`
      })
      .where('userId', '=', userId)
      .execute()

    await trx
      .updateTable('users')
      .set({ status: 'active' })
      .where('id', '=', userId)
      .execute()
  })
}
