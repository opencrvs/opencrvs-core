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

/**
 * Reads the `record.notify`, `record.declare` and `record.edit` scopes of the
 * roles in a country config, written as `{ type, options }` objects in the
 * `scopes` of a role.
 *
 * As of v2.2 the events service does not start when a role notifies an event
 * and also declares it, or can edit its DECLARED records. The scopes are not
 * changed: which one a role keeps is for the country to decide, so a TODO
 * comment marks each conflict. The rules are the ones in
 * `packages/commons/src/users/roleValidations.ts`.
 */

import { Node, ObjectLiteralExpression, SourceFile, SyntaxKind } from 'ts-morph'
import {
  applyTextEdits,
  findProperty,
  indentationOf,
  insertAt,
  location,
  TextEdit
} from './utils'

const NOTIFY_SCOPE = 'record.notify'
const DECLARE_SCOPE = 'record.declare'
const EDIT_SCOPE = 'record.edit'

const TODO_PREFIX =
  'TODO(OpenCRVS 2.2, https://github.com/opencrvs/opencrvs-core/issues/13981):'

/** Event ids, or `'all'` when a scope does not limit the events. */
export type EventIds = string[] | 'all'

interface RoleScope {
  literal: ObjectLiteralExpression
  type: string
  events: EventIds
  /** The scope has no `status` option, or its statuses include DECLARED. */
  matchesDeclared: boolean
}

/** The string literal values of the array, or undefined when it has others. */
function stringValues(node: Node | undefined) {
  if (!Node.isArrayLiteralExpression(node)) {
    return undefined
  }

  const values = node
    .getElements()
    .map((element) => element.getType().getLiteralValue())

  return values.every((value) => typeof value === 'string')
    ? (values as string[])
    : undefined
}

function optionValues(
  options: ObjectLiteralExpression | undefined,
  name: string
) {
  const option = options && findProperty(options, name)

  return Node.isPropertyAssignment(option)
    ? (stringValues(option.getInitializer()) ?? null)
    : undefined
}

/**
 * Reads a scope literal. Returns undefined for other scopes, and null for a
 * scope whose options cannot be read.
 */
function readScope(
  literal: ObjectLiteralExpression
): RoleScope | null | undefined {
  const typeProperty = findProperty(literal, 'type')
  const type = Node.isPropertyAssignment(typeProperty)
    ? typeProperty.getInitializerOrThrow().getType().getLiteralValue()
    : undefined

  if (type !== NOTIFY_SCOPE && type !== DECLARE_SCOPE && type !== EDIT_SCOPE) {
    return undefined
  }

  const optionsProperty = findProperty(literal, 'options')
  const initializer = Node.isPropertyAssignment(optionsProperty)
    ? optionsProperty.getInitializer()
    : undefined
  const options = Node.isObjectLiteralExpression(initializer)
    ? initializer
    : undefined

  if (optionsProperty && !options) {
    return null
  }

  const events = optionValues(options, 'event')
  const statuses = optionValues(options, 'status')

  if (events === null || statuses === null) {
    return null
  }

  return {
    literal,
    type,
    events: events ?? 'all',
    matchesDeclared: !statuses || statuses.includes('DECLARED')
  }
}

/** The scopes of each role in the file, by the role's object literal. */
function readRoles(sourceFile: SourceFile) {
  const roles = new Map<ObjectLiteralExpression, RoleScope[]>()

  for (const literal of sourceFile.getDescendantsOfKind(
    SyntaxKind.ObjectLiteralExpression
  )) {
    const role = literal
      .getAncestors()
      .find(
        (ancestor): ancestor is ObjectLiteralExpression =>
          Node.isObjectLiteralExpression(ancestor) &&
          Boolean(findProperty(ancestor, 'scopes'))
      )
    const scope = role && readScope(literal)

    if (scope === null) {
      console.warn(
        `  ⚠️  [${location(literal)}] Could not read the options of this scope. Check by hand that the role does not hold ${NOTIFY_SCOPE} together with ${DECLARE_SCOPE}, or with a ${EDIT_SCOPE} that can match DECLARED records, for the same event.`
      )
    }

    if (role && scope) {
      roles.set(role, [...(roles.get(role) ?? []), scope])
    }
  }

  return roles
}

function union(scopes: RoleScope[]): EventIds {
  return scopes.some(({ events }) => events === 'all')
    ? 'all'
    : [...new Set(scopes.flatMap(({ events }) => events as string[]))]
}

function overlap(a: EventIds, b: EventIds): EventIds {
  if (a === 'all') {
    return b
  }

  return b === 'all' ? a : a.filter((id) => b.includes(id))
}

function isEmpty(events: EventIds) {
  return events !== 'all' && events.length === 0
}

function describeEvents(events: EventIds) {
  return events === 'all' ? 'all events' : events.join(', ')
}

/** The events that a role in the files holds `record.notify` for. */
export function notifiedEvents(sourceFiles: SourceFile[]): EventIds {
  return union(
    sourceFiles.flatMap((sourceFile) =>
      [...readRoles(sourceFile).values()]
        .flat()
        .filter(({ type }) => type === NOTIFY_SCOPE)
    )
  )
}

/**
 * Adds a TODO comment above each scope that makes a role invalid in v2.2:
 * a `record.notify` for an event that the role also declares, and a
 * `record.edit` that can match DECLARED records of an event that the role
 * notifies.
 *
 * @returns the number of comments added.
 */
export function markNotifyScopeConflicts(sourceFile: SourceFile): number {
  const text = sourceFile.getFullText()
  const todos: Array<{ literal: ObjectLiteralExpression; todo: string }> = []

  for (const scopes of readRoles(sourceFile).values()) {
    const ofType = (type: string) =>
      scopes.filter((scope) => scope.type === type)
    const notified = union(ofType(NOTIFY_SCOPE))
    const declared = union(ofType(DECLARE_SCOPE))

    for (const notify of ofType(NOTIFY_SCOPE)) {
      const events = overlap(notify.events, declared)

      if (!isEmpty(events)) {
        todos.push({
          literal: notify.literal,
          todo: `${TODO_PREFIX} This role also holds ${DECLARE_SCOPE} for ${describeEvents(events)}. A role can notify or declare an event, not both, or the events service does not start. Remove ${NOTIFY_SCOPE} or ${DECLARE_SCOPE} for these events.`
        })
      }
    }

    for (const edit of ofType(EDIT_SCOPE)) {
      const events = edit.matchesDeclared ? overlap(edit.events, notified) : []

      if (!isEmpty(events)) {
        todos.push({
          literal: edit.literal,
          todo: `${TODO_PREFIX} This role holds ${NOTIFY_SCOPE} for ${describeEvents(events)}, so this ${EDIT_SCOPE} must not match DECLARED records of these events, or the events service does not start. Limit it to status NOTIFIED, or leave out these events.`
        })
      }
    }
  }

  const edits: TextEdit[] = todos.flatMap(({ literal, todo }) => {
    const lineStart = text.lastIndexOf('\n', literal.getStart() - 1) + 1
    const previousLine = text.slice(
      text.lastIndexOf('\n', lineStart - 2) + 1,
      lineStart
    )

    if (previousLine.includes(todo)) {
      return []
    }

    console.warn(`  ⚠️  [${location(literal)}] ${todo}`)

    return [insertAt(lineStart, `${indentationOf(literal)}// ${todo}\n`)]
  })

  if (edits.length > 0) {
    applyTextEdits(sourceFile, edits)
  }

  return edits.length
}
