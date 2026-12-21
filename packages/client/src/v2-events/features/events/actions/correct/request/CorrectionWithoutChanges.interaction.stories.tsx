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
import type { Meta, StoryObj } from '@storybook/react-vite'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import { Outlet } from 'react-router-dom'
import { expect, waitFor, within } from 'storybook/test'
import {
  ActionType,
  EventState,
  FieldType,
  tennisClubMembershipEvent,
  defineDeclarationForm,
  generateUuid,
  generateActionDocument,
  generateActionDocuments,
  generateTranslationConfig,
  withDeclaration,
  getDeclaration,
  toVersionedEventConfig,
  INITIAL_EVENT_CONFIG_VERSION_ID
} from '@opencrvs/commons/client'
import { ROUTES } from '@client/v2-events/routes'
import { AppRouter } from '@client/v2-events/trpc'
import { testDataGenerator } from '@client/tests/test-data-generators'
import { localDraftStore } from '@client/v2-events/features/drafts/useDrafts'
import { setEventData, addLocalEventConfig } from '../../../useEvents/api'
import { useEventFormData } from '../../../useEventFormData'
import { router } from './router'
import * as Request from './index'

const meta: Meta<typeof Request.Pages> = {
  title: 'CorrectionRequest/Without changes'
}
export default meta

type Story = StoryObj<typeof Request.Pages>

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })]
})

const SUBMIT_BUTTON = 'Submit correction request'

const eventConfig = withDeclaration(
  {
    ...tennisClubMembershipEvent,
    id: 'death' // use an existing event id, so that permissions to it are in scopes
  },
  defineDeclarationForm({
    ...getDeclaration(tennisClubMembershipEvent),
    pages: [
      {
        id: 'recommender',
        title: generateTranslationConfig('Who is recommending the applicant?'),
        fields: [
          {
            id: 'recommender.name',
            type: FieldType.NAME,
            required: true,
            label: generateTranslationConfig("Recommender's name")
          },
          {
            id: 'recommender.note',
            type: FieldType.TEXT,
            required: false,
            label: generateTranslationConfig('Note')
          }
        ]
      }
    ]
  })
)

const recordedName = { firstname: 'Mohammed', surname: 'Rahim' }

// `recommender.note` is optional and was never filled in the record.
const event = {
  trackingId: generateUuid(),
  configVersionId: INITIAL_EVENT_CONFIG_VERSION_ID,
  type: eventConfig.id,
  id: generateUuid(),
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  actions: [
    generateActionDocument({
      configuration: eventConfig,
      action: ActionType.CREATE
    }),
    ...generateActionDocuments({
      configuration: eventConfig,
      action: ActionType.DECLARE,
      defaults: { declaration: { 'recommender.name': recordedName } }
    }),
    ...generateActionDocuments({
      configuration: eventConfig,
      action: ActionType.REGISTER,
      defaults: { declaration: {} }
    })
  ]
}

const generator = testDataGenerator()

/** Opens the correction summary with `declaration` as the corrected form values. */
function summaryWithDraft(declaration: EventState): Story {
  const draft = generator.event.draft({
    eventId: event.id,
    actionType: ActionType.REQUEST_CORRECTION
  })

  return {
    beforeEach: () => {
      useEventFormData.setState({ formValues: {} })
      localDraftStore.getState().setDraft(null)
      addLocalEventConfig(toVersionedEventConfig(eventConfig))
      setEventData(event.id, event)
    },
    loaders: [
      async () => {
        window.localStorage.setItem(
          'opencrvs',
          generator.user.token.registrationAgent
        )
        // Avoid flaky state leakage when running stories in parallel
        await new Promise((r) => setTimeout(r, 50))
      }
    ],
    parameters: {
      mockingDate: new Date(),
      offline: {
        drafts: [{ ...draft, action: { ...draft.action, declaration } }]
      },
      reactRouter: {
        router: {
          path: '/',
          element: <Outlet />,
          children: [router]
        },
        initialPath: ROUTES.V2.EVENTS.REQUEST_CORRECTION.SUMMARY.buildPath({
          eventId: event.id
        })
      },
      msw: {
        handlers: {
          events: [
            tRPCMsw.event.config.get.query(() => [
              toVersionedEventConfig(eventConfig)
            ])
          ],
          event: [
            tRPCMsw.event.get.query(() => event),
            tRPCMsw.event.search.query(() => ({ results: [], total: 0 }))
          ]
        }
      }
    }
  }
}

export const DisabledWhenNothingChanged: Story = {
  ...summaryWithDraft({ 'recommender.name': recordedName }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await waitFor(async () =>
      expect(canvas.getByRole('button', { name: SUBMIT_BUTTON })).toBeVisible()
    )
    await expect(
      canvas.getByRole('button', { name: SUBMIT_BUTTON })
    ).toBeDisabled()
  }
}

export const DisabledWhenOptionalFieldWasFilledAndCleared: Story = {
  // A field that was filled and then cleared holds '' in the form.
  ...summaryWithDraft({
    'recommender.name': recordedName,
    'recommender.note': ''
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await waitFor(async () =>
      expect(canvas.getByRole('button', { name: SUBMIT_BUTTON })).toBeVisible()
    )
    await expect(
      canvas.getByRole('button', { name: SUBMIT_BUTTON })
    ).toBeDisabled()
  }
}

export const EnabledWhenAFieldChanged: Story = {
  ...summaryWithDraft({
    'recommender.name': { firstname: 'Mohammed', surname: 'Karim' }
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await waitFor(async () =>
      expect(canvas.getByRole('button', { name: SUBMIT_BUTTON })).toBeVisible()
    )
    await expect(
      canvas.getByRole('button', { name: SUBMIT_BUTTON })
    ).toBeEnabled()
  }
}
