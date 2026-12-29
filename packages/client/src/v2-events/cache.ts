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

import { useEffect, useSyncExternalStore } from 'react'
import {
  DocumentPath,
  FullDocumentPath,
  parseDocumentPath,
  UUID
} from '@opencrvs/commons/client'
import { isExpectedAccessError, trpcClient } from '@client/v2-events/trpc'

/* Must match the one defined src-sw.ts */
export const CACHE_NAME = 'workbox-runtime'

/**
 * Converts a DocumentPath to an absolute URL suitable for use in `src` attributes,
 * `fetch()` calls, and other URL contexts in the browser.
 *
 * DocumentPath is a relative path (e.g. "events/eventId/file.jpg").
 * Browsers resolve relative URLs against the current page URL, which would be incorrect.
 * Files are stored in the service worker cache under their absolute path (with a leading "/"),
 * so rendering must use the same form to get a cache hit from the service worker.
 *
 * @see cacheFile — stores files under the same normalized URL format.
 */
export function toFileUrl(path: DocumentPath): string {
  return path.startsWith('/') ? path : `/${path}`
}

export async function fetchFileFromUrl(
  externalUrl: string,
  filename: string,
  signal?: AbortSignal
): Promise<File | undefined> {
  const res = await fetch(externalUrl, { signal })

  if (!res.ok) {
    // eslint-disable-next-line no-console
    console.error(
      `Failed to fetch file from URL: ${externalUrl}. Status: ${res.status} ${res.statusText}`
    )

    return undefined
  }

  const blob = await res.blob()

  return new File([blob], filename, { type: blob.type })
}

interface PendingDownload {
  promise: Promise<void>
  /** Aborts the download, so that it does not cache the file. */
  cancel: () => void
}

/** Downloads in progress by file URL, so that a second call waits for them instead of downloading again. */
const pendingDownloads = new Map<string, PendingDownload>()
const downloadListeners = new Set<() => void>()

function fileKey(path: string) {
  return toFileUrl(path as DocumentPath)
}

function notifyDownloadListeners() {
  downloadListeners.forEach((listener) => listener())
}

function subscribeToDownloads(listener: () => void) {
  downloadListeners.add(listener)
  return () => {
    downloadListeners.delete(listener)
  }
}

/** Stops a download in progress from caching the file, and lets a new download start for it. */
function cancelDownload(url: string) {
  pendingDownloads.get(url)?.cancel()
  pendingDownloads.delete(url)
  notifyDownloadListeners()
}

/** Returns true while any of the files is downloading. */
export function useIsDownloading(paths: (DocumentPath | FullDocumentPath)[]) {
  return useSyncExternalStore(subscribeToDownloads, () =>
    paths.some((path) => pendingDownloads.has(fileKey(path)))
  )
}

/**
 * The number of background downloads at the same time. Downloads share the
 * bandwidth, so with more downloads each file takes longer.
 */
const MAX_BACKGROUND_DOWNLOADS = 2

interface QueuedDownload {
  key: string
  run: () => Promise<void>
}

/** Downloads that wait to start, in the order of the requests. */
const queuedDownloads: QueuedDownload[] = []
let activeDownloads = 0

/** The downloads with a higher priority by key, with the number of callers that prioritize each one. */
const higherPriorities = new Map<string, number>()

/** A download with a higher priority starts at once. The other downloads wait until fewer than MAX_BACKGROUND_DOWNLOADS run. */
function startQueuedDownloads() {
  const startQueuedDownload = (download: QueuedDownload) => {
    queuedDownloads.splice(queuedDownloads.indexOf(download), 1)
    activeDownloads++
    void download.run().finally(() => {
      activeDownloads--
      startQueuedDownloads()
    })
  }

  queuedDownloads
    .filter(({ key }) => higherPriorities.has(key))
    .forEach(startQueuedDownload)

  while (
    activeDownloads < MAX_BACKGROUND_DOWNLOADS &&
    queuedDownloads.length > 0
  ) {
    startQueuedDownload(queuedDownloads[0])
  }
}

/** Gives the download a higher priority, and returns a function that removes it. */
function prioritize(key: string) {
  higherPriorities.set(key, (higherPriorities.get(key) ?? 0) + 1)
  startQueuedDownloads()

  return () => {
    const callers = (higherPriorities.get(key) ?? 1) - 1
    if (callers > 0) {
      higherPriorities.set(key, callers)
    } else {
      higherPriorities.delete(key)
    }
  }
}

