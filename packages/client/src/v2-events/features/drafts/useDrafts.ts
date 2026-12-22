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

import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import {
  ActionType,
  deepDropNulls,
  Draft,
  EventDocument,
  EventStatus,
  getStatusFromActions,
  RemoteDraft,
  UUID
} from '@opencrvs/commons/client'
import { storage } from '@client/storage'
import {
  clearPendingDraftCreationRequests,
  findLocalEventDocument,
  refetchDraftsList,
  seedLocalEventIndex,
  setDraftData
} from '@client/v2-events/features/events/useEvents/api'
import { usePendingDeleteEventIds } from '@client/v2-events/features/events/useEvents/procedures/delete'
import { retryUnlessConflict } from '@client/v2-events/features/events/useEvents/procedures/actions/mutationHandlers'
import {
  createEventActionMutationFn,
  QueryOptions,
  setMutationDefaults,
  setQueryDefaults
} from '@client/v2-events/features/events/useEvents/procedures/utils'
import { queryClient, trpcOptionsProxy, useTRPC } from '@client/v2-events/trpc'
import { createTemporaryId, isTemporaryId } from '@client/v2-events/utils'
import { precacheFiles } from '@client/v2-events/cache'
import { getFilepathsFromActionDocument } from '../files/cache'

/*
 * Overrides the default behaviour of "api.event.draft.list"
 * Cache files referenced in the draft.
 *
 * This ensures the full record can be browsed even when the user goes offline
 */
setQueryDefaults(trpcOptionsProxy.event.draft.list, {
  queryFn: async (...params) => {
    const queryOptions = trpcOptionsProxy.event.draft.list.queryOptions()

    if (typeof queryOptions.queryFn !== 'function') {
      throw new Error('queryFn is not a function')
    }

    const drafts = await queryOptions.queryFn(...params)

    await Promise.all(
      drafts.map(async (draft) => {
        if (!findLocalEventDocument(draft.eventId)) {
          await queryClient.prefetchQuery({
            queryKey: trpcOptionsProxy.event.get.queryKey({
              eventId: draft.eventId
            }),
            queryFn: trpcOptionsProxy.event.get.queryOptions({
              eventId: draft.eventId
            }).queryFn
          })
        }

        const event = findLocalEventDocument(draft.eventId)

        /*
         * The document alone is not enough to open the record: the event
         * overview resolves it through `event.search`, which offline cannot run.
         */
        if (event) {
          seedLocalEventIndex(draft.eventId, event)
        }

        /*
         * A draft whose event never loaded won't appear in the workqueue,
         * so there's no reason to fetch its documents either.
         */
        if (!event) {
          return
        }

        const filenames = getFilepathsFromActionDocument([draft.action])

        // Only previews of the draft need the files, so the list does not wait for them.
        void precacheFiles(
          filenames,
          { eventId: draft.eventId },
          { inBackground: true }
        )
      })
    )

    return drafts
  }
})

interface DraftStore {
  draft: Draft | null
  setDraft: (draft: Draft | null) => void
  getLocalDraftOrDefault: (draft: Draft) => Draft
}

export const localDraftStore = create<DraftStore>()(
  persist(
    (set, get) => ({
      draft: null,
      setDraft: (draft: Draft | null) => set({ draft }),
      getLocalDraftOrDefault: (defaultDraft: Draft) => {
        const draft = get().draft

        // If we do not explicitly check for eventId, we might accidentally return previous draft when creating separate drafts in a row.
        if (draft && draft.eventId === defaultDraft.eventId) {
          return draft
        }

        return defaultDraft
      }
    }),
    {
      name: 'local-drafts',
      storage: createJSONStorage(() => ({
        getItem: async (key) => {
          const data = await storage.getItem(key)
          return data
        },
        setItem: async (key, value) => {
          await storage.setItem(key, value)
        },
        removeItem: async (key) => {
          await storage.removeItem(key)
        }
      }))
    }
  )
)

/** Drafts are saved only on a created record. The server refuses them on any other. */
export function canSaveDraft(event: EventDocument) {
  return getStatusFromActions(event.actions) === EventStatus.enum.CREATED
}

setMutationDefaults(trpcOptionsProxy.event.draft.create, {
  retry: retryUnlessConflict,
  mutationFn: createEventActionMutationFn(trpcOptionsProxy.event.draft.create),
  onMutate: (variables) => {
    const optimisticDraft: RemoteDraft = {
      id: createTemporaryId(),
      eventId: variables.eventId as UUID,
      transactionId: variables.transactionId as UUID,
      action: {
        createdAt: new Date().toISOString(),
        createdBy: '@todo',
        createdByUserType: 'user',
        createdByRole: '@todo',
        ...variables,
        originalActionId: variables.originalActionId as UUID,
        /*
         * Annoyingly these need to be casted or otherwise branded
         * types like FullDocumentPath causes an error here.
         * inferInput of trpc types causes branded types to lose the branding and
         * just show as plain types
         */
        declaration: (variables.declaration ||
          {}) as Draft['action']['declaration'],
        annotation: (variables.annotation ||
          {}) as Draft['action']['annotation']
      },
      createdAt: new Date().toISOString()
    }
    setDraftData((drafts) => {
      return drafts
        .filter((draft) => draft.eventId !== optimisticDraft.eventId)
        .concat(optimisticDraft)
    })
    clearPendingDraftCreationRequests(variables.eventId)
    return optimisticDraft
  },
  onSuccess: async () => {
    // Drafts are never indexed, so no search can change.
    await refetchDraftsList()
  },
  retryDelay: 10000
})

