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

import { applicationConfig } from '@countryconfig/api/application/application-config'
import { logger } from '@countryconfig/logger'
import {
  ActionConfig,
  ActionDocument,
  ActionStatus,
  ActionType,
  AdministrativeArea,
  EventConfig,
  EventDocument,
  EventState,
  getActionAnnotationFields,
  getCurrentEventState,
  getDeclarationFields,
  Location,
  resolveEventConfig
} from '@opencrvs/toolkit/events'

import { ExpressionBuilder, Kysely, sql } from 'kysely'
import { chunk, pickBy } from 'lodash'
import { getClient } from './postgres'
import { getStatistics } from '@countryconfig/utils'
import { eventConfigs } from '@countryconfig/events'
import { precalculateBirthEvent } from '@countryconfig/analytics/analytics-precalculations'
import { Event } from '@countryconfig/events/utils/types'

/**
 * You can exclude events from analytics by setting 'analytics' property to 'false' in the event config.
 */
const analyticsEventConfigs = eventConfigs
  .map(resolveEventConfig)
  .filter((event) => event.analytics === true)

function findEventConfig(eventType: string) {
  return analyticsEventConfigs.find((event) => event.id === eventType)
}

function getEventConfig(eventType: string) {
  const config = findEventConfig(eventType)

  if (!config) {
    throw new Error(`Unsupported event type: ${eventType}`)
  }

  return config
}

/** The ids of the analytics fields of each config, collected once per config. */
const analyticsFieldIdsByEventConfig = new WeakMap<EventConfig, Set<string>>()

function getAnalyticsFieldIds(eventConfig: EventConfig) {
  let fieldIds = analyticsFieldIdsByEventConfig.get(eventConfig)
  if (!fieldIds) {
    fieldIds = new Set(
      getDeclarationFields(eventConfig)
        .filter((field) => field.analytics === true)
        .map((field) => field.id)
    )
    analyticsFieldIdsByEventConfig.set(eventConfig, fieldIds)
  }
  return fieldIds
}

/**
 * Only analytics fields (`analytics: true`) must be included in `declaration`
 */
function pickDeclarationAnalyticsFields(
  declaration: EventState,
  eventConfig: EventConfig
) {
  const fieldIds = getAnalyticsFieldIds(eventConfig)

  return pickBy(declaration, (_, key) => fieldIds.has(key))
}

function pickAnnotationAnalyticsFields(
  annotation: Record<string, any>,
  actionConfig: ActionConfig
) {
  const fields = getActionAnnotationFields(actionConfig)

  const analyticsFields = fields.filter((field) => field.analytics === true)

  return pickBy(annotation, (_, key) =>
    analyticsFields.some((field) => field.id === key)
  )
}

function getAnnotation(
  action: ActionDocument,
  actions: EventDocument['actions']
) {
  const originalAction = actions.find((a) => a.id === action.originalActionId)
  const originalAnnotation =
    originalAction && 'annotation' in originalAction
      ? originalAction.annotation
      : {}
  const actionAnnotation = 'annotation' in action ? action.annotation : {}
  return {
    ...originalAnnotation,
    ...actionAnnotation
  }
}

function precalculateAdditionalAnalytics(
  action: ActionDocument,
  declaration: ActionDocument['declaration'],
  eventConfig: EventConfig
) {
  /*
   * Example: precalculate age from action creation date and child's date of birth
   */
  if (eventConfig.id === Event.Birth) {
    return precalculateBirthEvent(action, declaration)
  }

  return declaration
}

function convertDotKeysToUnderscore(
  obj: Record<string, any>
): Record<string, any> {
  const newObj: Record<string, any> = {}
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      const newKey = key.replace(/\./g, '_')
      newObj[newKey] = obj[key]
    }
  }
  return newObj
}

/**
 * No dashboard uses these actions, and a record can have many of them. Without
 * them, the table is smaller and a reindex is faster. To get them in your
 * dashboards, remove them from this list and run a reindex.
 */
const ACTION_TYPES_NOT_IN_ANALYTICS: ActionType[] = [
  ActionType.READ,
  ActionType.ASSIGN,
  ActionType.UNASSIGN
]

