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
import { Locator, Page, expect } from '@playwright/test'
import { CLIENT_URL } from './constants'
import { isMobile } from './mobile-helpers'
import { getEventIdFromUrl, waitForActionResponses } from './helpers'

// tRPC route fragments fired when confirming a correction action. The same
// approve endpoint backs both "approve a request" and "make a direct correction".
const CORRECTION_ACTION_URL = {
  approve: 'event.actions.correction.approve',
  reject: 'event.actions.correction.reject'
} as const

/**
 * Waits for the API responses a correction action fires. The `confirmAction`
 * callback should contain the interaction that fires the action.
 *
 * @param actionType selects the endpoint to wait for ('approve' backs both
 *   approving a request and making a direct correction).
 * @param confirmAction fires the action (e.g. clicks the "Confirm" button).
 */
export async function waitForCorrectionAction(
  page: Page,
  actionType: keyof typeof CORRECTION_ACTION_URL,
  confirmAction: () => Promise<void>
) {
  const urls: string[] = [CORRECTION_ACTION_URL[actionType]]

  await waitForActionResponses(page, urls, confirmAction)
}

type Workqueue =
  | 'Outbox'
  | 'Drafts'
  | 'Assigned to you'
  | 'Recent'
  | 'Notifications'
  | 'Potential duplicate'
  | 'Pending updates'
  | 'Pending attestation'
  | 'Pending approval'
  | 'Escalated'
  | 'Pending feedback'
  | 'Pending registration'
  | 'Pending external validation'
  | 'Pending certification'
  | 'Pending issuance'
  | 'Pending corrections'
  | 'Team'
  | 'Organisation'

export async function navigateToWorkqueue(page: Page, workqueue: Workqueue) {
  if (isMobile(page)) {
    await page.goto(CLIENT_URL)
    await page.getByRole('button', { name: 'Toggle menu', exact: true }).click()
  }

  await page.getByRole('button', { name: workqueue }).click()
}

export async function selectAction(
  page: Page,
  action:
    | 'Print'
    | 'Declare'
    | 'Validate'
    | 'Review'
    | 'Register'
    | 'Assign'
    | 'Unassign'
    | 'Delete'
    | 'Correct'
    | 'Archive'
    | 'Unarchive'
    | 'Reject'
    | 'Review correction request'
    | 'Approve'
    | 'Edit'
    | 'Escalate'
    | 'Attest'
    | 'Registrar general feedback'
    | 'Provincial registrar feedback'
    | 'Revoke registration'
    | 'Reinstate registration'
    | 'Update'
    | 'Issue certified copy'
    | 'Review potential duplicates'
    | 'Seal'
    | 'Unseal'
) {
  await page.getByRole('button', { name: 'Action', exact: true }).click()

  if (isMobile(page)) {
    await page.locator('#page-title').getByText(action, { exact: true }).click()
    return
  }

  await page
    .locator('#action-Dropdown-Content')
    .getByText(action, { exact: true })
    .click()
}

const usernameToFullNameMap = {
  'k.cwalya': 'Kalusha Cwalya',
  'h.habazoka': 'Hakainde Habazoka',
  'k.bwalya': 'Kalusha Bwalya',
  'g.phiri': 'Gift Phiri',
  'f.katongo': 'Felix Katongo',
  'm.simbaya': 'Mapalo Simbaya',
  'v.katongo': 'Velix Katongo',
  'k.mweene': 'Kennedy Mweene',
  'v.mweene': 'Venedy Mweene',
  'm.owen': 'Mitchel Owen',
  'c.lungu': 'Chipo Lungu',
  'n.siame': 'Njavwa Siame',
  'j.campbell': 'Jonathan Campbell',
  'e.mayuka': 'Emmanuel Mayuka',
  'm.musonda': 'Mutale Musonda',
  't.mwila': 'Toukira Mwila',
  'a.nala': 'Amara Nala',
  'j.banda': 'Joseph Banda'
} as const
/**
 *
 * Ensures that the record is assigned to the user and it is reflected in the event summary.
 *
 * @param username name of the user record is assigned. Used for assertion after assignment. Checking absence of something will burn the whole timeout in CI.
 * @param options.timeout overrides the default expect timeout for the final assignment assertion.
 */
export async function ensureAssignedToUser(
  page: Page,
  username: keyof typeof usernameToFullNameMap,
  options?: { timeout?: number }
) {
  return ensureAssignedToFullName(
    page,
    usernameToFullNameMap[username],
    options
  )
}

