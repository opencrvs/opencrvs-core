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
import { describe, expect, it, vi } from 'vitest'
import { Project } from 'ts-morph'
import { markNotifyScopeConflicts, notifiedEvents } from './notify-role-scopes'

function roles(source: string) {
  const project = new Project({ useInMemoryFileSystem: true })
  return project.createSourceFile('/src/roles.ts', source)
}

describe('notify role scopes', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)

  it('reads the events that the roles notify', () => {
    expect(
      notifiedEvents([
        roles(`export const roles = [
  { id: 'A', scopes: [{ type: 'record.notify', options: { event: ['birth'] } }] },
  { id: 'B', scopes: [{ type: 'record.notify', options: { event: ['death', 'birth'] } }] }
]`)
      ])
    ).toEqual(['birth', 'death'])

    expect(
      notifiedEvents([
        roles(
          `export const roles = [{ id: 'A', scopes: [{ type: 'record.notify' }] }]`
        )
      ])
    ).toBe('all')
  })

  it('marks a notify scope that overlaps a declare scope, and an edit scope that can match DECLARED records of a notified event, once', () => {
    const sourceFile = roles(`export const roles = [
  {
    id: 'COMMUNITY_LEADER',
    scopes: defineScopes([
      { type: 'record.notify' },
      { type: 'record.declare' },
      { type: 'record.edit', options: { placeOfEvent: 'administrativeArea' } }
    ])
  },
  {
    id: 'HOSPITAL_CLERK',
    scopes: defineScopes([
      { type: 'record.notify', options: { event: ['birth'] } },
      { type: 'record.declare', options: { event: ['death'] } },
      { type: 'record.edit', options: { status: ['NOTIFIED'] } }
    ])
  }
]
`)

    expect(markNotifyScopeConflicts(sourceFile)).toBe(2)
    expect(markNotifyScopeConflicts(sourceFile)).toBe(0)
    expect(sourceFile.getFullText()).toBe(`export const roles = [
  {
    id: 'COMMUNITY_LEADER',
    scopes: defineScopes([
      // TODO(OpenCRVS 2.2, https://github.com/opencrvs/opencrvs-core/issues/13981): This role also holds record.declare for all events. A role can notify or declare an event, not both, or the events service does not start. Remove record.notify or record.declare for these events.
      { type: 'record.notify' },
      { type: 'record.declare' },
      // TODO(OpenCRVS 2.2, https://github.com/opencrvs/opencrvs-core/issues/13981): This role holds record.notify for all events, so this record.edit must not match DECLARED records of these events, or the events service does not start. Limit it to status NOTIFIED, or leave out these events.
      { type: 'record.edit', options: { placeOfEvent: 'administrativeArea' } }
    ])
  },
  {
    id: 'HOSPITAL_CLERK',
    scopes: defineScopes([
      { type: 'record.notify', options: { event: ['birth'] } },
      { type: 'record.declare', options: { event: ['death'] } },
      { type: 'record.edit', options: { status: ['NOTIFIED'] } }
    ])
  }
]
`)
  })
})
