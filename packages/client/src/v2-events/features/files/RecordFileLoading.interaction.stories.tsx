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
import { delay, http, HttpResponse } from 'msw'
import {
  expect,
  screen,
  spyOn,
  userEvent,
  waitFor,
  within
} from 'storybook/test'
import {
  ActionType,
  DocumentPath,
  EventDocument,
  EventDocumentOnlyLastAction,
  generateActionDocument,
  generateEventDocument,
  generateWorkqueues,
  getCurrentEventState,
  tennisClubMembershipEvent,
  TestUserRole
} from '@opencrvs/commons/client'
import { AppRouter, queryClient } from '@client/v2-events/trpc'
import { ROUTES, routesConfig } from '@client/v2-events/routes'
import {
  CACHE_NAME,
  cacheFile,
  removeCached,
  toFileUrl
} from '@client/v2-events/cache'
import {
  passiveFileRoute,
  TestImage,
  TestPdf
} from '@client/v2-events/features/events/fixtures'
import { testDataGenerator } from '@client/tests/test-data-generators'

const generator = testDataGenerator()
const declarer = generator.user.registrationAgent().v2
const declarerSignature = `users/${declarer.id}/signature.svg` as DocumentPath

/**
 * A declared record with one document and the declarer's signature, both stored under the record.
 * The form does not show the other documents. They download before the document.
 */
function recordWithFiles(
  documentName: string,
  {
    assignedToMe = false,
    otherDocuments = 0,
    createdBySignature
  }: {
    assignedToMe?: boolean
    otherDocuments?: number
    createdBySignature?: DocumentPath
  } = {}
) {
  const generated = generateEventDocument({
    configuration: tennisClubMembershipEvent,
    actions: [
      { type: ActionType.CREATE, user: { id: declarer.id } },
      { type: ActionType.DECLARE, user: { id: declarer.id } },
      ...(assignedToMe
        ? [
            {
              type: ActionType.ASSIGN,
              user: { assignedTo: generator.user.id.localRegistrar }
            }
          ]
        : [])
    ]
  })

  const document = `events/${generated.id}/${documentName}` as DocumentPath
  const signature = `events/${generated.id}/signature.svg` as DocumentPath
  const otherFiles = Array.from(
    { length: otherDocuments },
    (_, index) => `events/${generated.id}/other-${index}.svg` as DocumentPath
  )

  const event = {
    ...generated,
    actions: generated.actions.map((action) =>
      action.type === ActionType.DECLARE && 'declaration' in action
        ? {
            ...action,
            createdBySignature,
            declaration: {
              ...Object.fromEntries(
                otherFiles.map((path, index) => [
                  `applicant.other${index}`,
                  { path, originalFilename: 'other.svg', type: 'image/svg+xml' }
                ])
              ),
              ...action.declaration,
              'applicant.image': {
                path: document,
                originalFilename: documentName,
                type: documentName.endsWith('.pdf')
                  ? 'application/pdf'
                  : 'image/svg+xml'
              }
            },
            annotation: {
              'review.signature': {
                path: signature,
                originalFilename: 'signature.svg',
                type: 'image/svg+xml'
              }
            }
          }
        : action
    )
  } as EventDocument

  return {
    event,
    document,
    signature,
    otherFiles,
    files: [signature, ...otherFiles, document]
  }
}

const signatureRecord = recordWithFiles('document.svg')
const pdfRecord = recordWithFiles('document.pdf')
const viewedRecord = recordWithFiles('document.svg')
const assignedRecord = recordWithFiles('document.svg', {
  assignedToMe: true,
  createdBySignature: declarerSignature
})
const busyRecord = recordWithFiles('document.pdf', { otherDocuments: 5 })
const leftRecord = recordWithFiles('document.svg')

const allFiles = [
  signatureRecord,
  pdfRecord,
  viewedRecord,
  assignedRecord,
  busyRecord,
  leftRecord
].flatMap(({ files }) => files)

let fileRequests: string[] = []
let eventGetRequests = 0
let unassignRequests = 0

const meta: Meta = {
  title: 'Files/RecordFileLoading',
  parameters: {
    userRole: TestUserRole.enum.LOCAL_REGISTRAR,
    chromatic: { disableSnapshot: true }
  },
  beforeEach: async () => {
    fileRequests = []
    eventGetRequests = 0
    unassignRequests = 0
    await caches.delete(CACHE_NAME)
    await caches.open(CACHE_NAME)
    // Stops the downloads that an earlier story left in progress.
    await Promise.all(allFiles.map(removeCached))
  }
}

export default meta

const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [httpLink({ url: '/api/events' })]
})

const workqueueHandlers = [
  tRPCMsw.workqueue.config.list.query(() =>
    generateWorkqueues('assigned-to-you')
  ),
  tRPCMsw.workqueue.count.query((input) =>
    Object.fromEntries(input.map(({ slug }) => [slug, 0]))
  )
]

type FileDelays = Partial<Record<string, number | 'infinite'>>

