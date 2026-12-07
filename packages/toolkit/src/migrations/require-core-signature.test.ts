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
import path from 'path'
import { Project } from 'ts-morph'
import { describe, expect, it } from 'vitest'
import {
  findRemovedImports,
  markTokenReads,
  registerCoreRequestAuth,
  removeServiceTokenChecks,
  setCoreAuthOnRoutes
} from './require-core-signature'

const TODO =
  "// TODO(OpenCRVS 2.2, https://github.com/opencrvs/opencrvs-core/issues/14240): Core signs its requests and sends no token. On a route with auth: 'core', request.auth.credentials holds only the key ID of core. To call core, get a token with getCoreApiToken() from src/api/core-api-token.ts, and give the scopes that the call needs to the 'Country config' integration."

function sourceFileOf(source: string) {
  const project = new Project({ useInMemoryFileSystem: true })
  // location() gives the path relative to the working directory
  return project.createSourceFile(path.join(process.cwd(), 'index.ts'), source)
}

function run<T>(
  source: string,
  change: (sourceFile: ReturnType<typeof sourceFileOf>) => T
) {
  const sourceFile = sourceFileOf(source)
  const result = change(sourceFile)
  return { result, text: sourceFile.getFullText() }
}

describe('setCoreAuthOnRoutes', () => {
  it('sets core auth on the routes that core calls, and only on them', () => {
    const { result, text } = run(
      `
server.route({
  method: 'GET',
  path: '/config/application',
  handler: applicationConfigHandler,
  options: {
    auth: false,
    tags: ['api']
  }
})
server.route({
  method: 'GET',
  path: '/certificates',
  handler: certificateHandler,
  options: {
    tags: ['api']
  }
})
server.route({
  method: 'POST',
  path: \`/trigger/events/\${Event.Birth}/actions/\${ActionType.REGISTER}\`,
  handler: onRegisterHandler
})
server.route({
  method: 'GET',
  path: '/certificates/{id}',
  handler: certificateHandler,
  options: { tags: ['api'] }
})
server.route({
  method: 'POST',
  path: '/reindex',
  handler: reindexHandler,
  options: { auth: false }
})
server.route({
  method: 'GET',
  path: '/ping',
  handler: pingHandler,
  options: { auth: false }
})
`,
      setCoreAuthOnRoutes
    )

    expect(result).toEqual({ routes: 4, warnings: [] })
    expect(text).toContain(`path: '/config/application',
  handler: applicationConfigHandler,
  options: {
    auth: 'core',
    tags: ['api']
  }`)
    expect(text).toContain(`path: '/certificates',
  handler: certificateHandler,
  options: {
    auth: 'core',
    tags: ['api']
  }`)
    expect(text).toContain(`handler: onRegisterHandler,
  options: { auth: 'core' }
})`)
    expect(text).toContain(`path: '/certificates/{id}',
  handler: certificateHandler,
  options: { tags: ['api'] }`)
    expect(text).toContain(`path: '/reindex',
  handler: reindexHandler,
  options: { auth: 'core' }`)
    expect(text).toContain(`path: '/ping',
  handler: pingHandler,
  options: { auth: false }`)
  })

  it('sets core auth on the routes in a list of routes', () => {
    const { result, text } = run(
      `
export default function getUserNotificationRoutes() {
  return [
    {
      method: 'POST',
      path: '/trigger/user/2fa',
      handler: makeNotificationHandler('2fa'),
      options: { tags: ['api'], description: '2fa' }
    }
  ]
}
`,
      setCoreAuthOnRoutes
    )

    expect(result.routes).toBe(1)
    expect(text).toContain(
      `options: { auth: 'core', tags: ['api'], description: '2fa' }`
    )
  })

  it('keeps an auth object and reports the route', () => {
    const source = `
server.route({
  method: 'GET',
  path: '/config/users',
  handler: usersHandler,
  options: { auth: { strategy: 'jwt', scope: ['user.read'] } }
})
`
    const { result, text } = run(source, setCoreAuthOnRoutes)

    expect(result).toEqual({
      routes: 0,
      warnings: [
        "index.ts:2 Core signs its requests to /config/users, but its auth is auth: { strategy: 'jwt', scope: ['user.read'] }. Set auth: 'core' on the route yourself."
      ]
    })
    expect(text).toBe(source)
  })

  it('reports a route whose path the codemod cannot read', () => {
    const source = `
server.route({
  method: 'GET',
  path: \`\${CONFIG_PREFIX}/roles\`,
  handler: rolesHandler
})
server.route({ method: 'GET', path: PING_PATH, handler: pingHandler })
`
    const { result, text } = run(source, setCoreAuthOnRoutes)

    expect(result).toEqual({
      routes: 0,
      warnings: [
        "index.ts:2 The codemod cannot read the path of the route. If core calls the route, set auth: 'core' on it yourself."
      ]
    })
    expect(text).toBe(source)
  })

  it('replaces the name of another strategy', () => {
    const { result, text } = run(
      `
server.route({
  method: 'GET',
  path: '/config/roles',
  handler: rolesHandler,
  options: { auth: 'jwt', tags: ['api'] }
})
`,
      setCoreAuthOnRoutes
    )

    expect(result).toEqual({ routes: 1, warnings: [] })
    expect(text).toContain(`options: { auth: 'core', tags: ['api'] }`)
  })

  it('reports a route whose options are not an object literal', () => {
    const source = `
server.route({
  method: 'GET',
  path: '/config/roles',
  handler: rolesHandler,
  options: sharedOptions
})
`
    const { result, text } = run(source, setCoreAuthOnRoutes)

    expect(result).toEqual({
      routes: 0,
      warnings: [
        "index.ts:2 Core signs its requests to /config/roles, but its options are not an object literal. Set auth: 'core' on the route yourself."
      ]
    })
    expect(text).toBe(source)
  })

  it('is idempotent', () => {
    const { text } = run(
      `
server.route({
  method: 'GET',
  path: '/trigger/telemetry',
  handler: telemetryHandler
})
`,
      setCoreAuthOnRoutes
    )

    expect(run(text, setCoreAuthOnRoutes)).toEqual({
      result: { routes: 0, warnings: [] },
      text
    })
  })
})

