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
/* eslint-disable max-lines */
import { TRPCError } from '@trpc/server'
import { vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { sql } from 'kysely'
import { encodeScope, getUUID, TestUserRole } from '@opencrvs/commons'
import { createTestClient, setupTestCase } from '@events/tests/utils'
import { updateUserById } from '@events/storage/postgres/events/users'
import { getClient } from '@events/storage/postgres/events'
import { seeder, setupHierarchyWithUsers } from '@events/tests/generators'
import { mswServer } from '@events/tests/msw'
import { env } from '@events/environment'

const USER_EDIT_SCOPE = encodeScope({ type: 'user.edit' })

function generateUpdateInput(user: {
  id: string
  primaryOfficeId: string
  role: string
}) {
  return {
    id: user.id,
    email: `user-${user.id}@test.example`,
    role: user.role,
    primaryOfficeId: user.primaryOfficeId
  }
}

test('throws FORBIDDEN when user.edit scope is missing', async () => {
  const { user } = await setupTestCase()
  const client = createTestClient(user, [])

  await expect(
    client.user.update(generateUpdateInput(user))
  ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))
})

test('throws FORBIDDEN when changing primaryOfficeId to a location outside the user.edit scope jurisdiction', async () => {
  const { user, locations } = await setupTestCase()
  const client = createTestClient(user, [
    encodeScope({ type: 'user.edit', options: { accessLevel: 'location' } })
  ])
  const otherOfficeId = locations[1].id

  await expect(
    client.user.update({
      ...generateUpdateInput(user),
      primaryOfficeId: otherOfficeId
    })
  ).rejects.toMatchObject({ code: 'FORBIDDEN' })
})

test('allows changing primaryOfficeId when user.edit scope is unrestricted', async () => {
  const { user, locations } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])
  const otherOfficeId = locations[1].id

  const updatedUser = await client.user.update({
    ...generateUpdateInput(user),
    primaryOfficeId: otherOfficeId
  })

  expect(updatedUser.primaryOfficeId).toBe(otherOfficeId)
})

test('Prevents changing user who is located outside callers jurisdiction', async () => {
  const { user, seed } = await setupTestCase()
  const client = createTestClient(user, [
    encodeScope({
      type: 'user.edit',
      options: {
        accessLevel: 'location'
      }
    })
  ])

  const topLevelLocationId = getUUID()
  await seed.locations([
    {
      name: 'top-level-location',
      administrativeAreaId: null,
      id: topLevelLocationId,
      locationType: 'EMBASSY'
    }
  ])

  const newUser = await seed.user({
    primaryOfficeId: topLevelLocationId,
    role: TestUserRole.enum.FIELD_AGENT,
    name: { firstname: 'Test', surname: 'User' }
  })

  await expect(
    client.user.update({
      id: newUser.id,
      signature: {
        originalFilename: 'string',
        path: 'string',
        type: 'string'
      }
    })
  ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))

  await expect(
    client.user.update({
      id: newUser.id,
      primaryOfficeId: user.primaryOfficeId
    })
  ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))
})

test('Allows changing primaryOfficeId when user.edit scope covers both old and new location', async () => {
  const { user, seed } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])

  const newUser = await seed.user({
    primaryOfficeId: user.primaryOfficeId,
    role: TestUserRole.enum.FIELD_AGENT,
    name: { firstname: 'Test', surname: 'User' }
  })

  const topLevelLocationId = getUUID()
  await seed.locations([
    {
      name: 'top-level-location',
      administrativeAreaId: null,
      id: topLevelLocationId,
      locationType: 'EMBASSY'
    }
  ])

  await expect(
    client.user.update({
      id: newUser.id,
      primaryOfficeId: topLevelLocationId
    })
  ).resolves.toMatchObject({
    primaryOfficeId: topLevelLocationId
  })
})

test('throws CONFLICT with DUPLICATE_PHONE if mobile is already in use by another user', async () => {
  const { user, users } = await setupTestCase()
  const [, secondUser] = users

  await updateUserById(secondUser.id, { mobile: '01712345678' })

  const client = createTestClient(user, [USER_EDIT_SCOPE])

  await expect(
    client.user.update({
      ...generateUpdateInput(user),
      mobile: '01712345678'
    })
  ).rejects.toMatchObject(
    new TRPCError({ code: 'CONFLICT', message: 'DUPLICATE_PHONE' })
  )
})

