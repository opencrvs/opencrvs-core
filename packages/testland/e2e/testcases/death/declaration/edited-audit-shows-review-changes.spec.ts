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
import { test, expect } from '@playwright/test'
import {
  drawSignature,
  goToSection,
  login,
  signReview,
  switchEventTab,
  triggerDeclarationAction
} from '@e2e/support/helpers'
import { faker } from '@faker-js/faker'
import { CREDENTIALS } from '@e2e/support/constants'
import { ensureAssignedToUser, selectAction } from '@e2e/support/utils'
import { openRecordByTitle } from '@e2e/support/print-certificate/birth/helpers'

/**
 * Regression test for https://github.com/opencrvs/opencrvs-core/issues/14701
 */
test('Edited audit dialog shows changes to the comment and the signature', async ({
  page
}) => {
  const deceasedName = `${faker.person.firstName('male')} ${faker.person.lastName('male')}`
  const originalComment = faker.lorem.sentence()
  const editedComment = faker.lorem.sentence()

  await test.step('Login as Hospital official', async () => {
    await login(page, CREDENTIALS.HOSPITAL_OFFICIAL)
  })

  await test.step('Notify a death with a comment and a signature', async () => {
    await page.click('#header-new-event')
    await page.getByLabel('Death').click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()

    const [firstname, surname] = deceasedName.split(' ')
    await page.locator('#firstname').fill(firstname)
    await page.locator('#surname').fill(surname)

    await goToSection(page, 'review')
    await signReview(page, originalComment)
    await triggerDeclarationAction(page, 'Notify')
  })

  await test.step('Edit the comment and sign again', async () => {
    await page.getByTestId('navigation_workqueue_recent').click()
    await openRecordByTitle(page, deceasedName)
    await ensureAssignedToUser(page, CREDENTIALS.HOSPITAL_OFFICIAL)
    await selectAction(page, 'Edit')

    await page.locator('#review____comment').fill(editedComment)

    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByRole('button', { name: 'Sign', exact: true }).click()
    await drawSignature(page, 'review____signature_canvas_element', false)
    await page
      .locator('#review____signature_modal')
      .getByRole('button', { name: 'Apply' })
      .click()
    await expect(page.getByRole('dialog')).not.toBeVisible()

    await triggerDeclarationAction(page, 'Notify with edits')
  })

  await test.step('Edited audit dialog lists the comment and the signature', async () => {
    await page.getByTestId('navigation_workqueue_recent').click()
    await openRecordByTitle(page, deceasedName)
    await ensureAssignedToUser(page, CREDENTIALS.HOSPITAL_OFFICIAL)
    await switchEventTab(page, 'Audit')
    await page.getByRole('button', { name: 'Edited', exact: true }).click()

    const dialog = page.getByTestId('event-history-modal')
    await expect(dialog.getByText(originalComment)).toBeVisible()
    await expect(dialog.getByText(editedComment)).toBeVisible()
    await expect(dialog.getByText('Signature of informant')).toBeVisible()
  })
})