describe('registerCoreRequestAuth', () => {
  const server = `import { AUTH_URL, DEFAULT_TIMEOUT } from '@countryconfig/constants'

export async function createServer() {
  const server = new Hapi.Server({})

  await server.register(getPlugins())

  server.auth.strategy('jwt', 'jwt', {})
  server.auth.default('jwt')
}
`

  it('registers the plugin after the other plugins', () => {
    const { result, text } = run(server, registerCoreRequestAuth)

    expect(result).toEqual({ status: 'registered' })
    expect(text).toContain(`  await server.register(getPlugins())
  await server.register({
    plugin: coreRequestAuth,
    options: { jwksUrl: new URL('/.well-known/jwks.json', AUTH_URL).toString() }
  })
`)
    expect(text).toContain(
      `import { coreRequestAuth } from '@opencrvs/toolkit/request-signing'`
    )
  })

  it('imports AUTH_URL when the file does not have it', () => {
    const { text } = run(
      `import { DEFAULT_TIMEOUT } from '@countryconfig/constants'

export async function createServer() {
  const server = new Hapi.Server({})

  await server.register(getPlugins())

  server.auth.strategy('jwt', 'jwt', {})
}
`,
      registerCoreRequestAuth
    )

    expect(text).toContain(
      `import { DEFAULT_TIMEOUT, AUTH_URL } from '@countryconfig/constants'`
    )
  })

  it('reports the auth strategy when no register call comes before it', () => {
    const { result } = run(
      `export async function createServer() {
  const server = new Hapi.Server({})

  server.auth.strategy('jwt', 'jwt', {})
}
`,
      registerCoreRequestAuth
    )

    expect(result).toEqual({ status: 'failed', location: 'index.ts:4' })
  })

  it('leaves a file that does not set an auth strategy', () => {
    const source = `await server.register(getPlugins())\n`

    expect(run(source, registerCoreRequestAuth)).toEqual({
      result: { status: 'none' },
      text: source
    })
  })

  it('is idempotent', () => {
    const { text } = run(server, registerCoreRequestAuth)

    expect(run(text, registerCoreRequestAuth)).toEqual({
      result: { status: 'present' },
      text
    })
  })
})

