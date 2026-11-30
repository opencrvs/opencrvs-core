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

import { readFileSync } from 'fs'
import { generateKeyPairSync } from 'crypto'
import { join } from 'path'
import {
  createTRPCClient,
  httpBatchLink,
  HTTPHeaders,
  httpLink
} from '@trpc/client'
import * as jwt from 'jsonwebtoken'
import {
  ActionStatus,
  ActionType,
  encodeScope,
  getTokenPayload,
  getUUID,
  jsonTransformer,
  TENNIS_CLUB_MEMBERSHIP,
  TestUserRole,
  TokenUserType
} from '@opencrvs/commons'
import { AppRouter } from './router'
import { server } from './server'
import { createTestToken, setupTestCase } from './tests/utils'
import { InternalRouter } from './router/internalRouter'
/**
 * Server-level integration tests.
 *
 * These verify startup, transport-level auth, and upstream error handling.
 * They do NOT mock the tRPC context — for route-level logic, see event.create.test.ts.
 */

let serverInstance: ReturnType<typeof server>
let url: string

let appClient: ReturnType<typeof createTRPCClient<AppRouter>>
let internalServiceClient: ReturnType<typeof createTRPCClient<InternalRouter>>
const cert = readFileSync(join(process.cwd(), 'src/tests/cert.key'))

function forgeUnsignedToken(payload: object) {
  const header = Buffer.from(
    JSON.stringify({ alg: 'none', typ: 'JWT' })
  ).toString('base64url')
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')

  return `${header}.${body}.`
}

function createValidAppToken(payload: Record<string, unknown> = {}) {
  return jwt.sign(
    {
      scope: [
        encodeScope({
          type: 'record.create',
          options: { event: [TENNIS_CLUB_MEMBERSHIP] }
        })
      ],
      userType: TokenUserType.enum.user,
      role: TestUserRole.enum.LOCAL_REGISTRAR,
      ...payload
    },
    cert,
    {
      subject: '69179374-0447-4545-4545-454545454547',
      algorithm: 'RS256',
      expiresIn: '1h',
      audience: 'opencrvs:events-user',
      issuer: 'opencrvs:auth-service'
    }
  )
}

beforeAll(() => {
  serverInstance = server()
  const listener = serverInstance.listen(0, () => {
    const address = listener.address()
    const port = typeof address === 'object' && address?.port
    url = `http://localhost:${port}`

    appClient = createTRPCClient<AppRouter>({
      links: [
        httpBatchLink({
          url,
          transformer: jsonTransformer,
          headers({ opList }) {
            const ctxHeaders = opList[0].context.headers
            if (ctxHeaders && typeof ctxHeaders === 'object') {
              return ctxHeaders as HTTPHeaders
            }
            return {}
          }
        })
      ]
    })
    internalServiceClient = createTRPCClient<InternalRouter>({
      links: [
        httpLink({
          url: `${url}/internal`,
          transformer: jsonTransformer,
          headers({ op }) {
            const ctxHeaders = op.context.headers
            if (ctxHeaders && typeof ctxHeaders === 'object') {
              return ctxHeaders as HTTPHeaders
            }
            return {}
          }
        })
      ]
    })
  })
})

afterAll(() => serverInstance.close())

// ─── helpers ────────────────────────────────────────────────────────────────

async function createEvent(token: string) {
  return appClient.event.create.mutate(
    { transactionId: getUUID(), type: TENNIS_CLUB_MEMBERSHIP },
    { context: { headers: { authorization: token } } }
  )
}

// ─── server lifecycle ────────────────────────────────────────────────────────

test('starts up and correctly deserializes a valid upstream response', async () => {
  const { user } = await setupTestCase()
  const tokenWithCreateScope = createTestToken({
    userId: user.id,
    scopes: [encodeScope({ type: 'record.create' })],
    userType: TokenUserType.enum.user,
    role: user.role
  })

  const response = await createEvent(tokenWithCreateScope)
  expect(response.actions).toHaveLength(2)
  const [action] = response.actions
  expect(action.type).toBe(ActionType.CREATE)
  expect(action.createdBy).toBe(user.id)
  expect(action.createdAtLocation).toBe(user.primaryOfficeId)
  expect(action.status).toBe(ActionStatus.Accepted)
})

test('continues accepting requests after a failed one', async () => {
  const { user, generator } = await setupTestCase()

  const tokenWithoutScope = createTestToken({
    userId: user.id,
    scopes: [],
    userType: TokenUserType.enum.user,
    role: user.role
  })

  await expect(
    appClient.event.create.mutate(generator.event.create(), {
      context: { headers: { authorization: tokenWithoutScope } }
    })
  ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } })

  const tokenWithScope = createTestToken({
    userId: user.id,
    scopes: [encodeScope({ type: 'record.create' })],
    userType: TokenUserType.enum.user,
    role: user.role
  })

  await expect(
    appClient.event.create.mutate(generator.event.create(), {
      context: { headers: { authorization: tokenWithScope } }
    })
  ).resolves.toBeDefined()
})

