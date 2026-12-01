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
import { unwrapSuperjsonInput } from '@gateway/v2-events/event-config/superjson'

describe('unwrapSuperjsonInput', () => {
  it('does not change plain JSON input', () => {
    expect(unwrapSuperjsonInput({ id: '1' }, false)).toBeUndefined()
    expect(unwrapSuperjsonInput({ json: 1, other: 2 }, false)).toBeUndefined()
    expect(unwrapSuperjsonInput({ 0: { id: '1' } }, true)).toBeUndefined()
    expect(unwrapSuperjsonInput([{ json: 1 }], true)).toBeUndefined()
  })

  it('restores undefined values that superjson sent as null', () => {
    expect(
      unwrapSuperjsonInput(
        { json: null, meta: { values: ['undefined'] } },
        false
      )
    ).toStrictEqual({ input: undefined })

    expect(
      unwrapSuperjsonInput(
        {
          json: { a: { b: null, c: [1, null] }, 'd.e': null, f: null },
          meta: {
            values: {
              'a.b': ['undefined'],
              'a.c.1': ['undefined'],
              'd\\.e': ['undefined']
            }
          }
        },
        false
      )
    ).toStrictEqual({ input: { a: { c: [1, undefined] }, f: null } })
  })

  it('ignores paths that are not own properties of the input', () => {
    const hasOwnProperty = Object.prototype.hasOwnProperty

    unwrapSuperjsonInput(
      {
        json: {},
        meta: { values: { '__proto__.hasOwnProperty': ['undefined'] } }
      },
      false
    )

    expect(Object.prototype.hasOwnProperty).toBe(hasOwnProperty)
  })
})
