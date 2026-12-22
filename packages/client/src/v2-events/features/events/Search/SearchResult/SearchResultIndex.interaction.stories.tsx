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
import React from 'react'
import { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import {
  footballClubMembershipEvent,
  TENNIS_CLUB_MEMBERSHIP,
  tennisClubMembershipEvent,
  versionedTennisClubMembershipEvent,
  versionedFootballClubMembershipEvent
} from '@opencrvs/commons/client'
import { TRPCProvider, AppRouter } from '@client/v2-events/trpc'
import { ROUTES, routesConfig } from '@client/v2-events/routes'
import { serializeSearchParams } from '../utils'
import { UNFIT_SEARCH_CRITERIA_TOAST_ID } from '../useUnfitSearchCriteriaNotice'
import { SearchResultIndex } from './SearchResultIndex'

const meta: Meta<typeof SearchResultIndex> = {
  title: 'SearchResult/Interaction',
  component: SearchResultIndex,
  decorators: [
    (Story) => (
      <TRPCProvider>
        <Story />
      </TRPCProvider>
    )
  ]
}
export default meta

type Story = StoryObj<typeof SearchResultIndex>

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })]
})

function storyParams(params: Record<string, unknown>) {
  return {
    reactRouter: {
      router: routesConfig,
      initialPath: `${ROUTES.V2.SEARCH_RESULT.buildPath({
        eventType: TENNIS_CLUB_MEMBERSHIP
      })}?${serializeSearchParams({ ...params, eventType: TENNIS_CLUB_MEMBERSHIP })}`
    },
    offline: {
      configs: [tennisClubMembershipEvent, footballClubMembershipEvent]
    },
    msw: {
      handlers: {
        events: [
          tRPCMsw.event.config.get.query(() => [
            versionedTennisClubMembershipEvent,
            versionedFootballClubMembershipEvent
          ]),
          tRPCMsw.event.search.query(() => ({ results: [], total: 0 }))
        ]
      }
    },
    chromatic: { disableSnapshot: true }
  }
}

function playCriterionDropped(label: RegExp): Story['play'] {
  return async ({ canvasElement, step }) => {
    // The toast renders outside the story's root element.
    const page = within(canvasElement.ownerDocument.body)

    await step(
      'A warning says that some criteria no longer apply',
      async () => {
        await page.findByTestId(
          UNFIT_SEARCH_CRITERIA_TOAST_ID,
          {},
          { timeout: 5000 }
        )
      }
    )

    await step('The value is left out of the criteria', async () => {
      await expect(page.queryByText(label)).not.toBeInTheDocument()
    })
  }
}

export const StatusThatIsNoOptionIsDropped: Story = {
  parameters: storyParams({ 'event.status': 'ABC' }),
  play: playCriterionDropped(/Status of record/)
}

export const LocationThatDoesNotExistIsDropped: Story = {
  parameters: storyParams({
    'event.legalStatuses.REGISTERED.createdAtLocation':
      '5f3c2b1a-0d9e-4c8b-a7f6-e5d4c3b2a190'
  }),
  play: playCriterionDropped(/Place of registration/)
}