type ActionDocWithId = Record<string, unknown>
async function upsertAnalyticsEventActions(
  events: EventDocument[],
  trx: Kysely<any>
) {
  // Makes the delete below use the index on event_id. Without this, Postgres can
  // choose to read the whole table for each batch. Applies to this transaction only.
  // Why Postgres can choose wrong: https://www.postgresql.org/docs/17/populate.html#POPULATE-ANALYZE
  await sql`SET LOCAL enable_seqscan = off`.execute(trx)
  await trx
    .deleteFrom('analytics.event_actions')
    .where(
      'event_id',
      'in',
      events.map((e) => e.id)
    )
    .execute()

  const allEventActions: ActionDocWithId[] = []
  for (const event of events) {
    const eventConfig = getEventConfig(event.type)
    for (let i = 0; i < event.actions.length; i++) {
      const actionsFromStartToCurrentPoint = event.actions
        .sort((a, b) => {
          // CREATE type always comes first
          if (a.type === ActionType.CREATE && b.type !== ActionType.CREATE)
            return -1
          if (b.type === ActionType.CREATE && a.type !== ActionType.CREATE)
            return 1
          // Otherwise sort by createdAt
          return a.createdAt.localeCompare(b.createdAt)
        })
        .slice(0, i + 1)

      const action = event.actions[i]

      if (
        action.status === ActionStatus.Requested ||
        action.status === ActionStatus.Rejected
      ) {
        continue
      }

      if (ACTION_TYPES_NOT_IN_ANALYTICS.includes(action.type)) {
        continue
      }

      const actionAtCurrentPoint = getCurrentEventState(
        {
          ...event,
          actions: actionsFromStartToCurrentPoint
        },
        eventConfig
      )

      const { type, ...act } = action

      const actionConfig = eventConfig.actions.find((a) => a.type === type)

      const annotation = actionConfig
        ? pickAnnotationAnalyticsFields(
            getAnnotation(action, event.actions),
            actionConfig
          )
        : {}

      const actions = event.actions
      /*
       * Add date of declaration and date of registration to all events for each access
       */
      const declareAction = actions.find((a) => a.type === ActionType.DECLARE)
      const registerAction = actions.find((a) => a.type === ActionType.REGISTER)

      // A system user that accepts an action has no office. The original action has the office of the user.
      const originalAction = event.actions.find(
        (a) => a.id === action.originalActionId
      )

      const actionWithFilteredDeclaration = {
        ...act,
        createdAtLocation:
          action.createdAtLocation ?? originalAction?.createdAtLocation,
        eventId: event.id,
        actionType: type,
        eventType: event.type,
        declaredAt: declareAction ? declareAction.createdAt : null,
        registeredAt: registerAction ? registerAction.createdAt : null,
        annotation: convertDotKeysToUnderscore(annotation),
        declaration: convertDotKeysToUnderscore(
          precalculateAdditionalAnalytics(
            action,
            pickDeclarationAnalyticsFields(
              actionAtCurrentPoint.declaration,
              eventConfig
            ),
            eventConfig
          )
        )
      }

      allEventActions.push(actionWithFilteredDeclaration)
    }
  }

  if (allEventActions.length === 0) {
    return []
  }

  /*
   * This must be chunked not to cause an error if one event happens to have
   * 10k actions
   */
  const chunks = chunk(allEventActions, 3000)

  for (const batch of chunks) {
    await trx
      .insertInto('analytics.event_actions')
      .values(batch)
      .onConflict((oc) =>
        oc.column('id').doUpdateSet((eb) =>
          Object.fromEntries(
            Object.keys(allEventActions[0])
              .filter((key) => key !== 'id')
              .map((key) => [key, eb.ref(`excluded.${key}`)])
          )
        )
      )
      .execute()
  }
  return
}

function keepIfInAnalytics(event: EventDocument) {
  if (findEventConfig(event.type)) {
    return true
  }
  logger.warn(
    `Event with id "${event.id}" has unsupported event type "${event.type}". Record will not be written in the analytics database.`
  )
  return false
}

export async function importEvents(events: EventDocument[], trx: Kysely<any>) {
  const supportedEvents = events.filter(keepIfInAnalytics)
  if (supportedEvents.length === 0) {
    return
  }
  await upsertAnalyticsEventActions(supportedEvents, trx)
}

export async function importEvent(event: EventDocument, trx: Kysely<any>) {
  if (!keepIfInAnalytics(event)) {
    return
  }

  await upsertAnalyticsEventActions([event], trx)
  logger.info(`Event with id "${event.id}" logged into analytics`)
}