test('throws CONFLICT with DUPLICATE_EMAIL if email is already in use by another user', async () => {
  const { user, users } = await setupTestCase()
  const [, secondUser] = users
  const duplicateEmail = `user-${secondUser.id}@test.example`

  const client = createTestClient(user, [USER_EDIT_SCOPE])

  await expect(
    client.user.update({
      ...generateUpdateInput(user),
      email: duplicateEmail
    })
  ).rejects.toMatchObject(
    new TRPCError({ code: 'CONFLICT', message: 'DUPLICATE_EMAIL' })
  )
})

test("allows update when the email is only a substring of another user's email", async () => {
  const { user, users } = await setupTestCase()
  const [, secondUser] = users

  await updateUserById(secondUser.id, { email: 'ba@x.com' })

  const client = createTestClient(user, [USER_EDIT_SCOPE])

  await expect(
    client.user.update({
      ...generateUpdateInput(user),
      email: 'a@x.com'
    })
  ).resolves.not.toThrow()
})

test("allows update when mobile is the same user's own mobile", async () => {
  const { user } = await setupTestCase()
  await updateUserById(user.id, { mobile: '01812345678' })

  const client = createTestClient(user, [USER_EDIT_SCOPE])

  await expect(
    client.user.update({
      ...generateUpdateInput(user),
      mobile: '01812345678'
    })
  ).resolves.not.toThrow()
})

test("allows update when email is the same user's own email", async () => {
  const { user } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])

  await expect(
    client.user.update(generateUpdateInput(user))
  ).resolves.not.toThrow()
})

test('successfully updates user fields and returns updated user', async () => {
  const { user } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])

  const updatedUser = await client.user.update({
    ...generateUpdateInput(user),
    name: { firstname: 'Jane', surname: 'Smith' },
    email: `updated-${user.id}@test.example`,
    mobile: '01912345678'
  })

  expect(updatedUser).toMatchObject({
    id: user.id,
    name: { firstname: 'Jane', surname: 'Smith' },
    email: `updated-${user.id}@test.example`,
    mobile: '01912345678',
    primaryOfficeId: user.primaryOfficeId
  })
})

test('persists data payload when updating a user', async () => {
  const { user } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])

  const data = { employeeId: 'EMP-002', department: 'Vital Events' }
  const updatedUser = await client.user.update({
    ...generateUpdateInput(user),
    data
  })

  expect(updatedUser.data).toEqual(data)

  const eventsDb = getClient()
  const dbUser = await eventsDb
    .selectFrom('users')
    .selectAll()
    .where('id', '=', user.id)
    .executeTakeFirstOrThrow()

  expect(dbUser.data).toEqual(data)
})

test('preserves existing data when data is omitted from update', async () => {
  const { user } = await setupTestCase()

  // Seed initial data directly into the DB
  const initialData = { employeeId: 'EMP-003' }
  const eventsDb = getClient()
  await eventsDb
    .updateTable('users')
    .set({ data: initialData })
    .where('id', '=', user.id)
    .execute()

  const client = createTestClient(user, [USER_EDIT_SCOPE])

  // Update without supplying data — should leave existing data untouched
  await client.user.update(generateUpdateInput(user))

  const dbUser = await eventsDb
    .selectFrom('users')
    .selectAll()
    .where('id', '=', user.id)
    .executeTakeFirstOrThrow()

  expect(dbUser.data).toEqual(initialData)
})

test('Does not trigger username change when name is not provided', async () => {
  const { user, eventsDb } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])

  const userCredentialsBefore = await eventsDb
    .selectFrom('userCredentials')
    .selectAll()
    .where('userId', '=', user.id)
    .executeTakeFirstOrThrow()

  const mock = vi.fn()
  mswServer.use(
    http.post(
      `${env.COUNTRY_CONFIG_URL}/trigger/user/user-updated`,
      async ({ request }) => {
        const req = await request.json()
        mock(req)

        return HttpResponse.json({})
      }
    )
  )

  await client.user.update({
    id: user.id,
    fullHonorificName: 'MR DR'
  })

  const userCredentialsAfter = await eventsDb
    .selectFrom('userCredentials')
    .selectAll()
    .where('userId', '=', user.id)
    .executeTakeFirstOrThrow()

  expect(mock).toHaveBeenCalledTimes(0)
  expect(userCredentialsBefore.username).toBe(userCredentialsAfter.username)
})