describe('removeServiceTokenChecks', () => {
  it('removes the onPostAuth extension of the template', () => {
    const { result, text } = run(
      `import { isServiceToken } from '@opencrvs/toolkit/authentication'

async function createServer() {
  server.route(getUserNotificationRoutes())

  /*
   * Core uses a special 'service token' to prove the request originated from core.
   */
  server.ext('onPostAuth', (request, h) => {
    if (!isServiceToken(request.auth.credentials)) {
      return h.response({ error: 'forbidden' }).code(403).takeover()
    }
    return h.continue
  })

  server.ext('onPostHandler', async (request, h) => h.continue)
}
`,
      removeServiceTokenChecks
    )

    expect(result).toBe(1)
    expect(text).toBe(`async function createServer() {
  server.route(getUserNotificationRoutes())

  server.ext('onPostHandler', async (request, h) => h.continue)
}
`)
  })

  it('removes the extension of the 2.1 template, which checks only action confirmations', () => {
    const { result, text } = run(
      `import { isServiceToken } from '@opencrvs/toolkit/authentication'

server.ext('onPostAuth', (request, h) => {
  const isActionConfirmationRequest =
    request.method === 'post' &&
    /^\\/trigger\\/events\\/[^/]+\\/actions\\/[^/]+$/.test(request.route.path)

  if (isActionConfirmationRequest && !isServiceToken(request.auth.credentials)) {
    return h.response({ error: 'forbidden' }).code(403).takeover()
  }

  return h.continue
})

server.ext('onPostHandler', async (request, h) => h.continue)
`,
      removeServiceTokenChecks
    )

    expect(result).toBe(1)
    expect(text)
      .toBe(`server.ext('onPostHandler', async (request, h) => h.continue)
`)
  })

  it('keeps the other logic of an onPostAuth extension and removes only the check', () => {
    const { result, text } = run(
      `import { isServiceToken } from '@opencrvs/toolkit/authentication'

server.ext('onPostAuth', (request, h) => {
  if (!isServiceToken(request.auth.credentials)) {
    return h.response({ error: 'forbidden' }).code(403).takeover()
  }
  logger.info(request.path)
  return h.continue
})
`,
      removeServiceTokenChecks
    )

    expect(result).toBe(1)
    expect(text).toBe(`server.ext('onPostAuth', (request, h) => {
  logger.info(request.path)
  return h.continue
})
`)
  })

  it('removes the check of the telemetry handler and keeps the other imports', () => {
    const { result, text } = run(
      `import { isServiceToken, getUserId } from '@opencrvs/toolkit/authentication'

export async function telemetryHandler(request: Request, h: ResponseToolkit) {
  // Only accept core's service token
  if (!isServiceToken(request.auth.credentials)) {
    return h.response({ error: 'forbidden' }).code(403)
  }

  if (!env.TELEMETRY_ENABLED) {
    return h.response({ status: 'skipped' }).code(200)
  }
}
`,
      removeServiceTokenChecks
    )

    expect(result).toBe(1)
    expect(text)
      .toBe(`import { getUserId } from '@opencrvs/toolkit/authentication'

export async function telemetryHandler(request: Request, h: ResponseToolkit) {
  if (!env.TELEMETRY_ENABLED) {
    return h.response({ status: 'skipped' }).code(200)
  }
}
`)
  })

  it('reports the removed exports that the file uses through a namespace import', () => {
    expect(
      findRemovedImports(
        sourceFileOf(`import * as authentication from '@opencrvs/toolkit/authentication'

const fromCore = authentication.isServiceToken(credentials)
const userId = authentication.getUserId(credentials)
`)
      )
    ).toEqual([
      { name: 'isServiceToken', location: 'index.ts:1', uses: ['index.ts:3'] }
    ])
  })

  it('removes the check of an aliased import', () => {
    const { result, text } = run(
      `import { isServiceToken as fromCore } from '@opencrvs/toolkit/authentication'

export async function telemetryHandler(request, h) {
  if (!fromCore(request.auth.credentials)) {
    return h.response().code(403)
  }
  return h.response().code(200)
}
`,
      removeServiceTokenChecks
    )

    expect(result).toBe(1)
    expect(text).toBe(`export async function telemetryHandler(request, h) {
  return h.response().code(200)
}
`)
  })

  it('keeps other uses and the import, and reports the import and the uses', () => {
    const source = `import { isServiceToken, SERVICE_USER_ID } from '@opencrvs/toolkit/authentication'

const fromCore = isServiceToken(credentials)
const isCore = userId === SERVICE_USER_ID
`
    const { result, text } = run(source, removeServiceTokenChecks)

    expect(result).toBe(0)
    expect(text).toBe(source)
    expect(findRemovedImports(sourceFileOf(text))).toEqual([
      { name: 'isServiceToken', location: 'index.ts:1', uses: ['index.ts:3'] },
      { name: 'SERVICE_USER_ID', location: 'index.ts:1', uses: ['index.ts:4'] }
    ])
  })
})

