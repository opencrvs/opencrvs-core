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

import { useMutation, useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { inferInput, inferOutput } from '@trpc/tanstack-react-query'
import { useSelector } from 'react-redux'
import {
  deepDropNulls,
  DocumentPath,
  System,
  TokenUserType,
  UserOrSystem,
  UserOrSystemSummary,
  UserSummary,
  UUID
} from '@opencrvs/commons/client'
import { getUserDetails } from '@client/profile/profileSelectors'
import {
  hasConflict,
  queryClient,
  trpcOptionsProxy,
  useTRPC
} from '@client/v2-events/trpc'
import {
  QueryOptions,
  setMutationDefaults,
  setQueryDefaults
} from '../features/events/useEvents/procedures/utils'
import { precacheFiles, precacheUserAvatars } from '../cache'

type UserWithResolvedFiles = Omit<UserOrSystem, 'signature' | 'avatar'> & {
  signature?: string
  avatar?: string
}

setQueryDefaults<
  typeof trpcOptionsProxy.user.get,
  Promise<UserWithResolvedFiles>
>(trpcOptionsProxy.user.get, {
  queryFn: async (...params) => {
    const {
      queryKey: [, input]
    } = params[0]

    const queryOptions = trpcOptionsProxy.user.get.queryOptions(input.input)

    if (typeof queryOptions.queryFn !== 'function') {
      throw new Error('queryFn is not a function')
    }

    const user = await queryOptions.queryFn(...params)

    if (user.type === TokenUserType.enum.system) {
      return user
    }

    const files = [user.avatar, user.signature].filter(
      (file): file is DocumentPath => !!file
    )

    await precacheFiles(files, { userId: UUID.parse(user.id) })

    return deepDropNulls({
      ...user,
      signature: user.signature ?? undefined,
      avatar: user.avatar
    })
  }
})

/**
 * Other sessions can change a user (e.g. their avatar). Users fetched longer
 * ago than this are fetched again instead of reused.
 */
const USER_LIST_STALE_TIME_MS = 3 * 60 * 1000

setQueryDefaults(trpcOptionsProxy.user.list, {
  staleTime: USER_LIST_STALE_TIME_MS,
  queryFn: async (...params) => {
    const {
      queryKey: [procedurePath, input]
    } = params[0]

    const requestedIds = input.input ?? []

    const cachedUserMap = new Map(
      queryClient
        .getQueriesData<inferOutput<typeof trpcOptionsProxy.user.list>>({
          queryKey: trpcOptionsProxy.user.list.queryKey(),
          // A stale or invalidated query can hold out-of-date users (e.g.
          // after an avatar change), so they are fetched again instead of reused
          predicate: (query) => !query.isStaleByTime(USER_LIST_STALE_TIME_MS)
        })
        .flatMap(([, data]) => data ?? [])
        .map((user) => [user.id as string, user])
    )
    const uncachedIds = requestedIds.filter((id) => !cachedUserMap.has(id))

    if (uncachedIds.length > 0) {
      const uncachedQueryOptions =
        trpcOptionsProxy.user.list.queryOptions(uncachedIds)

      if (typeof uncachedQueryOptions.queryFn !== 'function') {
        throw new Error('queryFn is not a function')
      }

      // Construct a context whose queryKey input is the uncached IDs only, so
      // the raw tRPC queryFn makes an HTTP request for only those users.
      const freshUsers = await uncachedQueryOptions.queryFn({
        ...params[0],
        queryKey: [
          procedurePath,
          { input: uncachedIds }
        ] as (typeof params)[0]['queryKey']
      })

      // One call for every avatar; a failure is logged, not thrown, so the
      // users still load
      await precacheUserAvatars(
        freshUsers.flatMap((user) =>
          user.type === TokenUserType.enum.user && user.avatar
            ? [UUID.parse(user.id)]
            : []
        )
      )

      for (const user of freshUsers) {
        cachedUserMap.set(user.id as string, user)
      }
    }

    // Return only the originally-requested IDs from the combined map,
    // silently dropping any IDs the server does not know about.
    return requestedIds
      .map((id) => cachedUserMap.get(id))
      .filter((u): u is UserSummary => u !== undefined)
  }
})

setMutationDefaults(trpcOptionsProxy.user.changePhone, {
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  mutationFn: trpcOptionsProxy.user.changePhone.mutationOptions().mutationFn!,
  retry: false,
  onSuccess: async (data, variables) => {
    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.get.queryKey(variables.userId)
    })

    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.list.queryKey()
    })

    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.search.queryKey()
    })
  }
})

