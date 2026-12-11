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
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import { http, HttpResponse } from 'msw'
import { onlineManager } from '@tanstack/react-query'
import { TestUserRole } from '@opencrvs/commons/client'
import { AppRouter } from '@client/v2-events/trpc'
import { setNavigatorOnline } from '@client/tests/storybook-utils'
import { routesConfig } from '@client/v2-events/routes'
import { SYSTEM_LIST } from '@client/navigation/routes'
import { SystemList } from './Systems'

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })]
})

const userManaged = {
  id: '3c3f9a4e-1d2b-4c5a-8e6f-7a8b9c0d1e2f',
  name: 'Health facility system',
  scopes: [],
  status: 'active',
  createdAt: '2026-11-02T10:00:00.000Z',
  createdBy: null,
  source: 'api' as const
}

const configManaged = {
  id: '9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d',
  name: 'MOSIP',
  scopes: [],
  status: 'active',
  createdAt: '2026-11-02T10:00:00.000Z',
  createdBy: null,
  source: 'config' as const
}

/** Opens the action menu of an integration and returns the menu. */
async function openMenu(canvasElement: HTMLElement, integrationId: string) {
  const menuId = `toggleMenu-${integrationId}`
  const trigger = canvasElement.querySelector<HTMLButtonElement>(
    `#${menuId}-dropdownMenu button[popovertarget]`
  )
  if (!trigger) {
    throw new Error(`Menu trigger not found for integration ${integrationId}`)
  }
  await userEvent.click(trigger)

  const menu = document.getElementById(`${menuId}-Dropdown-Content`)
  if (!menu) {
    throw new Error(`Menu not found for integration ${integrationId}`)
  }
  return within(menu)
}

/** Opens the create client dialog and returns the client name input. */
async function openCreateClientDialog(canvasElement: HTMLElement) {
  const canvas = within(canvasElement)
  await canvas.findByText(userManaged.name)
  await userEvent.click(canvas.getByRole('button', { name: 'Create client' }))

  return waitFor(() => {
    const input = canvasElement.querySelector<HTMLInputElement>('#client_name')
    if (!input) {
      throw new Error('Client name input not found')
    }
    return input
  })
}

const meta: Meta<typeof SystemList> = {
  title: 'Integrations/Interaction',
  parameters: {
    userRole: TestUserRole.enum.NATIONAL_SYSTEM_ADMIN,
    chromatic: { disableSnapshot: true },
    msw: {
      handlers: {
        integrations: [
          tRPCMsw.integrations.list.query(() => [userManaged, configManaged])
        ]
      }
    },
    reactRouter: {
      router: routesConfig,
      initialPath: SYSTEM_LIST
    }
  }
}

export default meta
type Story = StoryObj<typeof SystemList>

/**
 * The server rejects refreshSecret, deactivate, activate and delete for an
 * integration that the country configuration manages. So the menu of that
 * integration shows only the actions that read it.
 */
export const ConfigManagedIntegrationHasReadOnlyMenu: Story = {
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Wait for the integrations to load', async () => {
      await canvas.findByText('Health facility system')
      await canvas.findByText('MOSIP')
    })

    await step(
      'Only the integration that the country configuration manages has the label',
      async () => {
        await expect(
          canvas.getAllByText(/Managed by country config/)
        ).toHaveLength(1)
      }
    )

    await step(
      'The menu of a user-managed integration has every action',
      async () => {
        const menu = await openMenu(canvasElement, userManaged.id)
        await expect(menu.getByText('Client details')).toBeVisible()
        await expect(menu.getByText('Reveal Keys')).toBeVisible()
        await expect(menu.getByText('Refresh secret')).toBeVisible()
        await expect(menu.getByText('Deactivate')).toBeVisible()
        await expect(menu.getByText('Delete')).toBeVisible()
        await userEvent.keyboard('{Escape}')
      }
    )

    await step(
      'The menu of a config-managed integration has only the read actions',
      async () => {
        const menu = await openMenu(canvasElement, configManaged.id)
        await expect(menu.getByText('Client details')).toBeVisible()
        await expect(menu.getByText('Reveal Keys')).toBeVisible()
        await expect(menu.queryByText('Refresh secret')).toBeNull()
        await expect(menu.queryByText('Deactivate')).toBeNull()
        await expect(menu.queryByText('Delete')).toBeNull()
      }
    )
  }
}

export const ClientNameAlreadyUsed: Story = {
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    const nameInput = await openCreateClientDialog(canvasElement)

    await step('A name that another client has shows an error', async () => {
      await userEvent.type(nameInput, 'health facility system')
      await expect(
        await canvas.findByText('Client name already being used')
      ).toBeVisible()
      await expect(
        canvas.getByRole('button', { name: 'Create' })
      ).toBeDisabled()
    })

    await step('A new name shows no error', async () => {
      await userEvent.clear(nameInput)
      await userEvent.type(nameInput, 'New system')
      await expect(
        canvas.queryByText('Client name already being used')
      ).toBeNull()
      await expect(canvas.getByRole('button', { name: 'Create' })).toBeEnabled()
    })
  }
}

let createRequests = 0

/**
 * A create that React Query paused while offline ran once for each click when
 * the client was online again, so the user got more than one client.
 */
export const CreateClientWhileOffline: Story = {
  beforeEach: () => {
    createRequests = 0
    return () => {
      setNavigatorOnline(true)
      onlineManager.setOnline(true)
    }
  },
  parameters: {
    msw: {
      handlers: {
        integrations: [
          tRPCMsw.integrations.list.query(() => [userManaged, configManaged]),
          http.post('/api/events/integrations.create', () => {
            createRequests++
            return HttpResponse.error()
          })
        ]
      }
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    const nameInput = await openCreateClientDialog(canvasElement)
    await userEvent.type(nameInput, 'Offline system')

    await step('Create is disabled while the browser is offline', async () => {
      setNavigatorOnline(false)
      await expect(
        await canvas.findByText('Offline. Try again when reconnected')
      ).toBeVisible()
      await expect(
        canvas.getByRole('button', { name: 'Create' })
      ).toBeDisabled()
    })

    await step(
      'A create that fails while React Query is offline is sent only once',
      async () => {
        setNavigatorOnline(true)
        onlineManager.setOnline(false)
        const createButton = canvas.getByRole('button', { name: 'Create' })
        await waitFor(async () => expect(createButton).toBeEnabled())
        await userEvent.click(createButton)
        await expect(
          await canvas.findByText('Something went wrong', {}, { timeout: 5000 })
        ).toBeVisible()
        await expect(createRequests).toBe(1)
      }
    )
  }
}
