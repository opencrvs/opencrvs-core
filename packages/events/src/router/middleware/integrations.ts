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

import { TRPCError } from '@trpc/server'
import { MiddlewareFunction } from '@trpc/server/unstable-core-do-not-import'
import { NoResultError } from 'kysely'
import { OpenApiMeta } from 'trpc-to-openapi'
import { UUID } from '@opencrvs/commons'
import { TrpcContext } from '@events/context'
import {
  getSystemClientById,
  SystemClientSource
} from '@events/storage/postgres/events/system-clients'

class SystemClientNotFoundError extends TRPCError {
  constructor(id: string) {
    super({
      code: 'NOT_FOUND',
      message: `System client not found with ID: ${id}`
    })
  }
}

/**
 * Get a system client by ID. Throws tRPC HTTP 404 if it does not exist.
 *
 * `getSystemClientById` throws Kysely's `NoResultError`, and the service has no
 * global mapping from that to a 404, so unhandled it surfaces as a 500. Same
 * shape as `getEventById` in `service/events/events.ts`.
 */
export async function requireSystemClientById(id: UUID) {
  try {
    return await getSystemClientById(id)
  } catch (error) {
    if (error instanceof NoResultError) {
      throw new SystemClientNotFoundError(id)
    }
    throw error
  }
}

/**
 * Lets the procedure change the system client only if a user manages it.
 * Throws tRPC HTTP 409 if the country configuration manages it: the next sync
 * would undo the change, or the change would break the credentials of the
 * integrating system.
 */
export const requireUserManagedSystemClient: MiddlewareFunction<
  TrpcContext,
  OpenApiMeta,
  TrpcContext,
  TrpcContext,
  { id: UUID }
> = async ({ input, next }) => {
  const systemClient = await requireSystemClientById(input.id)

  if (systemClient.source === SystemClientSource.enum.config) {
    throw new TRPCError({
      code: 'CONFLICT',
      message: `The country configuration manages the integration with ID ${input.id}. Change it in the country configuration.`
    })
  }

  return next()
}
