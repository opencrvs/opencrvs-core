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
import { useMutation } from '@tanstack/react-query'
import { v4 as uuid } from 'uuid'
import {
  DocumentPath,
  eventAttachmentPath,
  UUID
} from '@opencrvs/commons/client'
import { ensureFreshAccessToken } from '@client/utils/authUtils'
import { cacheFile } from '@client/v2-events/cache'
import { getCreatedEvent } from '@client/v2-events/features/events/useEvents/temporary-id'
import { queryClient, trpcClient } from '@client/v2-events/trpc'
import { isTemporaryId } from '@client/v2-events/utils'
import { getPresignFields, getUploadPath, OnUpload, putFile } from './upload'
import { uploadUserFile } from './useUserFileUpload'

interface EventFileUpload {
  file: File
  /** Can be a temporary id when the file is attached before the event has synced. */
  eventId: UUID
  transactionId: string
}

/**
 * Asks the events service for a presigned URL and sends the file to the object
 * store. The events service checks that the user may upload files for the
 * event, so the URL is requested again on each retry.
 */
async function uploadEventFile({
  file,
  eventId,
  transactionId
}: EventFileUpload): Promise<DocumentPath> {
  await ensureFreshAccessToken()

  /*
   * Actions refer to the file with the canonical event id, so the file must be stored under it.
   * `getCreatedEvent` throws until the event is created on the server, and the upload is retried.
   */
  const createdEventId = isTemporaryId(eventId)
    ? getCreatedEvent(eventId).id
    : eventId

  const upload = await trpcClient.attachments.presignEventUpload.mutate({
    ...getPresignFields(file, transactionId),
    eventId: createdEventId
  })

  await putFile(upload, file)

  return upload.path
}

const EVENT_FILE_UPLOAD_MUTATION_KEY = ['uploadEventFile']

/* The mutation function must be registered here, so that an upload restored after a reload can continue. */
queryClient.setMutationDefaults(EVENT_FILE_UPLOAD_MUTATION_KEY, {
  retry: true,
  retryDelay: 5000,
  mutationFn: uploadEventFile,
  meta: { ignoreOutbox: true }
})

/** Gives the function that stores the files that a user attaches to the event. */
export function useEventFileUpload(eventId: UUID): OnUpload {
  const { mutate } = useMutation<DocumentPath, Error, EventFileUpload>({
    mutationKey: EVENT_FILE_UPLOAD_MUTATION_KEY
  })

  return async (file) => {
    const transactionId = uuid()
    const path = getUploadPath(
      eventAttachmentPath(eventId),
      transactionId,
      file
    )

    await cacheFile({ url: path, file })
    mutate({ file, eventId, transactionId })

    return path
  }
}

/*
 * Earlier versions persisted uploads under the key `uploadFile` with the variables
 * `{ file, path, meta: { transactionId } }`. An upload that was queued offline before
 * the update is restored with those variables and continues here.
 * Remove this when no client can have such an upload queued.
 */
queryClient.setMutationDefaults(['uploadFile'], {
  retry: true,
  retryDelay: 5000,
  mutationFn: async ({
    file,
    path,
    meta
  }: {
    file: File
    path: string
    meta: { transactionId: string }
  }) => {
    const [kind, ownerId] = path.split('/')

    if (kind === 'events') {
      return uploadEventFile({
        file,
        eventId: isTemporaryId(ownerId)
          ? getCreatedEvent(ownerId).id
          : UUID.parse(ownerId),
        transactionId: meta.transactionId
      })
    }

    if (kind === 'users') {
      return uploadUserFile({
        file,
        userId: UUID.parse(ownerId),
        transactionId: meta.transactionId
      })
    }

    throw new Error(`Cannot upload a file to ${path}`)
  },
  meta: { ignoreOutbox: true }
})