test('overwrites data when an explicit data object is supplied on update', async () => {
  const { user } = await setupTestCase()

  const eventsDb = getClient()
  await eventsDb
    .updateTable('users')
    .set({ data: { employeeId: 'OLD-001' } })
    .where('id', '=', user.id)
    .execute()

  const client = createTestClient(user, [USER_EDIT_SCOPE])
  const newData = { employeeId: 'NEW-001', region: 'North' }

  const updatedUser = await client.user.update({
    ...generateUpdateInput(user),
    data: newData
  })

  expect(updatedUser.data).toEqual(newData)

  const dbUser = await eventsDb
    .selectFrom('users')
    .selectAll()
    .where('id', '=', user.id)
    .executeTakeFirstOrThrow()

  expect(dbUser.data).toEqual(newData)
})

test('Changes username when the name changes and notifies about it', async () => {
  const { user, eventsDb } = await setupTestCase()
  const client = createTestClient(user, [
    USER_EDIT_SCOPE,
    encodeScope({ type: 'user.search' })
  ])

  const mock = vi.fn()
  mswServer.use(
    http.post(
      `${env.COUNTRY_CONFIG_URL}/trigger/user/user-updated`,
      async ({ request }) => {
        const req = await request.json()
        mock(req)

        return HttpResponse.json({})
      }
    )
  )

  const userCredentialsBefore = await eventsDb
    .selectFrom('userCredentials')
    .selectAll()
    .where('userId', '=', user.id)
    .executeTakeFirstOrThrow()

  const updateInput = generateUpdateInput(user)
  await client.user.update({
    ...updateInput,
    name: { firstname: 'Jane Doevette', surname: 'Blam-Smith' }
  })

  const userCredentialsAfter = await eventsDb
    .selectFrom('userCredentials')
    .selectAll()
    .where('userId', '=', user.id)
    .executeTakeFirstOrThrow()

  expect(userCredentialsBefore.username).not.toBe(userCredentialsAfter.username)

  expect(userCredentialsAfter.username).toBe('jd.blam-smith')

  expect(mock).toHaveBeenCalledWith({
    newUsername: 'jd.blam-smith',
    oldUsername: userCredentialsBefore.username,
    recipient: {
      email: updateInput.email,
      name: {
        firstname: 'Jane Doevette',
        surname: 'Blam-Smith'
      }
    }
  })
})

test('Persists custom data field when updated', async () => {
  const { user } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])

  const customData = { department: 'civil', badge: 'B-42' }

  const updatedUser = await client.user.update({
    id: user.id,
    data: customData
  })

  expect(updatedUser.data).toMatchObject(customData)
})

test('toggling user status keeps other fields intact', async () => {
  const { user, users } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])

  const userToTestWith = users[1]
  const deactivatedUser = await client.user.update({
    status: 'deactivated',
    id: userToTestWith.id
  })

  expect(deactivatedUser).toMatchObject({
    ...userToTestWith,
    status: 'deactivated'
  })

  const reactivatedUser = await client.user.update({
    status: 'active',
    id: userToTestWith.id
  })

  expect(reactivatedUser).toMatchObject(userToTestWith)
})

test('records deactivation and reactivation as their own audit operations', async () => {
  const { eventsDb, user, users } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])
  const targetUser = users[1]

  await client.user.update({ status: 'deactivated', id: targetUser.id })
  await client.user.update({ status: 'active', id: targetUser.id })

  const auditEntries = await eventsDb
    .selectFrom('auditLog')
    .select('operation')
    .where(sql`request_data->>'subjectId'`, '=', targetUser.id)
    .orderBy('createdAt')
    .execute()

  expect(auditEntries.map(({ operation }) => operation)).toEqual([
    'user.deactivate',
    'user.reactivate'
  ])
})

test('Updates user when mobile matches PHONE_NUMBER_PATTERN', async () => {
  const { user } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])

  await expect(
    client.user.update({
      ...generateUpdateInput(user),
      // matches the test MSW mock pattern: ^01[1-9][0-9]{8}$
      mobile: '01612345678'
    })
  ).resolves.toBeDefined()
})

test('Rejects user update when mobile does not match PHONE_NUMBER_PATTERN', async () => {
  const { user } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])

  await expect(
    client.user.update({
      ...generateUpdateInput(user),
      mobile: '12345'
    })
  ).rejects.toThrow(/INVALID_MOBILE/)
})

