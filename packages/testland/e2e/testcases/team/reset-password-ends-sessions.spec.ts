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
import { expect, test } from '@playwright/test'
import { createClient } from '@opencrvs/toolkit/api'
import { faker } from '@faker-js/faker'
import { AUTH_URL, CREDENTIALS, GATEWAY_HOST } from '@e2e/support/constants'
import { getToken, NEW_USER_PASSWORD } from '@e2e/support/helpers'
import { getIdByName, getLocations } from '@e2e/support/birth/helpers'

const TEMPORARY_PASSWORD = 'test'

/**
 * A pending user gets the tokens from `/authenticate` directly, without the
 * 2FA step, so `getAuthTokens` cannot log in as one.
 */
async function logInAsPendingUser(username: string) {
  const response = await fetch(`${AUTH_URL}/authenticate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: TEMPORARY_PASSWORD })
  })
  const body = await response.json()
  expect(body.status).toBe('pending')
  return {
    token: body.token as string,
    refreshToken: body.refreshToken as string
  }
}

async function refresh(refreshToken: string) {
  return fetch(`${AUTH_URL}/refreshToken`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: refreshToken })
  })
}

function activation(userId: string) {
  return {
    userId,
    password: NEW_USER_PASSWORD,
    securityQNAs: [
      { questionKey: 'HOME_TOWN', answer: 'Chittagong' },
      { questionKey: 'FIRST_SCHOOL', answer: 'Quanza' },
      { questionKey: 'FAVORITE_COLOR', answer: 'Blue' }
    ]
  }
}

test('Resetting the password ends the sessions that started before it', async () => {
  const name = {
    firstname: faker.person.firstName(),
    surname: faker.person.lastName()
  }
  const username = `${name.firstname[0]}.${name.surname}`.toLowerCase()

  const adminToken = await getToken(CREDENTIALS.NATIONAL_SYSTEM_ADMIN)
  const admin = createClient(GATEWAY_HOST + '/events', `Bearer ${adminToken}`)

  let userId = ''
  let session = { token: '', refreshToken: '' }

  await test.step('Create a new user through API', async () => {
    const offices = await getLocations('CRVS_OFFICE', adminToken)

    const user = await admin.user.create.mutate({
      name,
      role: 'COMMUNITY_LEADER',
      primaryOfficeId: getIdByName(offices, 'Quanza Village Office'),
      mobile: `07${faker.string.numeric(8)}`,
      email: faker.internet.email(),
      fullHonorificName: `${name.firstname} ${name.surname}`,
      device: 'web',
      data: {}
    })
    userId = user.id
  })

  await test.step('The user logs in with the temporary password', async () => {
    session = await logInAsPendingUser(username)
    expect(session.refreshToken).toBeDefined()
  })

  // These two checks show that the session works before the reset. So the
  // refusals after the reset come from the reset, not from a broken session.
  await test.step('Before the reset, the session can refresh and activate the account', async () => {
    const response = await refresh(session.refreshToken)
    expect(response.status).toBe(200)
    session.refreshToken = (await response.json()).refreshToken

    const client = createClient(
      GATEWAY_HOST + '/events',
      `Bearer ${session.token}`
    )
    await client.user.activate.mutate(activation(userId))
  })

  await test.step('An admin resets the password', async () => {
    await admin.user.sendResetPasswordInvite.mutate(userId)
  })

  await test.step('The session from before the reset cannot refresh', async () => {
    const response = await refresh(session.refreshToken)
    expect(response.status).toBe(401)
  })

  await test.step('The session from before the reset cannot activate the account', async () => {
    const client = createClient(
      GATEWAY_HOST + '/events',
      `Bearer ${session.token}`
    )
    await expect(
      client.user.activate.mutate(activation(userId))
    ).rejects.toThrow('The session started before the last password change')
  })
})