describe('markTokenReads', () => {
  it('adds a TODO comment above each statement that reads the token', () => {
    const { result, text } = run(
      `export async function onRegisterHandler(request, h) {
  const token = request.auth.artifacts.token as string
  const apiClient = createClient(url, req.headers.authorization)
  return h.response().code(200)
}
`,
      markTokenReads
    )

    expect(result).toEqual(['index.ts:3', 'index.ts:5'])
    expect(text).toBe(`export async function onRegisterHandler(request, h) {
  ${TODO}
  const token = request.auth.artifacts.token as string
  ${TODO}
  const apiClient = createClient(url, req.headers.authorization)
  return h.response().code(200)
}
`)
  })

  it('leaves the system ready handler, which gets the bootstrap token of events', () => {
    const source = `export async function systemReadyHandler(request, h) {
  const bearerToken = request.headers.authorization
}
`

    expect(run(source, markTokenReads)).toEqual({
      result: [],
      text: source
    })
  })

  it('leaves the handlers of the routes that users call', () => {
    const source = `server.route({
  method: 'GET',
  path: '/credentials',
  handler: async (request, h) => {
    const client = createClient(url, request.headers.authorization)
  }
})
server.route({ method: 'GET', path: '/offer', handler: offerHandler })

async function offerHandler(request, h) {
  const token = request.auth.artifacts.token
}
`

    expect(run(source, markTokenReads)).toEqual({
      result: [],
      text: source
    })
  })

  it('marks a handler that a route of core and a route of users share', () => {
    const { result } = run(
      `server.route({ method: 'GET', path: '/certificates', handler: certificateHandler })
server.route({ method: 'GET', path: '/certificates/{id}', handler: certificateHandler })

function certificateHandler(request, h) {
  const token = request.auth.artifacts.token
}
`,
      markTokenReads
    )

    expect(result).toEqual(['index.ts:6'])
  })

  it('leaves the inline handler of the system ready route', () => {
    const source = `server.route({
  method: 'GET',
  path: '/trigger/system/ready',
  handler: (request, h) => systemReady(request.headers.authorization)
})
`

    expect(run(source, markTokenReads).result).toEqual([])
  })

  it('is idempotent', () => {
    const { text } = run(
      `const credentials = request.auth.credentials\n`,
      markTokenReads
    )

    expect(run(text, markTokenReads).text).toBe(text)
  })
})