// ─── auth failures ───────────────────────────────────────────────────────────

test('rejects requests with no authorization header', async () => {
  await expect(
    appClient.event.create.mutate(
      { transactionId: getUUID(), type: TENNIS_CLUB_MEMBERSHIP },
      { context: { headers: {} } }
    )
  ).rejects.toMatchObject({
    message: 'Authorization token is missing',
    data: { code: 'UNAUTHORIZED' }
  })
})

test('rejects requests with a malformed token', async () => {
  await expect(createEvent('bad-token')).rejects.toMatchObject({
    data: { code: 'UNAUTHORIZED' }
  })
})

test('rejects requests where token lacks required scope', async () => {
  const { user } = await setupTestCase()

  const tokenWithoutScope = createTestToken({
    userId: user.id,
    scopes: [],
    userType: TokenUserType.enum.user,
    role: user.role
  })

  await expect(
    appClient.event.create.mutate(
      { transactionId: getUUID(), type: TENNIS_CLUB_MEMBERSHIP },
      { context: { headers: { authorization: tokenWithoutScope } } }
    )
  ).rejects.toMatchObject({ data: { code: 'FORBIDDEN' } })
})

test('Throws with unsigned forged token', async () => {
  expect(serverInstance).toBeDefined()
  expect(url).toBeDefined()

  const payload = getTokenPayload(createValidAppToken())
  const forgedToken = forgeUnsignedToken(payload)

  await expect(createEvent(forgedToken)).rejects.toMatchObject({
    data: { code: 'UNAUTHORIZED' }
  })
})

test('UNAUTHORIZED error is thrown when internal request is made without token', async () => {
  expect(serverInstance).toBeDefined()
  expect(url).toBeDefined()

  await expect(
    internalServiceClient.user.getById.query(getUUID())
  ).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } })
})

test('UNAUTHORIZED error is thrown when request is made with valid APP token', async () => {
  expect(serverInstance).toBeDefined()
  expect(url).toBeDefined()

  await expect(
    internalServiceClient.user.getById.query(getUUID(), {
      context: {
        headers: {
          authorization: `Bearer ${createValidAppToken()}`
        }
      }
    })
  ).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } })
})

test('UNAUTHORIZED error is thrown when internal request is made with token is not signed by the correct issuer', async () => {
  expect(serverInstance).toBeDefined()
  expect(url).toBeDefined()

  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const wrongPrivateKey = privateKey.export({ type: 'pkcs8', format: 'pem' })

  const forgedInternalServiceToken = jwt.sign({}, wrongPrivateKey, {
    subject: 'opencrvs:auth-service',
    algorithm: 'RS256',
    expiresIn: '1h',
    audience: ['opencrvs:events-user'],
    issuer: 'opencrvs:auth-service'
  })

  await expect(
    internalServiceClient.user.getById.query(getUUID(), {
      context: {
        headers: {
          authorization: `Bearer ${forgedInternalServiceToken}`
        }
      }
    })
  ).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } })
})

test('API response is returned when internal request is made with valid token', async () => {
  expect(serverInstance).toBeDefined()
  expect(url).toBeDefined()

  const { user } = await setupTestCase()

  const internalServiceToken = jwt.sign({}, cert, {
    subject: 'opencrvs:auth-service',
    algorithm: 'RS256',
    expiresIn: '1h',
    audience: ['opencrvs:events-user'],
    issuer: 'opencrvs:auth-service'
  })

  const response = await internalServiceClient.user.getById.query(user.id, {
    context: {
      headers: {
        authorization: `Bearer ${internalServiceToken}`
      }
    }
  })

  expect(response).toEqual({
    id: user.id,
    role: user.role,
    status: user.status
  })
})

test('UNAUTHORIZED error is thrown when internal request is made with token is not signed with matching key', async () => {
  expect(serverInstance).toBeDefined()
  expect(url).toBeDefined()
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const wrongPrivateKey = privateKey.export({ type: 'pkcs8', format: 'pem' })
  const forgedInternalServiceToken = jwt.sign({}, wrongPrivateKey, {
    subject: 'opencrvs:auth-service',
    algorithm: 'RS256',
    expiresIn: '1h',
    audience: ['opencrvs:events-user'],
    issuer: 'opencrvs:auth-service'
  })
  await expect(
    internalServiceClient.user.getById.query(getUUID(), {
      context: {
        headers: {
          authorization: `Bearer ${forgedInternalServiceToken}`
        }
      }
    })
  ).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } })
})
// ─── configuration ───────────────────────────────────────────────────────────

test('config.application rejects requests with no authorization header', async () => {
  await expect(
    appClient.config.application.query(undefined, { context: { headers: {} } })
  ).rejects.toMatchObject({ data: { code: 'UNAUTHORIZED' } })
})

