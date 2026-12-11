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
 * Returns `true` when the persisted query cache has a successful `event.get`
 * query for the event. `entries` are the values of the `keyvaluepairs` store
 * in the `OpenCRVS` IndexedDB.
 */
export function hasPersistedEventGet(entries: unknown[], eventId: string) {
  const queries = entries.flatMap(
    (entry) =>
      (
        entry as {
          clientState?: {
            queries?: { queryKey: unknown[]; state: { status: string } }[]
          }
        } | null
      )?.clientState?.queries ?? []
  )

  return queries.some(({ queryKey, state }) => {
    const [path, options] = queryKey as [
      unknown,
      { input?: { eventId?: string } } | undefined
    ]
    // Not every persisted query key starts with a tRPC path array, for example
    // `['event', 'potentialDuplicates', eventId]`.
    return (
      Array.isArray(path) &&
      path.join('.') === 'event.get' &&
      options?.input?.eventId === eventId &&
      state.status === 'success'
    )
  })
}