export async function ensureAssignedToFullName(
  page: Page,
  userFullName: string,
  options?: { timeout?: number }
) {
  /* A value renders as bare text; only a placeholder or bar adds an element. */
  const assignedTo = page.getByTestId('assignedTo-value')

  // Wait for the value to actually render before deciding
  await assignedTo.waitFor({ state: 'visible' })

  if (await assignedTo.filter({ hasText: userFullName }).isVisible()) {
    return
  }

  const eventId = getEventIdFromUrl(page)

  await page.getByRole('button', { name: 'Action', exact: true }).click()

  const assignAction = page
    .locator('#action-Dropdown-Content li')
    .filter({ hasText: new RegExp(`^Assign$`, 'i') })
    .first()

  await assignAction.waitFor({ state: 'visible' })
  await assignAction.click()

  await waitForActionResponses(
    page,
    ['event.actions.assignment.assign'],
    async () =>
      await page.getByRole('button', { name: 'Assign', exact: true }).click(),
    eventId
  )

  // Wait for the assignment API call to complete and the UI to update.

  await expect(assignedTo).toContainText(userFullName, {
    timeout: options?.timeout
  })
}

export async function expectInUrl(page: Page, assertionString: string) {
  await expect(page).toHaveURL((url) =>
    decodeURIComponent(url.toString()).includes(assertionString)
  )
}

export async function selectLocationOption(page: Page, locationName: string) {
  await page
    .locator('[id^="locationOption"]')
    .getByText(locationName, { exact: true })
    .click()
}

export async function type(page: Page, locator: string, text: string) {
  await page.locator(locator).fill(text)
  await page.locator(locator).blur()
}

/**
 * Reads values from the `keyvaluepairs` store of the client's `OpenCRVS`
 * IndexedDB database. With a key, it reads only that value. Without a key, it
 * reads all values. If the database or the store does not exist yet, or a read
 * fails, it returns an empty list, so that `expect.poll` tries again. It does
 * not create the database, and it closes the connection after each read.
 */
async function readKeyValuePairs(page: Page, key?: string) {
  return page.evaluate(
    (storeKey) =>
      new Promise<unknown[]>((resolve) => {
        const request = indexedDB.open('OpenCRVS')

        request.onupgradeneeded = () => request.transaction?.abort()
        request.onerror = () => resolve([])
        request.onsuccess = () => {
          const db = request.result
          const finish = (values: unknown[]) => {
            db.close()
            resolve(values)
          }

          if (!db.objectStoreNames.contains('keyvaluepairs')) {
            finish([])
            return
          }

          const store = db
            .transaction('keyvaluepairs')
            .objectStore('keyvaluepairs')
          const read =
            storeKey === undefined ? store.getAll() : store.get(storeKey)

          read.onsuccess = () =>
            finish(storeKey === undefined ? read.result : [read.result])
          read.onerror = () => finish([])
        }
      }),
    key
  )
}

/**
 * The client saves form edits to IndexedDB asynchronously, so reloading right
 * after typing can lose them. Call this before `page.reload()`.
 */
export async function waitForLocalDraftToContain(page: Page, text: string) {
  const readLocalDraft = async () => {
    const [draft] = await readKeyValuePairs(page, 'local-drafts')
    return String(draft ?? '')
  }

  await expect.poll(readLocalDraft).toContain(text)
}

/**
 * The client saves the query cache to IndexedDB with a 250 ms throttle. If
 * the page reloads before that write, the restored cache has no `event.get`
 * entry for the event, and the action page cannot open the record. Call this
 * before `page.reload()` on an action page that has an event ID in its URL.
 * See `throttlePersister` in core.
 *
 * A new declaration opens under a temporary `tmp-<uuid>` ID. When
 * `event.create` succeeds, the client replaces it in the URL with the real ID.
 * The poll reads the URL again on each try, so it waits for the real ID.
 */
export async function waitForPersistedEvent(page: Page) {
  const isEventPersisted = async () => {
    if (page.url().includes('/tmp-')) {
      return false
    }
    const eventId = getEventIdFromUrl(page)
    const entries = await readKeyValuePairs(page)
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
      // Only tRPC keys start with a path array. Skip the other keys.
      return (
        Array.isArray(path) &&
        path.join('.') === 'event.get' &&
        options?.input?.eventId === eventId &&
        state.status === 'success'
      )
    })
  }

  await expect.poll(isEventPersisted, { timeout: 15_000 }).toBe(true)
}

export const assertTexts = async ({
  root,
  texts,
  locator,
  testId
}: {
  root: Page | Locator
  texts: string[]
  locator?: string
  testId?: string
}) => {
  for (const text of texts) {
    if (locator) {
      await expect(root.locator(locator).getByText(text)).toBeVisible()
    } else if (testId) {
      await expect(root.getByTestId(testId).getByText(text)).toBeVisible()
    } else {
      await expect(root.getByText(text)).toBeVisible()
    }
  }
}