export async function importAdministrativeAreas(
  administrativeAreas: AdministrativeArea[]
) {
  const client = getClient()
  const sortedAreas = sortAdministrativeAreasByParentFirst(administrativeAreas)
  await client.transaction().execute(async (trx) => {
    for (const [index, batch] of chunk(
      sortedAreas,
      INSERT_MAX_CHUNK_SIZE
    ).entries()) {
      logger.info(
        `Importing ${Math.min((index + 1) * INSERT_MAX_CHUNK_SIZE, administrativeAreas.length)}/${administrativeAreas.length} administrative areas`
      )

      await trx
        .insertInto('analytics.administrativeAreas')
        .values(
          batch.map((l) => ({
            id: l.id,
            name: l.name,
            parentId: l.parentId
          }))
        )
        .onConflict((oc) =>
          oc
            .column('id')
            .doUpdateSet(
              (
                eb: ExpressionBuilder<any, 'analytics.administrativeAreas'>
              ) => ({
                name: eb.ref('excluded.name'),
                parentId: eb.ref('excluded.parentId')
              })
            )
        )
        .execute()
    }
  })
}

export function sortAdministrativeAreasByParentFirst(
  areas: AdministrativeArea[]
): AdministrativeArea[] {
  const areaMap = new Map(areas.map((area) => [area.id, area]))
  const result: AdministrativeArea[] = []
  const visited = new Set<string>()

  for (const area of areas) {
    if (visited.has(area.id)) continue

    const ancestors: AdministrativeArea[] = []
    let current: AdministrativeArea | undefined = area

    while (current && !visited.has(current.id)) {
      ancestors.unshift(current)
      current = current.parentId ? areaMap.get(current.parentId) : undefined
    }

    for (const ancestor of ancestors) {
      if (!visited.has(ancestor.id)) {
        visited.add(ancestor.id)
        result.push(ancestor)
      }
    }
  }

  return result
}

export async function importLocations(locations: Location[]) {
  const client = getClient()

  await client.transaction().execute(async (trx) => {
    for (const [index, batch] of chunk(
      locations,
      INSERT_MAX_CHUNK_SIZE
    ).entries()) {
      logger.info(
        `Importing ${Math.min((index + 1) * INSERT_MAX_CHUNK_SIZE, locations.length)}/${locations.length} locations`
      )

      await trx
        .insertInto('analytics.locations')
        .values(
          batch.map((l) => ({
            id: l.id,
            name: l.name,
            administrativeAreaId: l.administrativeAreaId,
            locationType: l.locationType
          }))
        )
        .onConflict((oc) =>
          oc
            .column('id')
            .doUpdateSet(
              (eb: ExpressionBuilder<any, 'analytics.locations'>) => ({
                name: eb.ref('excluded.name'),
                administrativeAreaId: eb.ref('excluded.administrativeAreaId'),
                locationType: eb.ref('excluded.locationType')
              })
            )
        )
        .execute()
    }
  })
}

export async function syncLocationLevels() {
  const adminLevels = applicationConfig.ADMIN_STRUCTURE
  const client = getClient()
  await client.transaction().execute(async (trx) => {
    return trx
      .insertInto('analytics.location_levels')
      .values(
        adminLevels.map((level, index) => ({
          id: level.id,
          level: index + 1,
          name: level.label.defaultMessage
        }))
      )
      .onConflict((oc) =>
        oc
          .column('id')
          .doUpdateSet(
            (eb: ExpressionBuilder<any, 'analytics.location_levels'>) => ({
              name: eb.ref('excluded.name'),
              level: eb.ref('excluded.level')
            })
          )
      )
      .execute()
  })
}

const INSERT_MAX_CHUNK_SIZE = 1000

export async function syncLocationStatistics() {
  const client = getClient()
  const statistics = await getStatistics()

  const flattenedStats = statistics.flatMap((stat) =>
    stat.years.map((year) => ({
      name: stat.name,
      reference_id: stat.id,
      year: year.year,
      crude_birth_rate: year.crude_birth_rate,
      male_population: year.male_population,
      female_population: year.female_population,
      total_population: year.population
    }))
  )

  await client.transaction().execute(async (trx) => {
    for (const [index, batch] of chunk(
      flattenedStats,
      INSERT_MAX_CHUNK_SIZE
    ).entries()) {
      logger.info(
        `Processing ${Math.min((index + 1) * INSERT_MAX_CHUNK_SIZE, flattenedStats.length)}/${flattenedStats.length} location statistics`
      )

      await trx
        .insertInto('analytics.location_statistics')
        .values(batch)
        .onConflict((oc) =>
          oc
            .columns(['reference_id', 'year'])
            .doUpdateSet(
              (
                eb: ExpressionBuilder<any, 'analytics.location_statistics'>
              ) => ({
                year: eb.ref('excluded.year'),
                crude_birth_rate: eb.ref('excluded.crude_birth_rate'),
                male_population: eb.ref('excluded.male_population'),
                female_population: eb.ref('excluded.female_population'),
                total_population: eb.ref('excluded.total_population')
              })
            )
        )
        .execute()
    }
  })
}
