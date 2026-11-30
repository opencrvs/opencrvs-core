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
import {
  runWithRequestFormat,
  superjsonCompatibleTransformer
} from './superjson-compatibility'

const { input, output } = superjsonCompatibleTransformer

describe('superjsonCompatibleTransformer', () => {
  test('passes plain input and output through unchanged', () => {
    runWithRequestFormat(() => {
      expect(input.deserialize({ id: '1' })).toEqual({ id: '1' })
      expect(output.serialize({ id: '1' })).toEqual({ id: '1' })
    })
  })

  test('unwraps superjson input and wraps the output of the same request', () => {
    runWithRequestFormat(() => {
      expect(input.deserialize({ json: { id: '1' } })).toEqual({ id: '1' })
      expect(output.serialize({ id: '2' })).toEqual({ json: { id: '2' } })
    })
  })

  test('does not wrap the output of other requests', async () => {
    await Promise.all([
      runWithRequestFormat(async () => {
        input.deserialize({ json: 'a' })
        await new Promise((resolve) => setTimeout(resolve, 10))
        expect(output.serialize('a')).toEqual({ json: 'a' })
      }),
      runWithRequestFormat(async () => {
        input.deserialize('b')
        await new Promise((resolve) => setTimeout(resolve, 10))
        expect(output.serialize('b')).toEqual('b')
      })
    ])
  })

  test('wraps the output when the request format is superjson', () => {
    runWithRequestFormat(() => {
      expect(output.serialize('path')).toEqual({ json: 'path' })
    }, true)
  })

  test('restores undefined values that superjson sent as null', () => {
    expect(
      input.deserialize({ json: null, meta: { values: ['undefined'] } })
    ).toBeUndefined()

    expect(
      input.deserialize({
        json: {
          a: { b: null, c: [1, null] },
          'd.e': null,
          f: null
        },
        meta: {
          values: {
            'a.b': ['undefined'],
            'a.c.1': ['undefined'],
            'd\\.e': ['undefined']
          }
        }
      })
    ).toStrictEqual({ a: { c: [1, undefined] }, f: null })
  })

  test('ignores paths that are not own properties of the input', () => {
    const hasOwnProperty = Object.prototype.hasOwnProperty

    input.deserialize({
      json: {},
      meta: { values: { '__proto__.hasOwnProperty': ['undefined'] } }
    })

    expect(Object.prototype.hasOwnProperty).toBe(hasOwnProperty)
  })
})