/**
 * Serves the record's files, each after its delay in `delays`. With `inRequestOrder`,
 * a file is served only after the files requested before it, like on one HTTP/2 connection.
 */
function fileHandlers(
  record: ReturnType<typeof recordWithFiles>,
  delays: FileDelays = {},
  { inRequestOrder = false } = {}
) {
  let previousFile = Promise.resolve()

  return [
    tRPCMsw.event.files.presign.query(() =>
      Object.fromEntries(
        record.files.map((path) => [
          path,
          `http://localhost:3535/ocrvs/${path}`
        ])
      )
    ),
    http.get('http://localhost:3535/ocrvs/*', async ({ request }) => {
      const path = new URL(request.url).pathname.replace('/ocrvs/', '')
      fileRequests.push(path)

      const fileDelay = delays[path]
      const waitForFile = async () =>
        fileDelay === undefined ? undefined : delay(fileDelay)

      if (inRequestOrder) {
        previousFile = previousFile.then(waitForFile)
        await previousFile
      } else {
        await waitForFile()
      }

      return path.endsWith('.pdf')
        ? new HttpResponse(TestPdf, {
            headers: { 'Content-Type': 'application/pdf' }
          })
        : new HttpResponse(TestImage.Fish, {
            headers: { 'Content-Type': 'image/svg+xml' }
          })
    }),
    passiveFileRoute
  ]
}

function recordHandlers(
  record: ReturnType<typeof recordWithFiles>,
  delays: FileDelays = {},
  options: { inRequestOrder?: boolean } = {}
) {
  return {
    workqueues: workqueueHandlers,
    event: [
      tRPCMsw.event.get.query(() => {
        eventGetRequests++
        return record.event
      }),
      tRPCMsw.event.search.query(() => ({
        results: [
          getCurrentEventState(record.event, tennisClubMembershipEvent)
        ],
        total: 1
      })),
      tRPCMsw.event.actions.assignment.assign.mutation(() =>
        EventDocumentOnlyLastAction.parse({
          ...record.event,
          actions: [
            generateActionDocument({
              configuration: tennisClubMembershipEvent,
              action: ActionType.ASSIGN,
              defaults: { assignedTo: generator.user.id.localRegistrar }
            })
          ]
        })
      )
    ],
    files: fileHandlers(record, delays, options)
  }
}

/** Assigns the record from the Summary tab, which starts the download of its files. */
async function assignRecord(canvasElement: HTMLElement) {
  const canvas = within(canvasElement)
  await userEvent.click(await canvas.findByRole('button', { name: 'Action' }))
  await userEvent.click(await screen.findByText('Assign'))
  await userEvent.click(await screen.findByRole('button', { name: 'Assign' }))
}

export const SignatureShowsWhileDocumentDownloads: StoryObj = {
  parameters: {
    offline: { events: [] },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EVENT.buildPath({
        eventId: signatureRecord.event.id
      })
    },
    msw: {
      handlers: recordHandlers(
        signatureRecord,
        { [signatureRecord.document]: 'infinite' },
        { inRequestOrder: true }
      )
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Assigns the record', async () => {
      await assignRecord(canvasElement)
      await waitFor(async () => expect(fileRequests).toHaveLength(2))
    })

    await step(
      'Shows the signature before the document is downloaded',
      async () => {
        await userEvent.click(canvas.getByRole('button', { name: 'Record' }))
        await canvas.findByAltText('Signature preview', undefined, {
          timeout: 5000
        })
      }
    )
  }
}

export const DocumentShowsWhileSignatureDownloads: StoryObj = {
  parameters: {
    offline: { events: [] },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EVENT.buildPath({
        eventId: pdfRecord.event.id
      })
    },
    msw: {
      handlers: recordHandlers(pdfRecord, {
        [pdfRecord.document]: 2000,
        [pdfRecord.signature]: 'infinite'
      })
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Assigns the record', async () => {
      await assignRecord(canvasElement)
      await waitFor(async () =>
        expect(fileRequests).toContain(pdfRecord.signature)
      )
    })

    await step(
      'Shows the PDF document before the signature is downloaded',
      async () => {
        await userEvent.click(canvas.getByRole('button', { name: 'Record' }))
        await waitFor(
          async () =>
            expect(canvasElement.querySelector('canvas')).toBeInTheDocument(),
          { timeout: 5000 }
        )
      }
    )
  }
}

export const RecordTabDoesNotReloadAfterTabSwitch: StoryObj = {
  parameters: {
    offline: { events: [] },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EVENT.RECORD.buildPath({
        eventId: viewedRecord.event.id
      })
    },
    msw: { handlers: recordHandlers(viewedRecord) }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Loads the record and its files', async () => {
      await canvas.findByText("Applicant's name")
      await waitFor(async () => expect(fileRequests).toHaveLength(2))
    })

    await step('Opens the Summary tab and the Record tab again', async () => {
      await userEvent.click(canvas.getByRole('button', { name: 'Summary' }))
      await canvas.findByText('Tracking ID')
      await userEvent.click(canvas.getByRole('button', { name: 'Record' }))
      await canvas.findByText("Applicant's name")
    })

    await step('Does not load the record or its files again', async () => {
      await expect(eventGetRequests).toBe(1)
      await expect(fileRequests).toHaveLength(2)
    })
  }
}