setMutationDefaults(trpcOptionsProxy.user.changeEmail, {
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  mutationFn: trpcOptionsProxy.user.changeEmail.mutationOptions().mutationFn!,
  retry: false,
  onSuccess: async (data, variables) => {
    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.get.queryKey(variables.userId)
    })

    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.list.queryKey()
    })

    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.search.queryKey()
    })
  }
})
setMutationDefaults(trpcOptionsProxy.user.changeAvatar, {
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  mutationFn: trpcOptionsProxy.user.changeAvatar.mutationOptions().mutationFn!,
  retry: false,
  onSuccess: async (data, variables) => {
    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.get.queryKey(variables.userId)
    })

    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.list.queryKey()
    })

    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.search.queryKey()
    })
  }
})

setMutationDefaults(trpcOptionsProxy.user.sendResetPasswordInvite, {
  mutationFn:
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    trpcOptionsProxy.user.sendResetPasswordInvite.mutationOptions().mutationFn!,
  retry: false,
  onSuccess: async (data, variables) => {
    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.get.queryKey(variables)
    })

    await queryClient.invalidateQueries({
      queryKey: trpcOptionsProxy.user.search.queryKey()
    })
  }
})

export function useUsers() {
  const trpc = useTRPC()
  return {
    getUser: {
      useQuery: (
        id: string,
        options?: {
          enabled?: boolean
        }
      ) => {
        const currentUser = useSelector(getUserDetails)
        const isOwnUser = currentUser?.id === id
        const { queryFn, ...queryOptions } = trpc.user.get.queryOptions(id)
        // Other users' data must not be served from IDB — stale cache seeds
        // form state before the background refetch arrives, showing outdated values.
        return useQuery({
          ...queryOptions,
          ...options,
          queryKey: trpc.user.get.queryKey(id),
          ...(!isOwnUser && { gcTime: 0, meta: { noCache: true } })
        })
      },
      useSuspenseQuery: (id: string) => {
        const currentUser = useSelector(getUserDetails)
        const isOwnUser = currentUser?.id === id
        const { queryFn, ...options } = trpc.user.get.queryOptions(id)
        // See useQuery above — same reasoning applies.
        return [
          useSuspenseQuery({
            ...options,
            queryKey: trpc.user.get.queryKey(id),
            ...(!isOwnUser && { gcTime: 0, meta: { noCache: true } })
          }).data
        ]
      }
    },
    useCreateUser: ({
      onSuccess
    }: {
      onSuccess?: (response: inferOutput<typeof trpc.user.create>) => void
    } = {}) => {
      const mutationOptions = trpc.user.create.mutationOptions()

      return useMutation({
        ...mutationOptions,
        retry: (_failureCount, error) => {
          return !hasConflict(error)
        },
        onSuccess: (response) => {
          onSuccess?.(response)
        }
      })
    },
    useUpdateUser: ({
      onSuccess,
      onError
    }: {
      onSuccess?: (response: inferOutput<typeof trpc.user.update>) => void
      onError?: () => void
    } = {}) => {
      const mutationOptions = trpc.user.update.mutationOptions()

      return useMutation({
        ...mutationOptions,
        onSuccess: async (response) => {
          await queryClient.invalidateQueries({
            queryKey: trpc.user.get.queryKey(response.id)
          })

          await queryClient.invalidateQueries({
            queryKey: trpc.user.list.queryKey()
          })

          await queryClient.invalidateQueries({
            queryKey: trpc.user.search.queryKey()
          })

          onSuccess?.(response)
        },
        onError: () => {
          onError?.()
        }
      })
    },
    useActivateUser: ({
      onSuccess,
      onError
    }: { onSuccess?: () => void; onError?: () => void } = {}) => {
      const mutationOptions = trpc.user.activate.mutationOptions()

      return useMutation({
        ...mutationOptions,
        onSuccess: () => {
          onSuccess?.()
        },
        onError: () => {
          onError?.()
        }
      })
    },
    getSystem: {
      getAllCached: () => {
        return queryClient
          .getQueriesData<UserOrSystemSummary[]>({
            queryKey: trpc.user.list.queryKey()
          })
          .flatMap(([, data]) => data ?? [])
          .filter(
            (userOrSystem): userOrSystem is System =>
              userOrSystem.type === TokenUserType.enum.system
          )
      }
    },
    getUsers: {
      useQuery: (ids: string[]) => {
        const { queryFn, ...options } = trpc.user.list.queryOptions(ids)
        return useQuery({
          ...options,
          queryKey: trpc.user.list.queryKey(ids)
        })
      },
      useSuspenseQuery: (ids: string[]) => {
        const { queryFn, ...options } = trpc.user.list.queryOptions(ids)
        return [
          useSuspenseQuery({
            ...options,
            queryKey: trpc.user.list.queryKey(ids)
          }).data
        ]
      },
      useQueryById: (
        id: string,
        options?: {
          enabled?: boolean
        }
      ) => {
        const ids = id ? [id] : []
        const { queryFn, ...queryOptions } = trpc.user.list.queryOptions(ids)
        const query = useQuery({
          ...queryOptions,
          ...options,
          enabled: !!id && (options?.enabled ?? true),
          queryKey: trpc.user.list.queryKey(ids)
        })
        const data = query.data
        return {
          ...query,
          data: data?.[0]
        }
      },
      getAllCached: () => {
        return queryClient
          .getQueriesData<UserOrSystemSummary[]>({
            queryKey: trpc.user.list.queryKey()
          })
          .flatMap(([, data]) => data ?? [])
          .filter(
            (userOrSystem): userOrSystem is UserSummary =>
              userOrSystem.type === TokenUserType.enum.user
          )
      }
    },
    searchUsers: {
      useQuery: (
        input: inferInput<typeof trpc.user.search>,
        additionalOptions: QueryOptions<typeof trpc.user.search> = {}
      ) => {
        return useQuery({
          ...trpc.user.search.queryOptions(input),
          ...additionalOptions,
          queryKey: trpc.user.search.queryKey(input)
        })
      },
      useSuspenseQuery: (
        input: inferInput<typeof trpc.user.search>,
        additionalOptions: QueryOptions<typeof trpc.user.search> = {}
      ) => {
        return [
          useSuspenseQuery({
            ...trpc.user.search.queryOptions(input),
            ...additionalOptions,
            queryKey: trpc.user.search.queryKey(input)
          }).data
        ]
      }
    },
    changePassword: useMutation(
      trpcOptionsProxy.user.changePassword.mutationOptions()
    ),
    requestEmailChange: useMutation(
      trpcOptionsProxy.user.requestEmailChange.mutationOptions()
    ),
    requestPhoneChange: useMutation(
      trpcOptionsProxy.user.requestPhoneChange.mutationOptions()
    ),
    changePhone: useMutation(
      trpcOptionsProxy.user.changePhone.mutationOptions()
    ),
    changeEmail: useMutation(
      trpcOptionsProxy.user.changeEmail.mutationOptions()
    ),
    changeAvatar: useMutation(
      trpcOptionsProxy.user.changeAvatar.mutationOptions()
    ),
    sendUsernameReminder: useMutation(
      trpcOptionsProxy.user.sendUsernameReminder.mutationOptions()
    ),
    sendResetPasswordInvite: useMutation(
      trpcOptionsProxy.user.sendResetPasswordInvite.mutationOptions()
    ),
    resendInvite: useMutation(
      trpcOptionsProxy.user.resendInvite.mutationOptions()
    )
  }
}
