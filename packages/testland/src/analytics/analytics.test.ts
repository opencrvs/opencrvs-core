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
import {
  ActionDocument,
  ActionStatus,
  ActionType,
  AdministrativeArea,
  EventDocument,
  UUID
} from '@opencrvs/toolkit/events'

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

  /** Runs `importEvents` with no database, and returns the queries that it makes. */
  async function getImportQueries(event: EventDocument) {
    const queries: Array<{ sql: string; parameters: readonly unknown[] }> = []
    const transaction = new Kysely<any>({
      dialect: {
        createAdapter: () => new PostgresAdapter(),
        createDriver: () => new DummyDriver(),
        createIntrospector: (db) => new PostgresIntrospector(db),
        createQueryCompiler: () => new PostgresQueryCompiler()
      },
      log: ({ query }) => queries.push(query)
    })

    await importEvents([event], transaction)

    return queries
  }

  it('turns off sequential scans before it deletes the old actions, so the delete uses the index', async () => {
    const [{ eventDocument }] = informantNotificationTestData

    const queries = await getImportQueries(eventDocument)

    expect(queries[0].sql).toBe('SET LOCAL enable_seqscan = off')
    expect(queries[1].sql).toMatch(/^delete from "analytics"."event_actions"/)
  })

  it('does not write read, assign and unassign actions', async () => {
    const [{ eventDocument }] = informantNotificationTestData
    const createAction = eventDocument.actions.find(
      ({ type }) => type === ActionType.CREATE
    )
    if (!createAction) {
      throw new Error('The test record has no create action.')
    }
    const skippedActions = [
      ActionType.READ,
      ActionType.ASSIGN,
      ActionType.UNASSIGN
    ].map(
      (type) =>
        ({
          ...createAction,
          id: `id-of-${type}`,
          type,
          assignedTo: 'user-id'
        }) as unknown as ActionDocument
    )

    const queries = await getImportQueries({
      ...eventDocument,
      actions: [createAction, ...skippedActions]
    })

    const insert = queries.find(({ sql }) => sql.startsWith('insert'))
    expect(insert?.parameters).toContain(createAction.id)
    for (const { id } of skippedActions) {
      expect(insert?.parameters).not.toContain(id)
    }
  })

  it('writes the office of the registrar when a system user accepts the registration', async () => {
    const { eventDocument } = informantNotificationTestData.find(
      ({ actionType }) => actionType === ActionType.REGISTER
    )!
    const requested = eventDocument.actions.find(
      ({ type }) => type === ActionType.REGISTER
    )!
    const event = {
      ...eventDocument,
      actions: [
        ...eventDocument.actions,
        {
          ...requested,
          id: '7d0d3c3b-3b1c-4a53-9d0e-0d3a5c2b6f11' as UUID,
          status: ActionStatus.Accepted,
          createdAt: '2025-08-20T04:00:00.000Z',
          createdBy: 'mosip-api',
          createdByUserType: 'system',
          createdAtLocation: undefined,
          originalActionId: requested.id
        }
      ]
    } as EventDocument

    const written: Record<string, unknown>[] = []
    const query = {
      where: () => query,
      values: (rows: Record<string, unknown>[]) => {
        written.push(...rows)
        return query
      },
      onConflict: () => query,
      execute: async () => []
    }

    await importEvents([event], {
      deleteFrom: () => query,
      insertInto: () => query,
      // Runs the raw SQL query that comes before the delete.
      getExecutor: () => ({
        transformQuery: (node: unknown) => node,
        compileQuery: () => ({}),
        executeQuery: async () => ({ rows: [] })
      })
    } as never)

    expect(
      written.find(({ actionType }) => actionType === ActionType.REGISTER)
    ).toMatchObject({
      createdByUserType: 'system',
      createdAtLocation: requested.createdAtLocation
    })
  })
})