let isUnassigned = false

export const UnassignKeepsRecordAndDocuments: StoryObj = {
  parameters: {
    offline: { events: [assignedRecord.event] },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EVENT.RECORD.buildPath({
        eventId: assignedRecord.event.id
      })
    },
    msw: {
      handlers: {
        ...recordHandlers(assignedRecord),
        event: [
          tRPCMsw.event.get.query(() => {
            eventGetRequests++
            return assignedRecord.event
          }),
          tRPCMsw.event.search.query(() => ({
            results: [
              getCurrentEventState(
                isUnassigned
                  ? {
                      ...assignedRecord.event,
                      actions: assignedRecord.event.actions.filter(
                        ({ type }) => type !== ActionType.ASSIGN
                      )
                    }
                  : assignedRecord.event,
                tennisClubMembershipEvent
              )
            ],
            total: 1
          })),
          tRPCMsw.event.actions.assignment.unassign.mutation(() => {
            unassignRequests++
            isUnassigned = true
            return EventDocumentOnlyLastAction.parse({
              ...assignedRecord.event,
              actions: [
                generateActionDocument({
                  configuration: tennisClubMembershipEvent,
                  action: ActionType.UNASSIGN
                })
              ]
            })
          })
        ]
      }
    }
  },
  beforeEach: async () => {
    isUnassigned = false
    // The assigned record's files are downloaded already.
    await Promise.all(
      [
        assignedRecord.document,
        assignedRecord.signature,
        declarerSignature
      ].map(async (path) =>
        cacheFile({
          url: path,
          file: new File([TestImage.Fish], path, { type: 'image/svg+xml' })
        })
      )
    )
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    await canvas.findByText("Applicant's name")

    await step('Unassigns the record', async () => {
      await userEvent.click(canvas.getByRole('button', { name: 'Action' }))
      await userEvent.click(await screen.findByText('Unassign'))
      await userEvent.click(
        await screen.findByRole('button', { name: 'Unassign' })
      )
      await waitFor(async () => expect(unassignRequests).toBe(1))
      await waitFor(async () => expect(queryClient.isMutating()).toBe(0))
    })

    await step('Does not load the record again', async () => {
      await expect(eventGetRequests).toBe(0)
    })

    await step('Keeps the documents while the record is open', async () => {
      const cache = await caches.open(CACHE_NAME)
      await expect(
        await cache.match(toFileUrl(assignedRecord.document))
      ).toBeDefined()
    })

    await step(
      'Leaving the record keeps the signature of the user, which other records use',
      async () => {
        await userEvent.click(canvas.getByTestId('exit-event'))
        const cache = await caches.open(CACHE_NAME)
        await waitFor(async () =>
          expect(
            await cache.match(toFileUrl(assignedRecord.document))
          ).toBeUndefined()
        )
        await expect(
          await cache.match(toFileUrl(declarerSignature))
        ).toBeDefined()
      }
    )
  }
}

export const DocumentOnScreenDownloadsFirst: StoryObj = {
  parameters: {
    offline: { events: [] },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EVENT.RECORD.buildPath({
        eventId: busyRecord.event.id
      })
    },
    msw: {
      handlers: recordHandlers(
        busyRecord,
        Object.fromEntries(busyRecord.otherFiles.map((path) => [path, 1000])),
        { inRequestOrder: true }
      )
    }
  },
  play: async ({ canvasElement, step }) => {
    await step(
      'Shows the PDF before the other documents download',
      async () => {
        await waitFor(
          async () =>
            expect(canvasElement.querySelector('canvas')).toBeInTheDocument(),
          { timeout: 4000 }
        )
      }
    )
  }
}

let getDownloadSignal: () => AbortSignal | null | undefined

export const LeavingRecordAbortsDownloads: StoryObj = {
  parameters: {
    offline: { events: [] },
    reactRouter: {
      router: routesConfig,
      initialPath: ROUTES.V2.EVENTS.EVENT.RECORD.buildPath({
        eventId: leftRecord.event.id
      })
    },
    msw: {
      handlers: recordHandlers(leftRecord, {
        [leftRecord.document]: 'infinite'
      })
    }
  },
  beforeEach: () => {
    const fetchSpy = spyOn(window, 'fetch')
    getDownloadSignal = () =>
      fetchSpy.mock.calls.find(([url]) =>
        String(url).endsWith(leftRecord.document)
      )?.[1]?.signal
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await step('Starts to download the document', async () => {
      await waitFor(async () =>
        expect(fileRequests).toContain(leftRecord.document)
      )
      await expect(getDownloadSignal()?.aborted).toBe(false)
    })

    await step('Leaving the record aborts the download', async () => {
      await userEvent.click(await canvas.findByTestId('exit-event'))
      await waitFor(async () => expect(getDownloadSignal()?.aborted).toBe(true))
    })
  }
}
