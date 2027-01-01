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
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import { userEvent, within, expect, waitFor } from 'storybook/test'
import {
  ActionType,
  createPrng,
  generateActionDocument,
  generateActionDocuments,
  generateUuid,
  tennisClubMembershipEvent,
  generateTrackingId,
  ActionDocument,
  getCurrentEventState,
  INITIAL_EVENT_CONFIG_VERSION_ID
} from '@opencrvs/commons/client'
import { AppRouter } from '@client/v2-events/trpc'
import { ROUTES, routesConfig } from '@client/v2-events/routes'
import { CACHE_NAME, cacheFile } from '@client/v2-events/cache'
import {
  passiveFileRoute,
  TestImage
} from '@client/v2-events/features/events/fixtures'
import { ReviewDuplicateIndex } from './ReviewDuplicate'

const meta: Meta<typeof ReviewDuplicateIndex> = {
  title: 'Duplicate/Review'
}

export default meta

type Story = StoryObj<typeof ReviewDuplicateIndex>
const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [
    httpLink({
      url: '/api/events'
    })
  ]
})

const prng = createPrng(123123)
const duplicates = [
  {
    id: generateUuid(prng),
    trackingId: generateTrackingId(prng)
  }
]
const actions = [
  generateActionDocument({
    configuration: tennisClubMembershipEvent,
    action: ActionType.CREATE
  }),
  ...generateActionDocuments({
    configuration: tennisClubMembershipEvent,
    action: ActionType.DECLARE,
    defaults: {
      declaration: {
        'applicant.name': {
          firstname: 'Riku',
          surname: 'Rouvila'
        },
        'applicant.dob': '2025-01-23',
        'recommender.name': {
          firstname: 'Euan',
          surname: 'Millar'
        },
        'applicant.address': {
          country: 'FAR',
          addressType: 'DOMESTIC',
          streetLevelDetails: {
            town: 'Example Town',
            residentialArea: 'Example Residential Area',
            street: 'Example Street',
            number: '55',
            zipCode: '123456',
            state: 'Example State',
            district2: 'Example District 2'
          }
        },
        'recommender.none': true
      },
      annotation: {
        'review.comment': 'asdasdasdasdasdasd'
      }
    }
  }),
  generateActionDocument({
    configuration: tennisClubMembershipEvent,
    action: ActionType.DUPLICATE_DETECTED,
    defaults: {
      content: {
        duplicates
      }
    }
  })
]
const markNotDuplicateAction = generateActionDocument({
  configuration: tennisClubMembershipEvent,
  action: ActionType.MARK_AS_NOT_DUPLICATE
}) satisfies ActionDocument

const mockOriginalEvent = {
  trackingId: generateTrackingId(prng),
  configVersionId: INITIAL_EVENT_CONFIG_VERSION_ID,
  type: tennisClubMembershipEvent.id,
  actions,
  createdAt: new Date(Date.now()).toISOString(),
  id: generateUuid(prng),

  updatedAt: new Date(Date.now()).toISOString()
}

const mockDuplicateEvent = {
  trackingId: duplicates[0].trackingId,
  configVersionId: INITIAL_EVENT_CONFIG_VERSION_ID,
  type: tennisClubMembershipEvent.id,
  actions: actions.slice(0, 2),
  createdAt: new Date(Date.now()).toISOString(),
  id: duplicates[0].id,
  updatedAt: new Date(Date.now()).toISOString()
}

export const MarkAsNotDuplicateAndRegister: Story = {
  parameters: {
    mockingDate: new Date(),
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.REVIEW_POTENTIAL_DUPLICATE.buildPath({
        eventId: mockOriginalEvent.id
      })
    },
    chromatic: { disableSnapshot: true },
    offline: {
      events: [mockOriginalEvent, mockDuplicateEvent]
    },
    msw: {
      handlers: {
        events: [
          tRPCMsw.event.actions.duplicate.markNotDuplicate.mutation(() => ({
            ...mockOriginalEvent,
            actions: [...actions, markNotDuplicateAction]
          })),
          // The write refetches the record's by-id search, which must find it.
          tRPCMsw.event.search.query(() => ({
            results: [
              getCurrentEventState(
                {
                  ...mockOriginalEvent,
                  actions: [...actions, markNotDuplicateAction]
                },
                tennisClubMembershipEvent
              )
            ],
            total: 1
          }))
        ]
      }
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Mark as not duplicate', async () => {
      await userEvent.click(
        await canvas.findByRole('button', {
          name: /Not a duplicate/i
        })
      )

      await userEvent.click(
        await canvas.findByRole('button', {
          name: /Confirm/i
        })
      )
    })

    await expect(
      await canvas.findByRole('button', { name: /Action/i })
    ).toBeVisible()
  }
}

const matchesWithDocuments = ['tree', 'fish'].map((name) => {
  const id = generateUuid(prng)
  return {
    id,
    trackingId: generateTrackingId(prng),
    path: `events/${id}/${name}.svg`
  }
})

const recordWithTwoMatches = {
  ...mockOriginalEvent,
  id: generateUuid(prng),
  trackingId: generateTrackingId(prng),
  actions: [
    ...actions.slice(0, 3),
    generateActionDocument({
      configuration: tennisClubMembershipEvent,
      action: ActionType.DUPLICATE_DETECTED,
      defaults: {
        content: {
          duplicates: matchesWithDocuments.map(({ id, trackingId }) => ({
            id,
            trackingId
          }))
        }
      }
    })
  ]
}

const matchEvents = matchesWithDocuments.map(({ id, trackingId, path }) => ({
  ...mockDuplicateEvent,
  id,
  trackingId,
  actions: [
    generateActionDocument({
      configuration: tennisClubMembershipEvent,
      action: ActionType.CREATE
    }),
    ...generateActionDocuments({
      configuration: tennisClubMembershipEvent,
      action: ActionType.DECLARE,
      defaults: {
        declaration: {
          'applicant.image': {
            path,
            originalFilename: path.split('/').pop(),
            type: 'image/svg+xml'
          }
        }
      }
    })
  ]
}))

export const SwitchBetweenMatchesShowsTheirDocuments: Story = {
  loaders: [
    async () => {
      await caches.delete(CACHE_NAME)
      const cache = await caches.open(CACHE_NAME)
      for (const { path } of matchesWithDocuments) {
        await cacheFile(
          {
            url: path,
            file: new File([TestImage.Tree], path, { type: 'image/svg+xml' })
          },
          cache
        )
      }
    }
  ],
  parameters: {
    chromatic: { disableSnapshot: true },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.REVIEW_POTENTIAL_DUPLICATE.buildPath({
        eventId: recordWithTwoMatches.id
      })
    },
    offline: { events: [recordWithTwoMatches, ...matchEvents] },
    msw: { handlers: { files: [passiveFileRoute] } }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    for (const { trackingId, path } of matchesWithDocuments) {
      await step(
        `The comparison with ${trackingId} shows its document`,
        async () => {
          await userEvent.click(
            await canvas.findByRole('button', { name: new RegExp(trackingId) })
          )
          await waitFor(async () => {
            const [, matchViewer] =
              canvasElement.querySelectorAll('#document_section')
            await expect(matchViewer.querySelector('img')).toHaveAttribute(
              'src',
              `/${path}`
            )
          })
        }
      )
    }
  }
}
