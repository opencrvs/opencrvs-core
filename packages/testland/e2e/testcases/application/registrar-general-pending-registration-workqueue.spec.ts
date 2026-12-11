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

import { CREDENTIALS } from '@e2e/support/constants'

import { formatV2ChildName } from '@e2e/support/birth/helpers'
import { createDeclaration } from '@e2e/support/test-data/birth-declaration'
import { createDeclaration as createDeathDeclaration } from '@e2e/support/test-data/death-declaration'
import { getToken, login, validateActionMenuButton } from '@e2e/support/helpers'
import { openRecordByTitle } from '@e2e/support/print-certificate/birth/helpers'
import { ensureAssignedToUser } from '@e2e/support/utils'
import { ActionType } from '@opencrvs/toolkit/events'

test("Registar General's 'Pending registration' -workqueue", async ({
  page
}) => {
  let embassyDeclarationChildName: string
  let registrarDeclarationChildName: string
  let embassyDeathDeceasedName: string

  await test.step('Declare a birth by Embassy Official', async () => {
    const token = await getToken(CREDENTIALS.EMBASSY_OFFICIAL)

    const res = await createDeclaration(token, undefined, ActionType.DECLARE)
    embassyDeclarationChildName = formatV2ChildName(res.declaration)
  })

  await test.step('Declare a death by Embassy Official', async () => {
    const token = await getToken(CREDENTIALS.EMBASSY_OFFICIAL)

    const res = await createDeathDeclaration(
      token,
      undefined,
      ActionType.DECLARE
    )
    const { firstname, surname } = res.declaration['deceased.name']
    embassyDeathDeceasedName = `${firstname} ${surname}`
  })

  await test.step('Declare a birth by Registrar', async () => {
    const token = await getToken(CREDENTIALS.REGISTRAR)

    const res = await createDeclaration(token, undefined, ActionType.DECLARE)
    registrarDeclarationChildName = formatV2ChildName(res.declaration)
  })

  await test.step('Login as Registrar General', async () => {
    await login(page, CREDENTIALS.REGISTRAR_GENERAL)
  })

  await test.step("Navigate to 'Pending registration' -workqueue", async () => {
    await page.getByText('Pending registration').click()
  })

  await test.step("Record declared by Embassy Official should show up on Registrar Generals 'Pending registration' -workqueue", async () => {
    await expect(
      page.getByRole('button', { name: embassyDeclarationChildName })
    ).toBeVisible()
  })

  await test.step("Record declared by Registrar should not show up on Registrar Generals 'Pending registration' -workqueue", async () => {
    await expect(
      page.getByRole('button', { name: registrarDeclarationChildName })
    ).not.toBeVisible()
  })

  await test.step('Registrar General can register the death declared by Embassy Official', async () => {
    await openRecordByTitle(page, embassyDeathDeceasedName)
    await ensureAssignedToUser(page, CREDENTIALS.REGISTRAR_GENERAL)
    await validateActionMenuButton(page, 'Register')
  })
})