/**
 * Returns true while the file downloads. The file is on the screen, so it
 * does not wait for the background downloads.
 */
export function useIsShownFileDownloading(
  path: DocumentPath | FullDocumentPath
) {
  useEffect(() => prioritize(fileKey(path)), [path])
  return useIsDownloading([path])
}

/**
 *
 * @returns global file cache.
 */
async function findFileCache() {
  const cacheKeys = await caches.keys()
  const cacheKey = cacheKeys.find((key) => key.startsWith(CACHE_NAME))

  if (!cacheKey) {
    // eslint-disable-next-line no-console
    console.error(
      `Cache ${CACHE_NAME} not found. Is service worker running properly?`
    )
    return null
  }

  return caches.open(cacheKey)
}

/**
 * Sets file to **BROWSER** cache with given filename.
 * Normalizes url to an absolute path (prepends / if missing).
 * @see CACHE_NAME
 */
export async function cacheFile(
  { url, file }: { url: string; file: File },
  cache?: Cache
) {
  const normalizedUrl = toFileUrl(url as DocumentPath)
  const temporaryBlob = new Blob([file], { type: file.type })

  const cachetoUse = cache ?? (await findFileCache())

  return cachetoUse?.put(
    normalizedUrl,
    new Response(temporaryBlob, { headers: { 'Content-Type': file.type } })
  )
}

/**
 * Removes given file from the **BROWSER** cache.
 * Normalizes the path to an absolute URL (prepends / if missing).
 * @see CACHE_NAME
 */
export async function removeCached(filename: DocumentPath) {
  const normalizedUrl = toFileUrl(filename)

  // A download in progress must not cache the file again after the removal.
  cancelDownload(normalizedUrl)

  const cache = await findFileCache()

  return cache?.delete(normalizedUrl, {
    ignoreSearch: true
  })
}

export async function ensureCacheExists(cacheName: string) {
  const cacheNames = await caches.keys()
  if (!cacheNames.includes(cacheName)) {
    await caches.open(cacheName)
    // eslint-disable-next-line no-console
    console.log(`Cache "${cacheName}" created.`)
  } else {
    // eslint-disable-next-line no-console
    console.log(`Cache "${cacheName}" already exists.`)
  }
}

export async function getCache(cacheName: string) {
  const cacheKeys = await caches.keys()
  const cacheKey = cacheKeys.find((key) => key === cacheName)

  if (!cacheKey) {
    throw new Error(
      `Cache ${cacheName} not found. Is service worker running properly?`
    )
  }

  return caches.open(cacheKey)
}

/**
 * The record or user whose files are signed together. The server signs every
 * file the owner names in one call, keyed by the path it stores.
 */
export type FileOwner = { eventId: UUID } | { userId: UUID }

async function presignOwnerFiles(
  owner: FileOwner
): Promise<Record<string, string>> {
  if ('eventId' in owner) {
    return await trpcClient.event.files.presign.query({
      eventId: owner.eventId
    })
  }

  return await trpcClient.user.files.presign.query({ userIds: [owner.userId] })
}

/**
 * The owner named by an `events/{eventId}/` or `users/{userId}/` path. A
 * pre-2.0 key names neither, so it can only be cached with its record.
 */
function getFileOwner(path: string): FileOwner | undefined {
  const file = parseDocumentPath(path)

  if (file?.kind === 'event') {
    return { eventId: file.eventId }
  }

  if (file?.kind === 'user') {
    return { userId: file.userId }
  }

  return undefined
}

/**
 *
 * returns already cached file urls in absolute format.
 */
async function getCachedUrls(cache: Cache) {
  const requests = await cache.keys()
  return new Set(requests.map((req) => req.url))
}

function toAbsoluteUrl(url: string) {
  return new URL(url, window.location.origin).href
}

/**
 * Downloads each path from its presigned URL and caches it under the path.
 * Paths the server didn't sign are skipped.
 */
async function cachePresigned(
  urls: Record<string, string>,
  paths: string[],
  cache?: Cache,
  signal?: AbortSignal
) {
  await Promise.all(
    paths.map(async (path) => {
      const presignedUrl = urls[path] as string | undefined

      if (!presignedUrl) {
        return
      }

      const file = await fetchFileFromUrl(presignedUrl, path, signal)

      if (file && !signal?.aborted) {
        await cacheFile({ url: path, file }, cache)
      }
    })
  )
}

function warnUnlessExpected(error: unknown) {
  if (!isExpectedAccessError(error)) {
    // eslint-disable-next-line no-console
    console.warn('Failed to precache file', error)
  }
}