test('Updates user when no mobile is provided, skipping phone format validation', async () => {
  const { user } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])

  await expect(
    client.user.update(generateUpdateInput(user))
  ).resolves.toBeDefined()
})

test('Prevents update when changing user\s role to something not in scope', async () => {
  const { user, seed } = await setupTestCase()
  const client = createTestClient(user, [
    encodeScope({
      type: 'user.edit',
      options: {
        role: [TestUserRole.enum.FIELD_AGENT]
      }
    })
  ])

  const newFieldAgent = await seed.user({
    primaryOfficeId: user.primaryOfficeId,
    role: TestUserRole.enum.FIELD_AGENT,
    name: { firstname: 'Test', surname: 'User' }
  })

  await expect(
    client.user.update({
      id: newFieldAgent.id,
      role: TestUserRole.enum.COMMUNITY_LEADER
    })
  ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))
})

test('Allows changing user\s role to one within one of the scopes', async () => {
  const { user, seed } = await setupTestCase()
  const client = createTestClient(user, [
    encodeScope({
      type: 'user.edit',
      options: {
        role: [TestUserRole.enum.FIELD_AGENT]
      }
    }),
    encodeScope({
      type: 'user.edit',
      options: {
        role: [
          TestUserRole.enum.FIELD_AGENT,
          TestUserRole.enum.COMMUNITY_LEADER
        ]
      }
    }),
    encodeScope({
      type: 'user.edit',
      options: {
        role: [
          TestUserRole.enum.COMMUNITY_LEADER,
          TestUserRole.enum.NATIONAL_REGISTRAR
        ]
      }
    })
  ])

  const newFieldAgent = await seed.user({
    primaryOfficeId: user.primaryOfficeId,
    role: TestUserRole.enum.FIELD_AGENT,
    name: { firstname: 'Test', surname: 'User' }
  })

  await expect(
    client.user.update({
      id: newFieldAgent.id,
      role: TestUserRole.enum.COMMUNITY_LEADER
    })
  ).resolves.toBeDefined()
})

