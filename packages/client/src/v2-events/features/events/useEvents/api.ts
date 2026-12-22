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
import { matchMutation } from '@tanstack/react-query'
import {
  DecorateQueryProcedure,
  inferInput,
  inferOutput
} from '@trpc/tanstack-react-query'
import {
  RemoteDraft,
  EventConfig,
  findEventConfigForRecord,
  VersionedEventConfig,
  EventDocument,
  EventDocumentOnlyLastAction,
  EventIndex,
  ActionType,
  findLastAssignmentAction,
  getCurrentEventState,
  User
} from '@opencrvs/commons/client'
import { queryClient, trpcOptionsProxy } from '@client/v2-events/trpc'
import { removeCachedFiles } from '../../files/cache'
import { MutationType } from './procedures/utils'
import { byIdSearchKey, workqueueSearchKey } from './procedures/search'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getQueryData<T extends DecorateQueryProcedure<any>>(
  query: T,
  input?: inferInput<T>
): inferOutput<T> | undefined {
  return queryClient.getQueryData<inferOutput<T>>(query.queryKey(input))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getQueriesData<T extends DecorateQueryProcedure<any>>(query: T) {
  return queryClient.getQueriesData<inferOutput<T>>({
    queryKey: query.queryKey()
  })
}

export function addUserToQueryData(user: User) {
  return queryClient.setQueryData(
    trpcOptionsProxy.user.get.queryKey(user.id),
    user
  )
}

async function invalidateWorkqueueCounts() {
  await queryClient.invalidateQueries({
    queryKey: trpcOptionsProxy.workqueue.count.queryKey()
  })
}

/**
 * @returns the cached configuration of the version `record` was created under, or
 * undefined when its event's configuration or that version is not cached.
 */
export function findLocalEventConfig(
  record: Pick<EventDocument, 'type' | 'configVersionId'>
): EventConfig | undefined {
  const config = getQueryData(trpcOptionsProxy.event.config.get)?.find(
    ({ id }: VersionedEventConfig) => id === record.type
  ) as VersionedEventConfig | undefined
  return config && findEventConfigForRecord(config, record)
}

export function addLocalEventConfig(config: VersionedEventConfig) {
  const currentConfigs = queryClient.getQueryData<VersionedEventConfig[]>(
    trpcOptionsProxy.event.config.get.queryKey()
  )

  return queryClient.setQueryData(
    trpcOptionsProxy.event.config.get.queryKey(),
    currentConfigs ? [...currentConfigs, config] : [config]
  )
}

export function setDraftData(
  updater: (drafts: RemoteDraft[]) => RemoteDraft[]
) {
  queryClient.setQueryData(
    trpcOptionsProxy.event.draft.list.queryKey(),
    (drafts) => updater(drafts || [])
  )
}

export function deleteDraft(id: string) {
  setDraftData((drafts) => drafts.filter(({ eventId }) => eventId !== id))
}

export function findLocalEventIndex(id: string): EventIndex | undefined {
  const queries = getQueriesData(trpcOptionsProxy.event.search)
  const eventWithAMatchingId = queries
    .flatMap(([, data]) => data?.results || [])
    .filter((event): event is EventIndex => Boolean(event))
    .find((e) => e.id === id)

  if (eventWithAMatchingId) {
    return eventWithAMatchingId
  }

  /*
   * This branch can find a local even that was originally indexed with a temporary ID
   * but has since been updated to a permanent ID.
   */
  return queries
    .filter(([queryKey]) => JSON.stringify(queryKey).includes(id))
    .flatMap(([, data]) => data?.results || [])[0]
}

function setLocalEventIndexById(id: string, eventIndex: EventIndex) {
  queryClient.setQueryData(byIdSearchKey(id), () => ({
    results: [eventIndex],
    total: 1
  }))
}

/**
 * Makes an event resolvable by id from the local cache, leaving every other
 * cached search alone — for an event that has been synced rather than acted on,
 * where the workqueue searches are still the server's to fill.
 *
 * Does nothing when the event's configuration is not cached.
 */
export function seedLocalEventIndex(id: string, event: EventDocument) {
  const config = findLocalEventConfig(event)

  if (config) {
    setLocalEventIndexById(id, getCurrentEventState(event, config))
  }
}

export function updateLocalEventIndex(id: string, updatedEvent: EventDocument) {
  const config = findLocalEventConfig(updatedEvent)

  if (!config) {
    throw new Error(
      `Event configuration for type ${updatedEvent.type} not found`
    )
  }
  const updatedEventIndex = getCurrentEventState(updatedEvent, config)

  /*
   * Ensure there exists a local cached search query for this event
   */
  setLocalEventIndexById(id, updatedEventIndex)

  /**
   * Keeps the cache in sync when an event is updated.
   *
   * - Iterates through all cached queries e.g. - workqueue queries.
   * - If cached data exists, replaces the matching event in `results`
   *   while preserving the original `total`.
   * - If no cached data exists, seeds the cache with a minimal entry
   *   containing the updated event.
   *
   * Ensures components depending on these queries re-render with fresh data.
   */
  getQueriesData(trpcOptionsProxy.event.search).forEach(([queryKey]) => {
    queryClient.setQueryData<inferOutput<typeof trpcOptionsProxy.event.search>>(
      queryKey,
      (oldData) => {
        // In theory, this handles a cache miss. In practice, it should never run here since
        // we only update events after the corresponding search query has already been fetched and cached for workqueues.
        // Included here to satisfy typescript.
        if (!oldData) {
          return {
            results: [updatedEventIndex],
            total: 1
          }
        }

        return {
          ...oldData,
          results: oldData.results.map((eventIndex) =>
            eventIndex.id === id
              ? { ...eventIndex, ...updatedEventIndex }
              : eventIndex
          )
        }
      }
    )
  })
}

/** The cache key of a record that the user views but has not downloaded. */
export function getViewEventQueryKey(id: string) {
  return [['view-event', id]]
}

export function findLocalEventDocument(eventId: string) {
  return getQueryData(trpcOptionsProxy.event.get, { eventId })
}

/*
 * This function makes sure temporary id references to events
 * get updated properly when event is submitted to the server
 * and a new id is generated.
 */
function updateDraftsWithEvent(id: string, data: EventDocument) {
  setDraftData((drafts) =>
    drafts.map((draft) =>
      draft.eventId === id ? { ...draft, eventId: data.id } : draft
    )
  )
}

function findAllPendingDraftCreationRequests() {
  return queryClient
    .getMutationCache()
    .getAll()
    .filter((mutation) =>
      matchMutation(
        {
          mutationKey: trpcOptionsProxy.event.draft.create.mutationKey()
        },
        mutation
      )
    )
    .map(
      (mutation) =>
        mutation as MutationType<typeof trpcOptionsProxy.event.draft.create>
    )
}

export function clearPendingDraftCreationRequests(eventId: string) {
  findAllPendingDraftCreationRequests()
    .filter((mutation) => mutation.state.context?.eventId === eventId)
    .forEach((mutation) => {
      queryClient.getMutationCache().remove(mutation)
    })
}

export function setEventData(id: string, data: EventDocument) {
  queryClient.setQueryData(
    trpcOptionsProxy.event.get.queryKey({ eventId: id }),
    data
  )

  updateDraftsWithEvent(id, data)
}

export async function refetchSearchQueryById(eventId: string) {
  await queryClient.refetchQueries({
    queryKey: byIdSearchKey(eventId)
  })
}

/**
 * Refreshes the workqueues after a workqueue-affecting write. Every workqueue
 * search is marked out of date and the mounted ones refetch, in parallel with
 * the counts. Callers await it alongside their refresh of the record itself
 * (a by-id refetch, or deleteEventData's reset) so the whole refresh costs one
 * round trip. Unmounted queues refresh on next mount.
 */
async function invalidateWorkqueueSearchQueries() {
  await Promise.all([
    invalidateWorkqueueCounts(),
    queryClient.invalidateQueries({
      queryKey: workqueueSearchKey()
    })
  ])
}

/** Standard refresh path for a workqueue-affecting write. */
async function refreshAffectedSearchQueries(...eventIds: string[]) {
  await Promise.all([
    ...eventIds.map(refetchSearchQueryById),
    invalidateWorkqueueSearchQueries()
  ])
}

/**
 * Write a new assignee onto every cached search result for an event.
 *
 * Only the assignment is patched, never the whole row: the server redacts a
 * sealed record's index while leaving the document readable, so rebuilding the
 * row from the local document would put the real title back on screen.
 */
function setLocalEventIndexAssignment(id: string, assignedTo: string | null) {
  getQueriesData(trpcOptionsProxy.event.search).forEach(([queryKey]) => {
    queryClient.setQueryData<inferOutput<typeof trpcOptionsProxy.event.search>>(
      queryKey,
      (oldData) =>
        oldData && {
          ...oldData,
          results: oldData.results.map((eventIndex) =>
            eventIndex.id === id ? { ...eventIndex, assignedTo } : eventIndex
          )
        }
    )
  })
}

async function deleteEventData(
  updatedEvent: EventDocument,
  { keepFiles = false }: { keepFiles?: boolean } = {}
) {
  const { id } = updatedEvent
  setDraftData((drafts) => drafts.filter(({ eventId }) => eventId !== id))

  /*
   * The server usually unassigns the record after an action. The refetch below
   * takes a round trip, and until it is complete the cached rows show the
   * assignment from before the action. Write the assignment from the response
   * now, so that the overview does not show "assigned to you" for a moment.
   */
  const lastAssignment = findLastAssignmentAction(updatedEvent.actions)
  if (lastAssignment) {
    setLocalEventIndexAssignment(
      id,
      lastAssignment.type === ActionType.ASSIGN
        ? lastAssignment.assignedTo
        : null
    )
  }

  queryClient.removeQueries({
    queryKey: trpcOptionsProxy.event.get.queryKey({ eventId: id })
  })

  /* When event is created, We derive local cache for search query from that (event with no declaration data).
   * If we delete only the event.get, we will have stale data until event is explicitly searched again.
   * e.g. After performing declaration action, overview would show event as it was on 'created' state first, and then update.
   *
   *  NOTE: running removeQueries would remove the subscriptions as well. A refetch updates those.
   *  Do not use resetQueries here. A reset puts back the initialData of the entry, which is the row
   *  that the cache had when the user first opened the record. The overview then shows the previous status.
   *  The action waits for the indexing, so the refetch gets the new state of the record.
   *  IF you need to change this, ensure it works for both actions performed on overview page and through declaration flow.
   */
  await Promise.all([
    refetchSearchQueryById(id),
    keepFiles ? undefined : removeCachedFiles(updatedEvent)
  ])
}

export async function deleteLocalEvent(updatedEvent: EventDocument) {
  await Promise.all([
    deleteEventData(updatedEvent),
    invalidateWorkqueueSearchQueries()
  ])
}

/**
 * The record stays assigned after MARK_AS_NOT_DUPLICATE, so its local document
 * is patched in place rather than evicted, keeping it available offline.
 */
export async function onMarkNotDuplicate(updatedEvent: EventDocument) {
  setEventData(updatedEvent.id, updatedEvent)
  await refreshAffectedSearchQueries(updatedEvent.id)
}

export async function onAssign(updatedEvent: EventDocumentOnlyLastAction) {
  const lastAssignment = findLastAssignmentAction(updatedEvent.actions)
  const localEvent = findLocalEventDocument(updatedEvent.id)

  const localActions = localEvent?.actions ?? []

  if (!lastAssignment) {
    return
  }

  setEventData(updatedEvent.id, {
    ...updatedEvent,
    actions: localActions.concat(updatedEvent.actions)
  })

  setLocalEventIndexAssignment(
    updatedEvent.id,
    lastAssignment.type === ActionType.ASSIGN ? lastAssignment.assignedTo : null
  )

  await refreshAffectedSearchQueries(updatedEvent.id)
}

export async function refetchDraftsList() {
  return queryClient.refetchQueries({
    queryKey: trpcOptionsProxy.event.draft.list.queryKey()
  })
}

export async function cleanUpOnUnassign(
  updatedEvent: EventDocumentOnlyLastAction
) {
  const { id } = updatedEvent
  const localEvent = findLocalEventDocument(id)
  const isViewed =
    (queryClient
      .getQueryCache()
      .find({ queryKey: getViewEventQueryKey(id), exact: true })
      ?.getObserversCount() ?? 0) > 0

  // An open record stays on the screen without a new fetch. Leaving the record removes its files.
  if (isViewed && localEvent) {
    queryClient.setQueryData(getViewEventQueryKey(id), {
      ...localEvent,
      actions: localEvent.actions.concat(updatedEvent.actions)
    })
  }

  // If unassign is performed when it's assigned someone else, user does not necessarily have the event.get cached.
  // NOTE: local event cannot be used to recreate EventIndex cache. Record might be sealed, which causes inconsistencies in UI.
  await Promise.all([
    deleteEventData(updatedEvent, { keepFiles: isViewed }),
    invalidateWorkqueueSearchQueries()
  ])
}
