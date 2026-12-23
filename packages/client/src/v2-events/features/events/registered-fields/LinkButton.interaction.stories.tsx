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
import { Meta, StoryObj } from '@storybook/react'
import React from 'react'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import { expect, userEvent, waitFor, within } from '@storybook/test'
import styled from 'styled-components'
import superjson from 'superjson'
import {
  ActionType,
  ConditionalType,
  EventDocument,
  FieldType,
  generateEventDocument,
  tennisClubMembershipEvent,
  user
} from '@opencrvs/commons/client'
import { ROUTES, routesConfig } from '@client/v2-events/routes'
import { AppRouter, TRPCProvider } from '@client/v2-events/trpc'
import { FormFieldGenerator } from '@client/v2-events/components/forms/FormFieldGenerator'
import { withValidatorContext } from '../../../../../.storybook/decorators'
import { FormFieldGeneratorPropsWithoutRef } from '../../../components/forms/FormFieldGenerator/FormFieldGenerator'
import { getCleanRedirectURI } from './LinkButton'

const url = 'https://example.com/authenticate'
const meta: Meta<FormFieldGeneratorPropsWithoutRef> = {
  title: 'Inputs/LinkButton',
  decorators: [
    (Story, context) => (
      <TRPCProvider>
        <Story {...context} />
      </TRPCProvider>
    ),
    withValidatorContext
  ]
}

const Container = styled.div`
  display: flex;
  justify-content: center;
`
const StyledFormFieldGenerator = styled(FormFieldGenerator)`
  width: 400px;
`

export default meta

type Story = StoryObj<FormFieldGeneratorPropsWithoutRef>

export const Redirection: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const link = await canvas.findByRole('link', {
      name: 'Authenticate by external system'
    })
    const redirect_uri = encodeURIComponent(getCleanRedirectURI())
    await expect(link).toHaveAttribute(
      'href',
      `https://example.com/authenticate?redirect_uri=${redirect_uri}`
    )
  },
  render: (args) => {
    return (
      // To avoid breaking the storybook iframe, we capture the click event and
      // alert the user instead of allowing the link button to perform an actual
      // redirection. This is only done for this specific story.
      <Container
        onClickCapture={(e) => {
          const button = e.target as HTMLButtonElement
          if (button.id === 'person____authenticate') {
            e.preventDefault()
            alert(
              'On click, the link button changes href to\n' +
                url +
                '?redirect_uri=' +
                window.location.href
            )
          }
        }}
      >
        <StyledFormFieldGenerator
          {...args}
          fields={[
            {
              id: 'person.authenticate',
              type: 'LINK_BUTTON',
              label: {
                id: 'event.tennisClubMembership.person.noNID',
                defaultMessage: 'No NID?',
                description: 'Label when the person has no NID'
              },
              conditionals: [
                {
                  type: ConditionalType.ENABLE,
                  conditional: user.isOnline()
                }
              ],
              configuration: {
                text: {
                  id: 'event.tennisClubMembership.person.authenticate',
                  defaultMessage: 'Authenticate by external system',
                  description: 'Authenticate'
                },
                url
              }
            }
          ]}
          id="event.tennisClubMembership"
        />
      </Container>
    )
  }
}

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [
    httpLink({
      url: '/api/events'
    })
  ],
  transformer: { input: superjson, output: superjson }
})

const [firstPage, ...otherPages] = tennisClubMembershipEvent.declaration.pages

const eventWithLinkButton = {
  ...tennisClubMembershipEvent,
  declaration: {
    ...tennisClubMembershipEvent.declaration,
    pages: [
      {
        ...firstPage,
        fields: [
          {
            id: 'applicant.authenticate',
            type: FieldType.LINK_BUTTON,
            label: {
              id: 'event.tennisClubMembership.person.noNID',
              defaultMessage: 'No NID?',
              description: 'Label when the person has no NID'
            },
            configuration: {
              text: {
                id: 'event.tennisClubMembership.person.authenticate',
                defaultMessage: 'Authenticate by external system',
                description: 'Authenticate'
              },
              url
            }
          },
          ...firstPage.fields
        ]
      },
      ...otherPages
    ]
  }
}

const savedEvent = generateEventDocument({
  configuration: tennisClubMembershipEvent,
  actions: [{ type: ActionType.CREATE }, { type: ActionType.ASSIGN }]
})

let completeSave: (event: EventDocument) => void

/**
 * The external system sends the user back to the URL of the page. Until the
 * record is saved, that URL has a temporary ID that the server does not know.
 */
export const DisabledUntilRecordIsSaved: Story = {
  parameters: {
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.CREATE.buildPath({})
    },
    offline: {
      configs: [eventWithLinkButton],
      events: []
    },
    chromatic: { disableSnapshot: true },
    msw: {
      handlers: {
        events: [
          tRPCMsw.event.config.get.query(() => [eventWithLinkButton]),
          tRPCMsw.event.create.mutation(
            async () =>
              new Promise<EventDocument>((resolve) => {
                completeSave = resolve
              })
          ),
          tRPCMsw.event.get.query(() => savedEvent)
        ]
      }
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    const findLinkButton = async () =>
      canvas.findByRole('link', { name: 'Authenticate by external system' })

    await step('Start a new declaration', async () => {
      await userEvent.click(
        await canvas.findByLabelText('Tennis club membership application')
      )
      await userEvent.click(
        await canvas.findByRole('button', { name: 'Continue' })
      )
    })

    await step(
      'The button is disabled before the record is saved',
      async () => {
        const link = await findLinkButton()
        await expect(link).toHaveAttribute('aria-disabled', 'true')
        await expect(link).not.toHaveAttribute('href')
      }
    )

    await step('The button is enabled after the record is saved', async () => {
      completeSave(savedEvent)
      await waitFor(async () => {
        const link = await findLinkButton()
        await expect(link).toHaveAttribute('aria-disabled', 'false')
        await expect(link).toHaveAttribute('href')
      })
    })
  }
}