test("Prevents changing user's role to one not allowed within scope's jurisdiction", async () => {
  // 1. Setup test fixture with a known set of users, administrative areas and locations.
  const { users, locations } = await setupHierarchyWithUsers()
  const seed = seeder()

  const provinceAOffice = locations.find(
    (loc) => loc.name === 'Province A CRVS Office'
  )
  // 1. Create user in province A office.

  if (!provinceAOffice) {
    throw new Error('Test setup failed: ProvinceA Office not found')
  }

  const provinceAUser = users.find(
    (u) => u.primaryOfficeId === provinceAOffice.id
  )

  if (!provinceAUser) {
    throw new Error('Test setup failed: User for ProvinceA Office not found')
  }

  const provinceAFieldAgent = await seed.user({
    primaryOfficeId: provinceAOffice.id,
    role: TestUserRole.enum.FIELD_AGENT,
    name: { firstname: 'provinceA', surname: 'Field' }
  })

  // 2. Create users with different roles under the same administrative area.
  const villageAOffice = locations.find(
    (loc) => loc.name === 'Village A CRVS Office'
  )

  if (!villageAOffice) {
    throw new Error('Test setup failed: Village A Office not found')
  }

  // 3. Create country level user.
  const countryLevelOffice = locations.find(
    (loc) => loc.name === 'Country-level CRVS Office'
  )

  if (!countryLevelOffice) {
    throw new Error('Test setup failed: Country-Level Office not found')
  }

  const countryLevelUser = await seed.user({
    role: TestUserRole.enum.FIELD_AGENT,
    name: { firstname: 'Jane', surname: 'Doe' },
    primaryOfficeId: countryLevelOffice.id
  })

  const villageAFieldAgent = await seed.user({
    role: TestUserRole.enum.FIELD_AGENT,
    name: { firstname: 'John', surname: 'Doe' },
    primaryOfficeId: villageAOffice.id
  })

  const villageASocialWorker = await seed.user({
    role: TestUserRole.enum.SOCIAL_WORKER,
    name: { firstname: 'Jonny2', surname: 'Doe' },
    primaryOfficeId: provinceAOffice.id
  })

  const client = createTestClient(provinceAUser, [
    encodeScope({
      type: 'user.edit',
      options: {
        accessLevel: 'all',
        role: [TestUserRole.enum.FIELD_AGENT]
      }
    }),
    encodeScope({
      type: 'user.edit',
      options: {
        accessLevel: 'administrativeArea',
        role: [
          TestUserRole.enum.FIELD_AGENT,
          TestUserRole.enum.COMMUNITY_LEADER
        ]
      }
    }),
    encodeScope({
      type: 'user.edit',
      options: {
        accessLevel: 'location',
        role: [
          TestUserRole.enum.FIELD_AGENT,
          TestUserRole.enum.NATIONAL_REGISTRAR
        ]
      }
    })
  ])

  // 4. User at the same location can be changed to roles within all scopes.
  await expect(
    client.user.update({
      id: provinceAFieldAgent.id,
      role: TestUserRole.enum.COMMUNITY_LEADER
    })
  ).resolves.toBeDefined()

  await expect(
    client.user.update({
      id: provinceAFieldAgent.id,
      role: TestUserRole.enum.FIELD_AGENT
    })
  ).resolves.toBeDefined()

  await expect(
    client.user.update({
      id: provinceAFieldAgent.id,
      role: TestUserRole.enum.NATIONAL_REGISTRAR
    })
  ).resolves.toBeDefined()

  // 4. Field agent under the administrative area can be changed to roles within administrative area scopes
  await expect(
    client.user.update({
      id: villageAFieldAgent.id,
      role: TestUserRole.enum.COMMUNITY_LEADER
    })
  ).resolves.toBeDefined()

  await expect(
    client.user.update({
      id: villageAFieldAgent.id,
      role: TestUserRole.enum.FIELD_AGENT
    })
  ).resolves.toBeDefined()

  await expect(
    client.user.update({
      id: villageAFieldAgent.id,
      role: TestUserRole.enum.NATIONAL_REGISTRAR
    })
  ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))

  // 5. Social worker under the same administrative area can't be changed at all.
  await expect(
    client.user.update({
      id: villageASocialWorker.id,
      role: TestUserRole.enum.COMMUNITY_LEADER
    })
  ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))

  await expect(
    client.user.update({
      id: villageASocialWorker.id,
      role: TestUserRole.enum.FIELD_AGENT
    })
  ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))

  await expect(
    client.user.update({
      id: villageASocialWorker.id,
      role: TestUserRole.enum.NATIONAL_REGISTRAR
    })
  ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))

  // 6. Country level user role can't be changed but other details can be updated.
  await expect(
    client.user.update({
      id: countryLevelUser.id,
      role: TestUserRole.enum.COMMUNITY_LEADER
    })
  ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))

  await expect(
    client.user.update({
      id: countryLevelUser.id,
      role: TestUserRole.enum.NATIONAL_REGISTRAR
    })
  ).rejects.toMatchObject(new TRPCError({ code: 'FORBIDDEN' }))

  await expect(
    client.user.update({
      id: countryLevelUser.id,
      role: TestUserRole.enum.FIELD_AGENT
    })
  ).resolves.toBeDefined()
})

test('Persists all update-endpoint fields to database', async () => {
  const { user } = await setupTestCase()
  const client = createTestClient(user, [USER_EDIT_SCOPE])
  const eventsDb = getClient()

  const updated = await client.user.update({
    id: user.id,
    name: { firstname: 'Updated', surname: 'User' },
    role: user.role,
    primaryOfficeId: user.primaryOfficeId,
    mobile: '01922345678',
    email: 'all-fields-update@opencrvs.org',
    fullHonorificName: 'Prof. Updated User',
    device: 'Samsung Galaxy S24',
    data: { updatedKey: 'updatedValue' },
    signature: {
      originalFilename: 'updated-sig.png',
      path: `users/${user.id}/updated-sig.png`,
      type: 'image/png'
    }
  })

  expect(updated).toMatchObject({
    id: user.id,
    name: { firstname: 'Updated', surname: 'User' },
    role: user.role,
    primaryOfficeId: user.primaryOfficeId,
    mobile: '01922345678',
    email: 'all-fields-update@opencrvs.org',
    fullHonorificName: 'Prof. Updated User',
    device: 'Samsung Galaxy S24',
    data: { updatedKey: 'updatedValue' },
    signature: `users/${user.id}/updated-sig.png`
  })

  const dbUser = await eventsDb
    .selectFrom('users')
    .selectAll()
    .where('id', '=', user.id)
    .executeTakeFirstOrThrow()

  expect(dbUser).toMatchObject({
    firstname: 'Updated',
    surname: 'User',
    role: user.role,
    officeId: user.primaryOfficeId,
    mobile: '01922345678',
    email: 'all-fields-update@opencrvs.org',
    fullHonorificName: 'Prof. Updated User',
    device: 'Samsung Galaxy S24',
    data: { updatedKey: 'updatedValue' },
    signaturePath: `users/${user.id}/updated-sig.png`
  })
})

