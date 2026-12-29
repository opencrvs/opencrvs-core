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
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler
} from 'kysely'
import { describe, it, expect } from 'vitest'
import { importEvents, sortAdministrativeAreasByParentFirst } from './analytics'
import { informantNotificationTestData } from '../api/notification/testData'
import { AdministrativeArea } from '@opencrvs/toolkit/events'

function area(id: string, parentId: string | null): AdministrativeArea {
  return {
    id: id as AdministrativeArea['id'],
    name: id,
    parentId: parentId as AdministrativeArea['parentId'],
    validUntil: null
  }
}

describe('sortAdministrativeAreasByParentFirst', () => {
  it('returns an empty array unchanged', () => {
    expect(sortAdministrativeAreasByParentFirst([])).toEqual([])
  })

  it('returns a single root area unchanged', () => {
    const root = area('country', null)
    expect(sortAdministrativeAreasByParentFirst([root])).toEqual([root])
  })

  it('places parent before child when given in reverse order', () => {
    const child = area('district', 'state')
    const parent = area('state', null)
    const result = sortAdministrativeAreasByParentFirst([child, parent])
    expect(result.map((a) => a.id)).toEqual(['state', 'district'])
  })

  it('handles a 3-level chain given in reverse order', () => {
    const level3 = area('village', 'district')
    const level2 = area('district', 'state')
    const level1 = area('state', null)
    const result = sortAdministrativeAreasByParentFirst([
      level3,
      level2,
      level1
    ])
    expect(result.map((a) => a.id)).toEqual(['state', 'district', 'village'])
  })

  it('handles multiple independent trees', () => {
    const childA = area('districtA', 'stateA')
    const rootA = area('stateA', null)
    const childB = area('districtB', 'stateB')
    const rootB = area('stateB', null)
    const result = sortAdministrativeAreasByParentFirst([
      childA,
      childB,
      rootB,
      rootA
    ])
    const names = result.map((a) => a.name)
    expect(names.indexOf('stateA')).toBeLessThan(names.indexOf('districtA'))
    expect(names.indexOf('stateB')).toBeLessThan(names.indexOf('districtB'))
  })

  it('handles a parent that is not in the input (external parent reference)', () => {
    // parent is not in the array — child should still appear
    const child = area('district', 'unknown-parent')
    const result = sortAdministrativeAreasByParentFirst([child])
    expect(result.map((a) => a.id)).toEqual(['district'])
  })

  it('does not duplicate areas', () => {
    const child = area('district', 'state')
    const parent = area('state', null)
    const result = sortAdministrativeAreasByParentFirst([parent, child, parent])
    expect(result).toHaveLength(2)
    expect(result.map((a) => a.id)).toEqual(['state', 'district'])
  })
})

describe('importEvents', () => {
  it('does not write a record whose event type is not in analytics', async () => {
    const [{ eventDocument }] = informantNotificationTestData
    // A transaction that throws on any use, so the test fails if a record reaches the database.
    const transaction = new Proxy(
      {},
      {
        get: () => {
          throw new Error('The record must not reach the analytics database')
        }
      }
    )

    await expect(
      importEvents(
        [{ ...eventDocument, type: 'not-in-analytics' }],
        transaction as never
      )
    ).resolves.toBeUndefined()
  })

  it('turns off sequential scans before it deletes the old actions, so the delete uses the index', async () => {
    const [{ eventDocument }] = informantNotificationTestData
    const queries: string[] = []
    const transaction = new Kysely<any>({
      dialect: {
        createAdapter: () => new PostgresAdapter(),
        createDriver: () => new DummyDriver(),
        createIntrospector: (db) => new PostgresIntrospector(db),
        createQueryCompiler: () => new PostgresQueryCompiler()
      },
      log: ({ query }) => queries.push(query.sql)
    })

    await importEvents([eventDocument], transaction)

    expect(queries[0]).toBe('SET LOCAL enable_seqscan = off')
    expect(queries[1]).toMatch(/^delete from "analytics"."event_actions"/)
  })
})
