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
import {
  AttachmentPath,
  DocumentPath,
  FileFieldValue
} from '@opencrvs/commons/client'

/**
 * Stores a file that a user selected in a form. Resolves with the value of the
 * file field as soon as the file is in the local cache. The upload continues in the
 * background, so the form can refer to the file while the user is offline.
 */
export type OnUpload = (file: File) => Promise<FileFieldValue>

function getExtension(file: File) {
  return file.name.split('.').pop() ?? ''
}

/** The events service builds the same key from the prefix, the transaction id and the extension. */
export function getUploadPath(
  prefix: AttachmentPath,
  transactionId: string,
  file: File
) {
  return DocumentPath.parse(`${prefix}${transactionId}.${getExtension(file)}`)
}

/** The fields that the presign mutations of the events service take. */
export function getPresignFields(file: File, transactionId: string) {
  return {
    transactionId,
    extension: getExtension(file),
    // Browsers send this type in a form upload when they do not know the file type
    contentType: file.type || 'application/octet-stream',
    contentLength: file.size
  }
}

/** Sends the file to a presigned URL of the object store. */
export async function putFile(
  upload: { url: string; headers: Record<string, string> },
  file: File
) {
  const response = await fetch(upload.url, {
    method: 'PUT',
    headers: upload.headers,
    body: file
  })

  if (!response.ok) {
    throw new Error('File upload failed')
  }
}