test('clears all drafts when primaryOfficeId changes via user.update', async () => {
  const { user, generator, locations } = await setupTestCase()
  const adminClient = createTestClient(user, [USER_EDIT_SCOPE])
  const draftClient = createTestClient(user)

  const event = await draftClient.event.create(generator.event.create())
  await draftClient.event.draft.create({
    eventId: event.id,
    type: 'DECLARE',
    status: 'Accepted',
    transactionId: 'test-transaction-id'
  })

  expect(await draftClient.event.draft.list()).toHaveLength(1)

  await adminClient.user.update({
    ...generateUpdateInput(user),
    primaryOfficeId: locations[1].id
  })

  expect(await draftClient.event.draft.list()).toHaveLength(0)
})

test('clears all drafts when role changes via user.update', async () => {
  const { user, generator } = await setupTestCase()
  const adminClient = createTestClient(user, [USER_EDIT_SCOPE])
  const draftClient = createTestClient(user)

  const event = await draftClient.event.create(generator.event.create())
  await draftClient.event.draft.create({
    eventId: event.id,
    type: 'DECLARE',
    status: 'Accepted',
    transactionId: 'test-transaction-id'
  })

  expect(await draftClient.event.draft.list()).toHaveLength(1)

  await adminClient.user.update({
    ...generateUpdateInput(user),
    role: 'some-other-role'
  })

  expect(await draftClient.event.draft.list()).toHaveLength(0)
})

test('preserves drafts when neither primaryOfficeId nor role changes via user.update', async () => {
  const { user, generator } = await setupTestCase()
  const adminClient = createTestClient(user, [USER_EDIT_SCOPE])
  const draftClient = createTestClient(user)

  const event = await draftClient.event.create(generator.event.create())
  await draftClient.event.draft.create({
    eventId: event.id,
    type: 'DECLARE',
    status: 'Accepted',
    transactionId: 'test-transaction-id'
  })

  expect(await draftClient.event.draft.list()).toHaveLength(1)

  await adminClient.user.update(generateUpdateInput(user))

  expect(await draftClient.event.draft.list()).toHaveLength(1)
})

describe('Signature path', () => {
  async function updateSignature(makePath: (userId: string) => string) {
    const { user } = await setupTestCase()
    const client = createTestClient(user, [USER_EDIT_SCOPE])
    const path = makePath(user.id)

    return {
      path,
      result: client.user.update({
        id: user.id,
        signature: { originalFilename: 'sig.png', path, type: 'image/png' }
      })
    }
  }

  test("accepts a file under the user's own path", async () => {
    const { path, result } = await updateSignature(
      (id) => `users/${id}/${getUUID()}.png`
    )

    await expect(result).resolves.toMatchObject({ signature: path })
  })

  test.each([
    ['a pre-2.0 key', () => `${getUUID()}.png`],
    [
      'a temporary-id upload from user creation',
      () => `users/tmp-${getUUID()}/${getUUID()}.png`
    ]
  ])('accepts the signature the user already has: %s', async (_, makePath) => {
    const { user } = await setupTestCase()
    const current = makePath()
    await updateUserById(user.id, { signaturePath: current })
    const client = createTestClient(user, [USER_EDIT_SCOPE])

    await expect(
      client.user.update({
        id: user.id,
        signature: {
          originalFilename: 'sig.png',
          path: current,
          type: 'image/png'
        }
      })
    ).resolves.toMatchObject({ signature: current })
  })

  test.each([
    ['a record attachment', () => `events/${getUUID()}/${getUUID()}.png`],
    ["another user's file", () => `users/${getUUID()}/${getUUID()}.png`],
    ['a bare key', () => `${getUUID()}.png`],
    [
      'a different temporary-id upload',
      () => `users/tmp-${getUUID()}/${getUUID()}.png`
    ]
  ])('rejects %s', async (_, makePath) => {
    const { result } = await updateSignature(makePath)

    await expect(result).rejects.toMatchObject(
      new TRPCError({
        code: 'BAD_REQUEST',
        message: "Signature must be a file under the user's own users/ path"
      })
    )
  })
})
