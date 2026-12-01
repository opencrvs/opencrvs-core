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
import { env } from '@gateway/environment'
import fetch from '@gateway/fetch'
import { Request, ResponseToolkit, ServerRoute } from '@hapi/hapi'
import { logger } from '@opencrvs/commons'
import {
  unwrapSuperjsonInput,
  wrapSuperjsonResponse
} from '@gateway/v2-events/event-config/superjson'

/** Headers that belong to the connection to the gateway, not to the request. */
const CONNECTION_HEADERS = [
  'host',
  'content-length',
  'connection',
  'transfer-encoding'
]

interface SuperjsonRequest {
  search: string
  body?: string | Buffer
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * Finds the requests of clients that use the superjson format, and converts
 * them to plain JSON.
 *
 * @returns `undefined` if the request is plain JSON.
 */
function readSuperjsonRequest(req: Request): SuperjsonRequest | undefined {
  const contentType = req.raw.req.headers['content-type'] ?? ''
  const searchParams = new URLSearchParams(req.url.search)
  const isBatch = searchParams.get('batch') === '1'

  // A multipart upload has no input to unwrap. Earlier versions sent the
  // result as `{ result: { data: { json: path } } }`, so existing integrations
  // read the path from `json`.
  if (
    req.method === 'post' &&
    req.params.path === 'attachments' &&
    contentType.startsWith('multipart/form-data') &&
    Buffer.isBuffer(req.payload)
  ) {
    return { search: req.url.search, body: req.payload }
  }

  if (req.method === 'get') {
    const input = searchParams.get('input')
    const unwrapped =
      input === null
        ? undefined
        : unwrapSuperjsonInput(parseJson(input), isBatch)
    if (!unwrapped) {
      return undefined
    }
    if (unwrapped.input === undefined) {
      searchParams.delete('input')
    } else {
      searchParams.set('input', JSON.stringify(unwrapped.input))
    }
    return { search: `?${searchParams.toString()}` }
  }

  if (
    req.method === 'post' &&
    contentType.startsWith('application/json') &&
    Buffer.isBuffer(req.payload)
  ) {
    const unwrapped = unwrapSuperjsonInput(
      parseJson(req.payload.toString()),
      isBatch
    )
    if (!unwrapped) {
      return undefined
    }
    return {
      search: req.url.search,
      body:
        unwrapped.input === undefined
          ? undefined
          : JSON.stringify(unwrapped.input)
    }
  }

  return undefined
}

async function proxySuperjsonRequest(
  req: Request,
  h: ResponseToolkit,
  uri: URL,
  { search, body }: SuperjsonRequest
) {
  const headers = Object.entries(req.raw.req.headers).flatMap(
    ([name, value]) =>
      CONNECTION_HEADERS.includes(name) || value === undefined
        ? []
        : [value].flat().map((item) => [name, item])
  )
  const response = await fetch(uri.toString() + search, {
    method: req.method.toUpperCase(),
    headers,
    body
  })
  const text = await response.text()
  const contentType = response.headers.get('content-type') ?? ''
  const json = contentType.startsWith('application/json')
    ? parseJson(text)
    : undefined

  return h
    .response(
      json === undefined ? text : JSON.stringify(wrapSuperjsonResponse(json))
    )
    .code(response.status)
    .type(contentType || 'text/plain')
}

export const trpcProxy = [
  {
    method: '*',
    path: '/events/{path*}',
    handler: async (req, h) => {
      logger.info(`Proxying request to ${req.params.path}`)

      // Prevent open redirect / SSRF attacks by ensuring the proxied URL is within env.EVENTS_URL
      const uri = new URL(env.EVENTS_URL)
      uri.pathname = req.params.path

      const superjsonRequest = readSuperjsonRequest(req)
      if (superjsonRequest) {
        return proxySuperjsonRequest(req, h, uri, superjsonRequest)
      }

      return h.proxy({
        uri: uri.toString() + req.url.search,
        passThrough: true
      })
    },
    options: {
      payload: {
        output: 'data',
        parse: false
      }
    }
  }
] satisfies Array<ServerRoute>