function useCreateDraft() {
  const options = trpcOptionsProxy.event.draft.create.mutationOptions()
  const defaults = queryClient.getMutationDefaults(
    trpcOptionsProxy.event.draft.create.mutationKey()
  )

  return useMutation({
    ...options,
    ...defaults,
    mutationFn: defaults.mutationFn as typeof options.mutationFn
  })
}

export function useDrafts() {
  const trpc = useTRPC()
  const getLocalDraftOrDefault = localDraftStore(
    (drafts) => drafts.getLocalDraftOrDefault
  )

  const localDraft = localDraftStore((drafts) => drafts.draft)
  const createDraft = useCreateDraft()

  const pendingDeleteEventIds = usePendingDeleteEventIds()

  function useDisplayableDrafts(
    additionalOptions: QueryOptions<typeof trpc.event.draft.list> = {}
  ): RemoteDraft[] {
    // Skip the queryFn defined by tRPC and use the one defined above
    const { queryFn, ...options } = trpc.event.draft.list.queryOptions()

    const drafts = useSuspenseQuery({
      ...options,
      ...additionalOptions,
      // First use data from browser cache, then fetch from the server if online
      queryKey: trpc.event.draft.list.queryKey(),
      select: (currentDraftState) => {
        const locallyStoredDrafts =
          queryClient.getQueryData<RemoteDraft[]>(
            trpc.event.draft.list.queryKey()
          ) ?? []
        const serverStoredDrafts = currentDraftState.filter(
          (draft) => !isTemporaryId(draft.id)
        )

        /*
         * These drafts are still pending for successful creation.
         * We still want to show them to the user as if they were already created as
         * syncing ultimately should be a background process.
         */

        const optimisticallyStoredLocalDrafts = locallyStoredDrafts.filter(
          (d) =>
            isTemporaryId(d.id) &&
            !serverStoredDrafts.some((i) => i.transactionId === d.transactionId)
        )

        return [...serverStoredDrafts, ...optimisticallyStoredLocalDrafts]
      }
    })

    /**
     * Filter out drafts whose backing event does not resolve locally.
     *
     * The workqueue needs a draft's event to render its row, so the list and the
     * sidebar badge both derive from this set to stay in lockstep (otherwise the
     * badge could read "1" while the list shows "No records in drafts"). Missing
     * events are normally prefetched by the `event.draft.list` queryFn, so a
     * cleared cache self-heals; a draft is only dropped when its event genuinely
     * can't be resolved (e.g. access lost after an office change) — where it isn't
     * actionable anyway.
     */
    return drafts.data.filter(
      ({ eventId }) =>
        Boolean(findLocalEventDocument(eventId)) &&
        // The server keeps serving a draft until its delete lands.
        !pendingDeleteEventIds.includes(eventId)
    )
  }

  return {
    setLocalDraft: localDraftStore((drafts) => drafts.setDraft),
    getLocalDraftOrDefault,
    /**
     * Only the declare and notify views save a draft to the server. The store it reads
     * from is shared with the edit, print and correction views, whose drafts
     * stay local, so the type has to be narrowed before submitting.
     */
    submitLocalDraft: () => {
      if (!localDraft) {
        throw new Error('No draft to submit')
      }

      if (
        localDraft.action.type !== ActionType.DECLARE &&
        localDraft.action.type !== ActionType.NOTIFY
      ) {
        throw new Error(
          `Only ${ActionType.DECLARE} and ${ActionType.NOTIFY} drafts can be saved to the server, this one is ${localDraft.action.type}`
        )
      }

      createDraft.mutate({
        eventId: localDraft.eventId,
        declaration: localDraft.action.declaration,
        annotation: deepDropNulls(localDraft.action.annotation),
        transactionId: localDraft.transactionId,
        type: localDraft.action.type,
        status: localDraft.action.status
      })
    },
    isLocalDraftSubmitted: createDraft.isSuccess,
    useDisplayableDrafts,
    useRemoteDraftByEventId: (
      eventId: string,
      additionalOptions: QueryOptions<typeof trpc.event.draft.list> = {}
    ): RemoteDraft | undefined => {
      const eventDrafts = useDisplayableDrafts(additionalOptions).filter(
        (draft) => draft.eventId === eventId
      )

      if (eventDrafts.length > 1) {
        throw new Error(
          `Multiple drafts found for event ${eventId}. This should not happen.`
        )
      }

      return eventDrafts[0]
    }
  }
}