/**
 * Re-signs and caches one file, even if it is cached already. Useful in
 * manual retries. The file is signed through the record or user its path
 * names; a path that names neither is left as it is.
 * @see precacheFiles for "intelligent" fetching.
 */
export async function precacheFile(path: DocumentPath | FullDocumentPath) {
  const owner = getFileOwner(path)

  if (!owner) {
    return
  }

  try {
    await cachePresigned(await presignOwnerFiles(owner), [path])
  } catch (error) {
    warnUnlessExpected(error)
  }
}

/**
 * Queues the downloads of the files, with one presign call. Each file stays in pendingDownloads
 * until that file is cached, so a view that needs one file does not wait for the others.
 */
function startDownload(paths: string[], owner: FileOwner, cache: Cache) {
  const urls = presignOwnerFiles(owner).catch(
    (error): Record<string, string> => {
      warnUnlessExpected(error)
      return {}
    }
  )

  paths.forEach((path) => {
    const key = fileKey(path)
    const controller = new AbortController()

    let finish!: () => void

    const entry: PendingDownload = {
      promise: new Promise<void>((resolve) => {
        finish = resolve
      }),
      cancel: () => controller.abort()
    }

    queuedDownloads.push({
      key,
      run: async () => {
        try {
          if (!controller.signal.aborted) {
            await cachePresigned(await urls, [path], cache, controller.signal)
          }
        } catch (error) {
          if (!controller.signal.aborted) {
            warnUnlessExpected(error)
          }
        } finally {
          // A removal can let a newer download take this path.
          if (pendingDownloads.get(key) === entry) {
            pendingDownloads.delete(key)
            notifyDownloadListeners()
          }
          finish()
        }
      }
    })

    pendingDownloads.set(key, entry)
  })

  notifyDownloadListeners()
  startQueuedDownloads()
}

async function downloadMissingFiles(
  paths: (DocumentPath | FullDocumentPath)[],
  owner: FileOwner
) {
  const cache = await findFileCache()

  if (!cache) {
    return
  }

  const cachedUrls = await getCachedUrls(cache)

  const missingFiles = paths.filter(
    (path) => !cachedUrls.has(toAbsoluteUrl(path))
  )

  const filesToDownload = missingFiles.filter(
    (path) => !pendingDownloads.has(fileKey(path))
  )

  if (filesToDownload.length > 0) {
    startDownload(filesToDownload, owner, cache)
  }

  await Promise.all(
    missingFiles.map(
      async (path) => pendingDownloads.get(fileKey(path))?.promise
    )
  )
}

/**
 * Precaches the owner's files that are not cached already, signing them in
 * one call, and only when at least one is missing.
 * With `inBackground`, the files wait for the other background downloads.
 * Without it, the caller needs the files now, and they start at once.
 * @see precacheFile for undiscriminated fetching and re-caching.
 */
export async function precacheFiles(
  paths: (DocumentPath | FullDocumentPath)[],
  owner: FileOwner,
  { inBackground = false } = {}
) {
  if (paths.length === 0) {
    return
  }

  const releasePriorities = inBackground
    ? []
    : paths.map((path) => prioritize(fileKey(path)))

  try {
    await downloadMissingFiles(paths, owner)
  } finally {
    releasePriorities.forEach((release) => release())
  }
}

/**
 * Resolves when the file is in the cache: at once when it is cached already,
 * after a download in progress, or after a new download.
 */
export async function ensureFileCached(path: DocumentPath | FullDocumentPath) {
  const owner = getFileOwner(path)

  if (owner) {
    return precacheFiles([path], owner)
  }

  await pendingDownloads.get(fileKey(path))?.promise
}

/**
 * Precaches the avatars of several users (e.g. a list's) that are not cached
 * already, signing them in one call. Signatures are left out: a list shows
 * none, and they would otherwise land on the device of everyone who may read
 * those users.
 */
export async function precacheUserAvatars(userIds: UUID[]) {
  if (userIds.length === 0) {
    return
  }

  const cache = await findFileCache()

  if (!cache) {
    return
  }

  try {
    const urls = await trpcClient.user.files.presign.query({
      userIds,
      avatarsOnly: true
    })
    const cachedUrls = await getCachedUrls(cache)
    const missingFiles = Object.keys(urls).filter(
      (path) => !cachedUrls.has(toAbsoluteUrl(path))
    )

    await cachePresigned(urls, missingFiles, cache)
  } catch (error) {
    warnUnlessExpected(error)
  }
}
