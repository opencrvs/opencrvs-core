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

import { TRPCError } from '@trpc/server'
import { encodeScope, getUUID, UUID } from '@opencrvs/commons'
import {
  createInternalTestClient,
  createTestClient,
  setupTestCase
} from '@events/tests/utils'
import { generateSaltedHash } from '@events/service/auth/hash'
import { createSystemClient } from '@events/storage/postgres/events/system-clients'

const caller = createInternalTestClient()

test('returns role and status for an existing user', async () => {
  const { eventsDb, locations } = await setupTestCase()

  const userId = getUUID()
  await eventsDb
    .insertInto('users')
    .values({
      id: userId,
      role: 'REGISTRATION_AGENT',
      status: 'active',
      officeId: locations[0].id,
      firstname: 'Jane',
      surname: 'Doe',
      email: 'jane.doe@example.com'
    })
    .execute()

  const result = await caller.user.getById(userId)

  expect(result).toEqual({
    id: userId,
    role: 'REGISTRATION_AGENT',
    status: 'active',
    credentialsUpdatedAt: null
  })
})

describe('credentialsUpdatedAt', () => {
  async function getCredentialsUpdatedAt(userId: UUID) {
    const { credentialsUpdatedAt } = await caller.user.getById(userId)
    return Date.parse(credentialsUpdatedAt ?? '')
  }

  test('moves forward when the password is reset through account recovery', async () => {
    const { eventsDb, user } = await setupTestCase()
    // The recovery hashes the new password with the stored salt, so it must be a real one.
    const { hash, salt } = await generateSaltedHash('oldpassword')
    await eventsDb
      .updateTable('userCredentials')
      .set({ passwordHash: hash, salt })
      .where('userId', '=', user.id)
      .execute()
    const before = await getCredentialsUpdatedAt(user.id)

    await caller.user.changePassword({
      userId: user.id,
      password: '1new2Password'
    })

    expect(await getCredentialsUpdatedAt(user.id)).toBeGreaterThan(before)
  })

  test('moves forward when the user changes the password', async () => {
    const { eventsDb, user } = await setupTestCase()
    const { hash, salt } = await generateSaltedHash('oldpassword')
    await eventsDb
      .updateTable('userCredentials')
      .set({ passwordHash: hash, salt })
      .where('userId', '=', user.id)
      .execute()
    const before = await getCredentialsUpdatedAt(user.id)

    await createTestClient(user).user.changePassword({
      existingPassword: 'oldpassword',
      password: '1new2Password'
    })

    expect(await getCredentialsUpdatedAt(user.id)).toBeGreaterThan(before)
  })

  test('moves forward when an admin resets the password', async () => {
    const { user: admin, users } = await setupTestCase()
    const target = users.find((u) => u.id !== admin.id)
    if (!target) {
      throw new Error('setupTestCase must create more than one user')
    }
    const before = await getCredentialsUpdatedAt(target.id)

    await createTestClient(admin, [
      encodeScope({ type: 'user.edit' })
    ]).user.sendResetPasswordInvite(target.id)

    expect(await getCredentialsUpdatedAt(target.id)).toBeGreaterThan(before)
  })

  test('does not change when a pending user activates the account', async () => {
    const { eventsDb, user } = await setupTestCase()
    await eventsDb
      .updateTable('users')
      .set({ status: 'pending' })
      .where('id', '=', user.id)
      .execute()
    const before = await getCredentialsUpdatedAt(user.id)

    await createTestClient(user).user.activate({
      userId: user.id,
      password: '1new2Password',
      securityQNAs: [
        { questionKey: 'HOME_TOWN', answer: 'test' },
        { questionKey: 'FIRST_SCHOOL', answer: 'test' },
        { questionKey: 'FAVORITE_COLOR', answer: 'test' }
      ]
    })

    expect(await getCredentialsUpdatedAt(user.id)).toBe(before)
  })
})

test('returns NOT_FOUND when the user does not exist', async () => {
  await expect(caller.user.getById(getUUID())).rejects.toMatchObject(
    new TRPCError({ code: 'NOT_FOUND' })
  )
})

test('returns NOT_FOUND for a system client id — system clients are in a separate table', async () => {
  // System clients live in `systemClients`, not `users`. Passing a system
  // client id to getById must never return a result; the users-table query
  // excludes them by construction.
  const { user } = await setupTestCase()
  const systemId = getUUID()
  await createSystemClient({
    id: systemId,
    name: 'Test System Client',
    createdBy: user.id,
    secretHash: 'hash',
    salt: 'salt',
    shaSecret: 'shaSecret'
  })

  await expect(caller.user.getById(systemId)).rejects.toMatchObject(
    new TRPCError({ code: 'NOT_FOUND' })
  )
})
