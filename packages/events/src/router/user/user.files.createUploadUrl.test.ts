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
import { encodeScope, getUUID, TENNIS_CLUB_MEMBERSHIP } from '@opencrvs/commons'
import {
  createSystemTestClient,
  createTestClient,
  setupTestCase,
  TEST_SYSTEM_ID
} from '@events/tests/utils'
import { getClient } from '@events/storage/postgres/events'

const readTennisClub = encodeScope({
  type: 'record.read',
  options: { event: [TENNIS_CLUB_MEMBERSHIP] }
})

const editUsers = encodeScope({ type: 'user.edit' })
const editUsersInOwnOffice = encodeScope({
  type: 'user.edit',
  options: { accessLevel: 'location' }
})
const createUsers = encodeScope({ type: 'user.create' })

function uploadFields() {
  return {
    transactionId: getUUID(),
    extension: 'png',
    contentType: 'image/png',
    contentLength: 1024
  }
}

describe('user.files.createUploadUrl', () => {
  test('lets a user upload to their own prefix without user scopes', async () => {
    const { user } = await setupTestCase()
    const fields = uploadFields()

    const result = await createTestClient(user, []).user.files.createUploadUrl({
      ...fields,
      userId: user.id
    })

    const path = `users/${user.id}/${fields.transactionId}.png`
    expect(result.path).toBe(path)

    const logs = await getClient()
      .selectFrom('auditLog')
      .selectAll()
      .where('clientId', '=', user.id)
      .where('operation', '=', 'user.files.createUploadUrl')
      .execute()

    expect(logs).toHaveLength(1)
    expect(logs[0].requestData).toEqual({
      transactionId: fields.transactionId,
      userId: user.id,
      path
    })
  })

  test('refuses another user without user scopes', async () => {
    const { user, users } = await setupTestCase()

    await expect(
      createTestClient(user, [readTennisClub]).user.files.createUploadUrl({
        ...uploadFields(),
        userId: users[1].id
      })
    ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))
  })

  test('lets a user with user.edit upload for a user they can edit', async () => {
    const { user, users } = await setupTestCase()
    const fields = uploadFields()

    const result = await createTestClient(user, [
      editUsers
    ]).user.files.createUploadUrl({ ...fields, userId: users[1].id })

    expect(result.path).toBe(`users/${users[1].id}/${fields.transactionId}.png`)
  })

  test('refuses a user with user.edit for a user outside their jurisdiction', async () => {
    const { user, users } = await setupTestCase()

    await expect(
      createTestClient(user, [editUsersInOwnOffice]).user.files.createUploadUrl(
        {
          ...uploadFields(),
          userId: users[1].id
        }
      )
    ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))
  })

  test('lets a user with user.create upload for a user that does not exist yet', async () => {
    const { user } = await setupTestCase()
    const newUserId = getUUID()
    const fields = uploadFields()

    const result = await createTestClient(user, [
      createUsers
    ]).user.files.createUploadUrl({ ...fields, userId: newUserId })

    expect(result.path).toBe(`users/${newUserId}/${fields.transactionId}.png`)
  })

  test('refuses a user with only user.edit for a user that does not exist', async () => {
    const { user } = await setupTestCase()

    await expect(
      createTestClient(user, [editUsers]).user.files.createUploadUrl({
        ...uploadFields(),
        userId: getUUID()
      })
    ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))
  })

  test('refuses a system client', async () => {
    const { user } = await setupTestCase()

    await expect(
      createSystemTestClient(TEST_SYSTEM_ID, [
        editUsers,
        createUsers
      ]).user.files.createUploadUrl({
        ...uploadFields(),
        userId: user.id
      })
    ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))
  })
})
