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
  userAttachmentPath,
  UUID
} from '@opencrvs/commons/client'
import { ensureFreshAccessToken } from '@client/utils/authUtils'
import { cacheFile } from '@client/v2-events/cache'
import { queryClient, trpcClient } from '@client/v2-events/trpc'
import { getPresignFields, getUploadPath, OnUpload, putFile } from './upload'

interface UserFileUpload {
  file: File
  userId: UUID
  transactionId: string
}

/**
 * Asks the events service for a presigned URL and sends the file to the object
 * store. The events service checks that the user may upload files for the
 * user, so the URL is requested again on each retry.
 */
export async function uploadUserFile({
  file,
  userId,
  transactionId
}: UserFileUpload): Promise<DocumentPath> {
  await ensureFreshAccessToken()

  const upload = await trpcClient.attachments.presignUserUpload.mutate({
    ...getPresignFields(file, transactionId),
    userId
  })

  await putFile(upload, file)

  return upload.path
}

const USER_FILE_UPLOAD_MUTATION_KEY = ['uploadUserFile']

/* The mutation function must be registered here, so that an upload restored after a reload can continue. */
queryClient.setMutationDefaults(USER_FILE_UPLOAD_MUTATION_KEY, {
  retry: true,
  retryDelay: 5000,
  mutationFn: uploadUserFile,
  meta: { ignoreOutbox: true }
})

/** Gives the functions that store the files of a user, e.g. their avatar or their signature. */
export function useUserFileUpload(userId: UUID): {
  onUpload: OnUpload
  /** Resolves with the path of the file when the object store has the file. */
  uploadAndWait: (file: File) => Promise<DocumentPath>
} {
  const { mutate, mutateAsync } = useMutation<
    DocumentPath,
    Error,
    UserFileUpload
  >({
    mutationKey: USER_FILE_UPLOAD_MUTATION_KEY
  })

  return {
    onUpload: async (file) => {
      const transactionId = uuid()
      const path = getUploadPath(
        userAttachmentPath(userId),
        transactionId,
        file
      )

      await cacheFile({ url: path, file })
      mutate({ file, userId, transactionId })

      return path
    },
    uploadAndWait: async (file) =>
      mutateAsync({ file, userId, transactionId: uuid() })
  }
}
