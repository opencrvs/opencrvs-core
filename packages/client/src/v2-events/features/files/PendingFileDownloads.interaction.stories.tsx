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
import superjson from 'superjson'
import { createTRPCMsw, httpLink } from '@vafanassieff/msw-trpc'
import { delay, http } from 'msw'
import { expect, screen, userEvent, waitFor, within } from 'storybook/test'
import {
  ActionType,
  EventDocumentOnlyLastAction,
  generateActionDocument,
  generateEventDocument,
  generateEventDraftDocument,
  generateWorkqueues,
  getAcceptedActions,
  getCurrentEventState,
  tennisClubMembershipEvent,
  TestUserRole
} from '@opencrvs/commons/client'
import { AppRouter, queryClient } from '@client/v2-events/trpc'
import { ROUTES, routesConfig } from '@client/v2-events/routes'
import { CACHE_NAME, removeCached } from '@client/v2-events/cache'
import { testDataGenerator } from '@client/tests/test-data-generators'
import { getFilepathsFromActionDocument } from './cache'

const createdEvent = generateEventDocument({
  configuration: tennisClubMembershipEvent,
  actions: [{ type: ActionType.CREATE }]
})

const draft = generateEventDraftDocument({
  eventId: createdEvent.id,
  actionType: ActionType.DECLARE
})

const otherUser = testDataGenerator().user.registrationAgent().v2

const declaredEvent = generateEventDocument({
  configuration: tennisClubMembershipEvent,
  actions: [
    { type: ActionType.CREATE, user: { id: otherUser.id } },
    { type: ActionType.DECLARE, user: { id: otherUser.id } }
  ]
})

const draftFiles = getFilepathsFromActionDocument([draft.action])
const recordFiles = getFilepathsFromActionDocument(
  getAcceptedActions(declaredEvent)
)

let fileRequests = 0
let assignRequests = 0

const meta: Meta = {
  title: 'Files/PendingFileDownloads',
  parameters: {
    userRole: TestUserRole.enum.LOCAL_REGISTRAR,
    chromatic: { disableSnapshot: true }
  },
  beforeEach: async () => {
    fileRequests = 0
    assignRequests = 0
    await caches.delete(CACHE_NAME)
    await caches.open(CACHE_NAME)
    // Stops the downloads that an earlier story left in progress.
    await Promise.all([...draftFiles, ...recordFiles].map(removeCached))
  }
}

export default meta

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })],
  transformer: { input: superjson, output: superjson }
})

/** File downloads that never complete, like large files on a slow connection. */
function pendingFileHandlers(paths: string[]) {
  return [
    tRPCMsw.event.files.presign.query(() =>
      Object.fromEntries(
        paths.map((path) => [path, `http://localhost:3535/ocrvs/${path}`])
      )
    ),
    http.get('http://localhost:3535/ocrvs/*', async () => {
      fileRequests++
      await delay('infinite')
    })
  ]
}

const workqueueHandlers = [
  tRPCMsw.workqueue.config.list.query(() =>
    generateWorkqueues('assigned-to-you')
  ),
  tRPCMsw.workqueue.count.query((input) =>
    Object.fromEntries(input.map(({ slug }) => [slug, 0]))
  )
]

export const WorkqueueRendersWhileDraftFilesDownload: StoryObj = {
  parameters: {
    offline: { events: [] },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.WORKQUEUES.WORKQUEUE.buildPath({
        slug: 'assigned-to-you'
      })
    },
    msw: {
      handlers: {
        workqueues: workqueueHandlers,
        drafts: [tRPCMsw.event.draft.list.query(() => [draft])],
        event: [
          tRPCMsw.event.get.query(() => createdEvent),
          tRPCMsw.event.search.query(() => ({ results: [], total: 0 }))
        ],
        files: pendingFileHandlers(draftFiles)
      }
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Starts to download the draft file', async () => {
      await waitFor(async () => expect(fileRequests).toBeGreaterThan(0))
    })

    await step(
      'Shows the workqueue before the download completes',
      async () => {
        await canvas.findByText('No records assigned to you', undefined, {
          timeout: 5000
        })
      }
    )
  }
}

const declaredEventHandlers = {
  workqueues: workqueueHandlers,
  event: [
    tRPCMsw.event.get.query(() => declaredEvent),
    tRPCMsw.event.search.query(() => ({
      results: [getCurrentEventState(declaredEvent, tennisClubMembershipEvent)],
      total: 1
    })),
    tRPCMsw.event.actions.assignment.assign.mutation(() => {
      assignRequests++
      return EventDocumentOnlyLastAction.parse({
        ...declaredEvent,
        actions: [
          generateActionDocument({
            configuration: tennisClubMembershipEvent,
            action: ActionType.ASSIGN
          })
        ]
      })
    })
  ],
  files: pendingFileHandlers(recordFiles)
}

export const AssignIsSentWhileRecordFilesDownload: StoryObj = {
  parameters: {
    offline: { events: [] },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EVENT.buildPath({
        eventId: declaredEvent.id
      })
    },
    msw: { handlers: declaredEventHandlers }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Assigns the record', async () => {
      await userEvent.click(
        await canvas.findByRole('button', { name: 'Action' })
      )
      await userEvent.click(await screen.findByText('Assign'))
      await userEvent.click(
        await screen.findByRole('button', { name: 'Assign' })
      )
    })

    await step('Starts to download the record files', async () => {
      await waitFor(async () => expect(fileRequests).toBeGreaterThan(0))
    })

    await step(
      'Sends the assignment before the download completes',
      async () => {
        await waitFor(async () => expect(assignRequests).toBe(1), {
          timeout: 5000
        })
      }
    )

    await step(
      'Shows the download in progress until the files are downloaded',
      async () => {
        await waitFor(async () => expect(queryClient.isMutating()).toBe(0))
        await expect(
          canvas.getByTestId('download-loading-icon')
        ).toBeInTheDocument()
      }
    )
  }
}

export const RecordTabRendersWhileRecordFilesDownload: StoryObj = {
  parameters: {
    offline: { events: [] },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EVENT.RECORD.buildPath({
        eventId: declaredEvent.id
      })
    },
    msw: { handlers: declaredEventHandlers }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Starts to download the record files', async () => {
      await waitFor(async () => expect(fileRequests).toBeGreaterThan(0))
    })

    await step('Shows the record before the download completes', async () => {
      await canvas.findByText("Applicant's name", undefined, {
        timeout: 5000
      })
    })

    await step('Shows the document as loading, not as failed', async () => {
      await waitFor(async () =>
        expect(
          canvasElement.querySelector('#document_downloading')
        ).toBeInTheDocument()
      )
    })
  }
}
