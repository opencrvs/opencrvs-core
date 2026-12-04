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
import { useSyncExternalStore } from 'react'
import { useSelector } from 'react-redux'
import { AvailableIcons } from '@opencrvs/commons/client'
import { getUserDetails } from '@client/profile/profileSelectors'

/** DEMO: an advanced search that the user saved as a workqueue. Kept only in localStorage. */
export interface SavedWorkqueue {
  slug: string
  name: string
  icon: AvailableIcons
  eventType: string
  /** URL query string of the search result page. */
  search: string
}

export const SAVED_WORKQUEUE_ICONS: AvailableIcons[] = [
  'Star',
  'Target',
  'MapPin',
  'Clock',
  'Timer',
  'Users',
  'FileSearch',
  'Medal',
  'IdentificationCard',
  'Globe',
  'Stamp',
  'Fingerprint'
]

export function isSavedWorkqueueSlug(slug?: string) {
  return !!slug?.startsWith('saved-')
}

const listeners = new Set<() => void>()
const cache = new Map<string, SavedWorkqueue[]>()

function storageKey(userId: string) {
  return `saved-workqueues:${userId}`
}

function read(userId: string): SavedWorkqueue[] {
  const key = storageKey(userId)
  const cached = cache.get(key)
  if (cached) {
    return cached
  }
  const stored = JSON.parse(
    localStorage.getItem(key) ?? '[]'
  ) as SavedWorkqueue[]
  cache.set(key, stored)
  return stored
}

function write(userId: string, workqueues: SavedWorkqueue[]) {
  const key = storageKey(userId)
  localStorage.setItem(key, JSON.stringify(workqueues))
  cache.set(key, workqueues)
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSavedWorkqueues() {
  const userId = useSelector(getUserDetails)?.id ?? 'anonymous'
  const workqueues = useSyncExternalStore(subscribe, () => read(userId))

  return {
    workqueues,
    save: (workqueue: Omit<SavedWorkqueue, 'slug'>) => {
      const slug = `saved-${Date.now().toString(36)}`
      write(userId, [...read(userId), { ...workqueue, slug }])
      return slug
    },
    remove: (slug: string) =>
      write(
        userId,
        read(userId).filter((workqueue) => workqueue.slug !== slug)
      )
  }
}
