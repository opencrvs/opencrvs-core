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
import * as Hapi from '@hapi/hapi'
import * as fetchAny from 'jest-fetch-mock'
import { env } from '@gateway/environment'
import { trpcProxy } from '@gateway/v2-events/event-config/routes'

const [{ handler }] = trpcProxy

const proxy = (path: string, search = '') => {
  const h = { proxy: jest.fn() }
  void handler.call(
    null,
    {
      method: 'get',
      headers: {},
      raw: { req: { headers: {} } },
      params: { path },
      url: { search }
    } as never,
    h as never
  )
  return new URL(h.proxy.mock.calls[0][0].uri)
}

describe('events proxy', () => {
  it('forwards the path to the events service', () => {
    expect(proxy('event.get', '?batch=1').toString()).toBe(
      `${env.EVENTS_URL}event.get?batch=1`
    )
  })

  // https://github.com/opencrvs/opencrvs-core/issues/13587
  it.each([
    'http:/\\/httpbin.org/headers',
    'http://evil.example/x',
    '//evil.example/x',
    '\\\\evil.example/x',
    'https://user:pass@evil.example/x',
    '../../../x'
  ])('never leaves the events service host: %s', (path) => {
    expect(proxy(path).host).toBe(new URL(env.EVENTS_URL).host)
  })
})

describe('events proxy for clients that use superjson', () => {
  const fetch = fetchAny as fetchAny.FetchMock
  let server: Hapi.Server

  beforeEach(async () => {
    fetch.resetMocks()
    server = Hapi.server()
    server.decorate(
      'toolkit',
      'proxy',
      function (this: Hapi.ResponseToolkit, options: { uri: string }) {
        return this.response({ proxied: options.uri })
      }
    )
    server.route(trpcProxy)
    await server.initialize()
  })

  function mockEventsResponse(body: unknown, status = 200) {
    fetch.mockResponseOnce(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' }
    })
  }

  function forwardedRequest() {
    const [url, init] = fetch.mock.calls[0]
    return { url, init }
  }

  it('proxies a plain JSON request to the events service unchanged', async () => {
    const res = await server.inject({
      method: 'POST',
      url: '/events/event.get?batch=1',
      payload: { 0: { eventId: 'event-1' } }
    })

    expect(res.result).toEqual({
      proxied: `${env.EVENTS_URL}event.get?batch=1`
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('proxies a plain JSON GET request to the events service unchanged', async () => {
    const search = `?input=${encodeURIComponent(JSON.stringify({ id: '1' }))}`
    const res = await server.inject({
      method: 'GET',
      url: `/events/event.get${search}`
    })

    expect(res.result).toEqual({
      proxied: `${env.EVENTS_URL}event.get${search}`
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('unwraps a batch request and wraps each item of the response', async () => {
    mockEventsResponse([
      { result: { data: { id: 'event-1' } } },
      { error: { message: 'Not found', code: -32004 } }
    ])

    const res = await server.inject({
      method: 'POST',
      url: '/events/event.get,event.get?batch=1',
      headers: { authorization: 'Bearer token' },
      payload: {
        0: {
          json: { eventId: 'event-1', transactionId: null },
          meta: { values: { transactionId: ['undefined'] } }
        },
        1: { json: { eventId: 'event-2' } }
      }
    })

    const { url, init } = forwardedRequest()
    expect(url).toBe(`${env.EVENTS_URL}event.get,event.get?batch=1`)
    expect(init?.method).toBe('POST')
    expect(init?.headers).toContainEqual(['authorization', 'Bearer token'])
    expect(JSON.parse(String(init?.body))).toStrictEqual({
      0: { eventId: 'event-1' },
      1: { eventId: 'event-2' }
    })

    expect(res.statusCode).toBe(200)
    expect(JSON.parse(res.payload)).toStrictEqual([
      { result: { data: { json: { id: 'event-1' } } } },
      { error: { json: { message: 'Not found', code: -32004 } } }
    ])
  })

  it('wraps the error of a request and keeps its status code', async () => {
    const error = {
      message: 'Authorization token is missing',
      code: -32001,
      data: { code: 'UNAUTHORIZED', httpStatus: 401, path: 'event.create' }
    }
    mockEventsResponse({ error }, 401)

    const res = await server.inject({
      method: 'POST',
      url: '/events/event.create',
      payload: { json: { transactionId: 'tx-1', type: 'birth' } }
    })

    expect(JSON.parse(String(forwardedRequest().init?.body))).toStrictEqual({
      transactionId: 'tx-1',
      type: 'birth'
    })
    expect(res.statusCode).toBe(401)
    expect(JSON.parse(res.payload)).toStrictEqual({ error: { json: error } })
  })

  it('unwraps the input of a GET request', async () => {
    mockEventsResponse({ result: { data: { id: 'event-1' } } })
    const input = { json: { eventId: 'event-1' } }

    const res = await server.inject({
      method: 'GET',
      url: `/events/event.get?input=${encodeURIComponent(JSON.stringify(input))}`
    })

    const url = new URL(String(forwardedRequest().url))
    expect(url.pathname).toBe(new URL(`${env.EVENTS_URL}event.get`).pathname)
    expect(JSON.parse(url.searchParams.get('input') ?? '')).toStrictEqual({
      eventId: 'event-1'
    })
    expect(JSON.parse(res.payload)).toStrictEqual({
      result: { data: { json: { id: 'event-1' } } }
    })
  })

  it('sends no input when the input is undefined, and encodes an undefined result', async () => {
    mockEventsResponse({ result: {} })
    const input = { json: null, meta: { values: ['undefined'] } }

    const res = await server.inject({
      method: 'GET',
      url: `/events/config.publicApplication?input=${encodeURIComponent(JSON.stringify(input))}`
    })

    const url = new URL(String(forwardedRequest().url))
    expect(url.searchParams.has('input')).toBe(false)
    expect(JSON.parse(res.payload)).toStrictEqual({
      result: { data: { json: null, meta: { values: ['undefined'] } } }
    })
  })

  it('keeps the earlier response format of attachment uploads', async () => {
    mockEventsResponse({ result: { data: 'event-1/file.png' } })
    const boundary = 'boundary'
    const payload = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="transactionId"',
      '',
      'tx-1',
      `--${boundary}--`,
      ''
    ].join('\r\n')

    const res = await server.inject({
      method: 'POST',
      url: '/events/attachments',
      headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload
    })

    const { url, init } = forwardedRequest()
    expect(url).toBe(`${env.EVENTS_URL}attachments`)
    expect(String(init?.body)).toBe(payload)
    expect(JSON.parse(res.payload)).toStrictEqual({
      result: { data: { json: 'event-1/file.png' } }
    })
  })
})
