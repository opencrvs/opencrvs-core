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

import { useQuery } from '@tanstack/react-query'
import {
  AssignmentStatus,
  EventIndex,
  getAssignmentStatus,
  getCurrentEventState
} from '@opencrvs/commons/client'
import { useAuthentication } from '@client/utils/userUtils'
import { useEvents } from '@client/v2-events/features/events/useEvents/useEvents'
import { useEventConfigurationForRecord } from '@client/v2-events/features/events/useEventConfiguration'
import { isExpectedAccessError, isForbiddenError } from '@client/v2-events/trpc'
import {
  fetchAndCachePotentialDuplicates,
  potentialDuplicatesQueryKey
} from './getDuplicates'

export const DuplicatesAvailability = {
  /** No answer and none coming: we never asked, or the asking failed. */
  UNDETERMINED: 'UNDETERMINED',
  CHECKING: 'CHECKING',
  /** Every match can be opened by this user. */
  AVAILABLE: 'AVAILABLE',
  /** At least one match is beyond this user's reach. */
  UNAVAILABLE: 'UNAVAILABLE'
} as const

export type DuplicatesAvailability =
  (typeof DuplicatesAvailability)[keyof typeof DuplicatesAvailability]

/**
 * The potential duplicates of `event`. When the user has the record assigned
 * and downloaded, they come from the local record: an action such as "Not a
 * duplicate" updates it at once, but the search index only after the server
 * has processed the action.
 */
export function usePotentialDuplicates(event: EventIndex) {
  const authentication = useAuthentication()
  const { getEvent } = useEvents()
  const localEvent = getEvent.useFindEventFromCache(event.id).data
  const { eventConfiguration } = useEventConfigurationForRecord(event)

  const isAssignedToSelf =
    getAssignmentStatus(event, authentication?.sub ?? '') ===
    AssignmentStatus.ASSIGNED_TO_SELF

  return localEvent && isAssignedToSelf
    ? getCurrentEventState(localEvent, eventConfiguration).potentialDuplicates
    : event.potentialDuplicates
}

/**
 * How far we have got in establishing whether the potential duplicates of
 * `event` can be reviewed by the current user. Asks only once assigned and
 * scoped, as the server demands both.
 */
export function useDuplicatesAvailable(
  event: EventIndex,
  canReviewDuplicates: boolean
): DuplicatesAvailability {
  const authentication = useAuthentication()
  const potentialDuplicates = usePotentialDuplicates(event)
  const isAssignedToSelf =
    getAssignmentStatus(event, authentication?.sub ?? '') ===
    AssignmentStatus.ASSIGNED_TO_SELF

  const shouldAsk =
    canReviewDuplicates &&
    isAssignedToSelf &&
    potentialDuplicates.length > 0

  const duplicatesQuery = useQuery({
    queryKey: potentialDuplicatesQueryKey(event.id),
    queryFn: async () => fetchAndCachePotentialDuplicates(event.id),
    enabled: shouldAsk,
    // A refusal is the answer, not a failure — retrying only delays it.
    retry: (failureCount, error) =>
      !isExpectedAccessError(error) && failureCount < 1,
    // Otherwise every view that mounts re-runs the refusal, blanking the
    // banner each time while the server repeats itself.
    retryOnMount: false
  })

  if (!shouldAsk) {
    return DuplicatesAvailability.UNDETERMINED
  }

  // Not `isFetched`: re-asking a refusal clears the error yet stays fetched,
  // reading as an answer with nothing to say.
  if (duplicatesQuery.isPending) {
    return DuplicatesAvailability.CHECKING
  }

  // The server hands over the matches only if the user may see all of them,
  // so a result needs no further vetting and a refusal is the whole answer.
  if (duplicatesQuery.data) {
    return DuplicatesAvailability.AVAILABLE
  }

  // Only an outright refusal speaks to jurisdiction; a lapsed session or a
  // missing record says nothing, so anything else leaves us none the wiser.
  if (isForbiddenError(duplicatesQuery.error)) {
    return DuplicatesAvailability.UNAVAILABLE
  }

  return DuplicatesAvailability.UNDETERMINED
}