test('config.application answers requests with a valid token', async () => {
  const { user } = await setupTestCase()
  const token = createTestToken({
    userId: user.id,
    scopes: [],
    userType: TokenUserType.enum.user,
    role: user.role
  })

  await expect(
    appClient.config.application.query(undefined, {
      context: { headers: { authorization: token } }
    })
  ).resolves.toHaveProperty('APPLICATION_NAME')
})

test('config.publicApplication answers requests with no authorization header', async () => {
  await expect(
    appClient.config.publicApplication.query(undefined, {
      context: { headers: {} }
    })
  ).resolves.toHaveProperty('APPLICATION_NAME')
})

// ─── superjson clients ───────────────────────────────────────────────────────

describe('requests from clients that use superjson', () => {
  const undefinedInput = encodeURIComponent(
    JSON.stringify({ json: null, meta: { values: ['undefined'] } })
  )

  test('a plain request gets a plain response', async () => {
    const res = await fetch(`${url}/config.publicApplication`)
    const body = (await res.json()) as { result: { data: object } }

    expect(body.result.data).toHaveProperty('APPLICATION_NAME')
    expect(body.result.data).not.toHaveProperty('json')
  })

  test('a GET request with superjson input gets a superjson response', async () => {
    const res = await fetch(
      `${url}/config.publicApplication?input=${undefinedInput}`
    )
    const body = (await res.json()) as { result: { data: { json: object } } }

    expect(res.status).toBe(200)
    expect(body.result.data.json).toHaveProperty('APPLICATION_NAME')
  })

  test('a batch request with superjson input gets superjson responses', async () => {
    const input = encodeURIComponent(
      JSON.stringify({
        0: { json: null, meta: { values: ['undefined'] } },
        1: { json: null, meta: { values: ['undefined'] } }
      })
    )
    const res = await fetch(
      `${url}/config.publicApplication,config.publicApplication?batch=1&input=${input}`
    )
    const body = (await res.json()) as { result: { data: { json: object } } }[]

    expect(body).toHaveLength(2)
    expect(body[0].result.data.json).toHaveProperty('APPLICATION_NAME')
    expect(body[1].result.data.json).toHaveProperty('APPLICATION_NAME')
  })

  test('a mutation with superjson input gets a superjson response', async () => {
    const { user } = await setupTestCase()
    const token = createTestToken({
      userId: user.id,
      scopes: [
        encodeScope({
          type: 'record.create',
          options: { event: [TENNIS_CLUB_MEMBERSHIP] }
        })
      ],
      userType: TokenUserType.enum.user,
      role: user.role
    })

    const res = await fetch(`${url}/event.create`, {
      method: 'POST',
      headers: { authorization: token, 'content-type': 'application/json' },
      // superjson sends an undefined value as null, and lists it in meta.values.
      body: JSON.stringify({
        json: {
          transactionId: getUUID(),
          type: TENNIS_CLUB_MEMBERSHIP,
          configVersionId: null
        },
        meta: { values: { configVersionId: ['undefined'] } }
      })
    })
    const body = (await res.json()) as { result: { data: { json: object } } }

    expect(res.status).toBe(200)
    expect(body.result.data.json).toMatchObject({
      type: TENNIS_CLUB_MEMBERSHIP
    })
  })

  test('an error for a request with superjson input is a superjson response', async () => {
    const res = await fetch(`${url}/event.create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        json: { transactionId: getUUID(), type: TENNIS_CLUB_MEMBERSHIP }
      })
    })
    const body = (await res.json()) as { error: { json: object } }

    expect(res.status).toBe(401)
    expect(body.error.json).toMatchObject({
      message: 'Authorization token is missing',
      data: { code: 'UNAUTHORIZED' }
    })
  })

  test('an error for a plain request is a plain response', async () => {
    const res = await fetch(`${url}/event.create`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        transactionId: getUUID(),
        type: TENNIS_CLUB_MEMBERSHIP
      })
    })
    const body = (await res.json()) as { error: object }

    expect(res.status).toBe(401)
    expect(body.error).toMatchObject({
      message: 'Authorization token is missing',
      data: { code: 'UNAUTHORIZED' }
    })
  })
})

// ─── upstream failures ───────────────────────────────────────────────────────

describe('upstream error handling', () => {
  beforeAll(() => {
    // server is unreachable, e.g. due to network issues or the upstream service being down
    serverInstance.close()
  })
  test('propagates a TRPC error returned by the upstream service', async () => {
    await expect(
      createEvent(
        createTestToken({
          userId: getUUID(),
          scopes: [encodeScope({ type: 'record.create' })],
          userType: TokenUserType.enum.user,
          role: TestUserRole.enum.LOCAL_REGISTRAR
        })
      )
    ).rejects.toMatchObject({ message: 'fetch failed' })
  })
})
