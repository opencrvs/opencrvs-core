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

import { Meta, StoryObj } from '@storybook/react-vite'
import React from 'react'
import { expect, waitFor, within } from 'storybook/test'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import { UserAuditHistory } from './UserAuditHistory'
import {
  ActionType,
  TENNIS_CLUB_MEMBERSHIP,
  TestUserRole,
  VersionedEventConfig,
  versionedTennisClubMembershipEvent
} from '@opencrvs/commons/client'

import { AppRouter, TRPCProvider } from '../../v2-events/trpc'
import { handlers } from '../../../.storybook/default-request-handlers'

const meta: Meta<typeof UserAuditHistory> = {
  title: 'UserAudit/UserAuditHistory',
  component: UserAuditHistory,
  parameters: {
    userRole: TestUserRole.enum.LOCAL_REGISTRAR
  },
  decorators: [
    (Story) => (
      <TRPCProvider>
        <Story />
      </TRPCProvider>
    )
  ]
}

export default meta
type Story = StoryObj<typeof UserAuditHistory>

export const WithRecordReadScope: Story = {}

export const WithoutRecordReadScope: Story = {
  parameters: {
    userRole: TestUserRole.enum.LOCAL_SYSTEM_ADMIN
  }
}

/**
 * Regression test for: audit action labels wrap onto several lines in the narrow
 * action column, so their text must stay left aligned instead of inheriting the
 * alignment of the surrounding table cell.
 */
export const ActionLinksAreLeftAligned: Story = {
  tags: ['link-alignment-regression'],
  parameters: {
    chromatic: { disableSnapshot: true }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Wait for the audit list to load', async () => {
      await canvas.findByText('Logged out')
    })

    await step('Audit action link renders its text left aligned', async () => {
      const actionLink = await canvas.findByRole('button', {
        name: 'Logged out'
      })

      await waitFor(() =>
        expect(getComputedStyle(actionLink).textAlign).toBe('left')
      )
    })
  }
}

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })]
})

const [base] = versionedTennisClubMembershipEvent.versions

/** Only v1 has the ESCALATE custom action. v2 is in effect today. */
const eventWithCustomActionOfOlderVersion: VersionedEventConfig = {
  ...versionedTennisClubMembershipEvent,
  versions: [
    { ...base, id: 'v1' },
    {
      ...base,
      id: 'v2',
      effectiveFrom: '2020-01-01',
      actions: base.actions.filter(({ type }) => type !== ActionType.CUSTOM)
    }
  ]
}

export const CustomActionOfOlderVersionShowsLabel: Story = {
  parameters: {
    chromatic: { disableSnapshot: true },
    // The offline cache holds single-version configs only, so the configs come from msw.
    offline: { configs: [], events: [] },
    msw: {
      handlers: {
        events: [
          tRPCMsw.event.config.get.query(() => [
            eventWithCustomActionOfOlderVersion
          ])
        ],
        user: [
          tRPCMsw.user.audit.list.query((input) => ({
            results: [
              {
                id: '1',
                clientId: input.userId,
                clientType: 'user' as const,
                operation: 'event.actions.custom.request',
                requestData: {
                  eventId: 'ea2d18f5-d6e7-4d18-a323-a2407b61b7fe',
                  actionType: ActionType.CUSTOM,
                  customAction: 'ESCALATE',
                  eventType: TENNIS_CLUB_MEMBERSHIP,
                  trackingId: 'BSK4XRC',
                  transactionId: 'a2407b61b7fe-ea2d18f5-d6e7-4d18-a323'
                },
                createdAt: new Date().toISOString()
              }
            ],
            total: 1
          })),
          ...handlers.user
        ]
      }
    }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await expect(
      await canvas.findByRole(
        'button',
        { name: 'Escalated' },
        { timeout: 5000 }
      )
    ).toBeVisible()
    await expect(canvas.queryByText('ESCALATE')).not.toBeInTheDocument()
  }
}

export const PasswordResetByAdminShowsResetPassword: Story = {
  parameters: {
    chromatic: { disableSnapshot: true },
    msw: {
      handlers: {
        user: [
          tRPCMsw.user.audit.list.query((input) => ({
            results: [
              {
                id: '1',
                clientId: input.userId,
                clientType: 'user' as const,
                operation: 'user.password_reset_by_admin',
                requestData: { subjectId: 'ea2d18f5-d6e7-4d18-a323' },
                createdAt: new Date().toISOString()
              }
            ],
            total: 1
          })),
          ...handlers.user
        ]
      }
    }
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await expect(
      await canvas.findByRole(
        'button',
        { name: 'Reset password' },
        { timeout: 5000 }
      )
    ).toBeVisible()
  }
}
