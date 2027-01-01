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
import { expect, test } from '@playwright/test'

import { login } from '@e2e/support/helpers'
import { CLIENT_URL, CREDENTIALS } from '@e2e/support/constants'
import {
  expectBirthsTabSelected,
  expectNoBrokenCards
} from '@e2e/support/dashboard/utils'

// Every card on the Births tab, in dashboard grid order. The markdown intro
// card has no title element.
const EXPECTED_CARD_TITLES = [
  'Completeness rate',
  'Birth registration completeness rates by province (children under 1 year of age)',
  'Birth registration completeness rates by district (children under 1 year of age)',
  'Birth registration completeness rates (over time)'
]
const UNTITLED_CARDS = 1 // markdown intro card

test('Completeness dashboard cards render and survive filtering', async ({
  page
}) => {
  await login(page, CREDENTIALS.REGISTRAR)
  await page.goto(`${CLIENT_URL}/performance/dashboard/completeness`)
  const frame = page.frameLocator('iframe')
  const yearFilter = frame.locator('[data-testid="parameter-widget"]', {
    hasText: 'Year'
  })
  // The Year filter has a static list of years in the Metabase dashboard
  // config, so its default can be older than the current calendar year.
  // TODO: https://github.com/opencrvs/opencrvs-core/issues/14877 Make the list
  // and the default follow the current year.
  const defaultYear =
    await test.step('All cards render without errors on the Births tab', async () => {
      await expectBirthsTabSelected(frame)
      await expectNoBrokenCards(frame, EXPECTED_CARD_TITLES, UNTITLED_CARDS)
      await expect(yearFilter).toHaveText(/\d{4}/)
      return Number((await yearFilter.textContent())?.match(/\d{4}/)?.[0])
    })

  await test.step('Year filter does not break any card', async () => {
    // Year options are a single-select list; charts also contain year texts,
    // so target the option's testid.
    const previousYear = defaultYear - 1

    await frame.getByRole('button', { name: 'Year' }).click()
    await frame.getByTestId(`${previousYear}-filter-value`).click()
    await frame.getByRole('button', { name: 'Update filter' }).click()

    await expect(frame.getByText(`Year: ${previousYear}`)).toBeVisible()
    await expectNoBrokenCards(frame, EXPECTED_CARD_TITLES, UNTITLED_CARDS)
  })

  await test.step('Resetting the year filter does not break any card', async () => {
    await yearFilter
      .getByRole('button', { name: /reset filter|clear/i })
      .click()

    await expect(frame.getByText(`Year: ${defaultYear}`)).toBeVisible()
    await expectNoBrokenCards(frame, EXPECTED_CARD_TITLES, UNTITLED_CARDS)
  })
})
