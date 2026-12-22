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
import { expect, waitFor, within } from 'storybook/test'
import React from 'react'
import styled from 'styled-components'
import { userEvent } from 'storybook/test'
import {
  eventAttachmentPath,
  FieldType,
  MimeType,
  TestUserRole
} from '@opencrvs/commons/client'
import { FormFieldGenerator } from '@client/v2-events/components/forms/FormFieldGenerator'
import { TRPCProvider } from '@client/v2-events/trpc'
import { createImageFile } from '@client/tests/image-file'
import {
  TestPdf,
  passiveFileRoute,
  storybookEventId
} from '@client/v2-events/features/events/fixtures'
import { getTestValidatorContext } from '../../../../.storybook/decorators'
import { handlers as defaultHandlers } from '../../../../.storybook/default-request-handlers'
import { FormFieldGeneratorPropsWithoutRef } from './FormFieldGenerator/FormFieldGenerator'

const StyledFormFieldGenerator = styled(FormFieldGenerator)`
  width: '400px';
`

const meta: Meta<FormFieldGeneratorPropsWithoutRef> = {
  title: 'Inputs/File/Interaction',
  decorators: [
    (Story) => (
      <TRPCProvider>
        <Story />
      </TRPCProvider>
    )
  ],
  // Story-level `files` replaces (not merges with) the global default
  // handler group of the same name, so it's re-included here alongside
  // passiveFileRoute (which lets an uploaded file's own preview modal load
  // its just-cached blob back, the same way the real service worker would).
  parameters: {
    msw: {
      handlers: {
        files: [...defaultHandlers.files, passiveFileRoute]
      }
    }
  }
}

export default meta

type Story = StoryObj<FormFieldGeneratorPropsWithoutRef>

export const FileInputWithOptionTest: Story = {
  name: 'Upload file input with option',
  parameters: {
    layout: 'centered',
    reactRouter: {
      router: {
        path: '/event/:eventId',
        element: (
          <StyledFormFieldGenerator
            annotates={null}
            attachmentPath={eventAttachmentPath(storybookEventId)}
            conditionalContext={getTestValidatorContext(
              TestUserRole.enum.LOCAL_REGISTRAR
            )}
            fields={[
              {
                id: 'storybook.file',
                type: FieldType.FILE_WITH_OPTIONS,
                configuration: {
                  maxFileSize: 1 * 1024 * 1024,
                  acceptedFileTypes: ['image/jpeg']
                },
                label: {
                  id: 'storybook.file.label',
                  defaultMessage: 'Upload your captured photo',
                  description: 'The title for the file input'
                },
                options: [
                  {
                    value: 'forest',
                    label: {
                      id: 'storybook.file.option.forest',
                      defaultMessage: 'Forest',
                      description: 'Option for a forest setting'
                    }
                  },
                  {
                    value: 'beach',
                    label: {
                      id: 'storybook.file.option.beach',
                      defaultMessage: 'Beach',
                      description: 'Option for a beach setting'
                    }
                  },
                  {
                    value: 'mountain',
                    label: {
                      id: 'storybook.file.option.mountain',
                      defaultMessage: 'Mountain',
                      description: 'Option for a mountain setting'
                    }
                  },
                  {
                    value: 'desert',
                    label: {
                      id: 'storybook.file.option.desert',
                      defaultMessage: 'Desert',
                      description: 'Option for a desert setting'
                    }
                  },
                  {
                    value: 'city',
                    label: {
                      id: 'storybook.file.option.city',
                      defaultMessage: 'City',
                      description: 'Option for a city setting'
                    }
                  }
                ]
              }
            ]}
            id="my-form"
            siblingValues={null}
          />
        )
      },
      initialPath: '/event/123-kalsnk-213'
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    const fileInput = await canvas.findByRole('button', {
      name: 'Upload'
    })

    const input = canvasElement.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement

    await step(
      'Prevents upload of a file with an invalid file type',
      async () => {
        await expect(fileInput.hasAttribute('disabled')).toBeTruthy()
      }
    )

    await step(
      'Allow upload of a file when a valid file type is selected',
      async () => {
        // we use older react-select which does not have aria-labels set
        const selectControl = canvasElement.querySelector(
          '.react-select__control'
        ) as HTMLElement

        // Open dropdown and select
        await userEvent.click(selectControl)
        await userEvent.click(await canvas.findByText('Forest'))

        await expect(fileInput.hasAttribute('disabled')).toBeFalsy()
      }
    )

    await step(
      'Prevents upload of a file with an invalid file size',
      async () => {
        const largeFile = new File(['a'.repeat(1024 * 1025)], 'large.jpg', {
          type: MimeType.enum['image/jpeg']
        })

        await userEvent.upload(input, largeFile)
        await canvas.findByText('File size must be less than 1mb')
      }
    )

    await step(
      'Accepts file of valid size and type when option is selected',
      async () => {
        // Must be a real, decodable image — fake bytes upload fine but can
        // never render in an <img>, regardless of caching.
        const validFile = await createImageFile('valid.jpg', 100, 100)

        await userEvent.upload(input, validFile)

        await canvas.findByRole('button', { name: 'Forest' })
      }
    )

    await step('Opens the uploaded file without an error', async () => {
      // Retries the click too: the link can briefly stay non-interactive
      // right after upload.
      await waitFor(async () => {
        await userEvent.click(canvas.getByRole('button', { name: 'Forest' }))
      })

      // Both checks belong inside the same retrying waitFor: onError/onload
      // fire asynchronously, so a one-off check right after the click can
      // pass by observing the <img> before it has actually settled.
      await waitFor(async () => {
        await expect(
          canvas.queryByText('Failed to load document')
        ).not.toBeInTheDocument()

        const img = canvasElement.querySelector(
          'img'
        ) as HTMLImageElement | null
        await expect(img).not.toBeNull()
        await expect(Boolean(img?.complete && img.naturalWidth > 0)).toBe(true)
      })
    })
  }
}

export const FileInputButton: Story = {
  name: 'File input without option',
  parameters: {
    layout: 'centered',
    reactRouter: {
      router: {
        path: '/event/:eventId',
        element: (
          <StyledFormFieldGenerator
            annotates={null}
            attachmentPath={eventAttachmentPath(storybookEventId)}
            conditionalContext={getTestValidatorContext(
              TestUserRole.enum.LOCAL_REGISTRAR
            )}
            fields={[
              {
                id: 'storybook.file',
                type: FieldType.FILE,
                configuration: {
                  maxFileSize: 1 * 1024 * 1024,
                  acceptedFileTypes: ['image/jpeg'],
                  fileName: {
                    defaultMessage: 'Uploaded photo',
                    description: 'The title for the file input',
                    id: 'storybook.file.label'
                  }
                },
                label: {
                  id: 'storybook.file.label',
                  defaultMessage: 'Upload your captured photo',
                  description: 'The title for the file input'
                }
              }
            ]}
            id="my-form"
            siblingValues={null}
          />
        )
      },
      initialPath: '/event/123-kalsnk-213'
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await canvas.findByText('Upload your captured photo')

    const fileInput = await canvas.findByRole('button', {
      name: /upload/i
    })

    const input = canvasElement.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement

    await step(
      'Prevents upload of a file with an invalid file type',
      async () => {
        await userEvent.click(fileInput)

        const svgFile = new File(['treeSvg'], 'tree.svg', {
          type: MimeType.enum['image/svg+xml']
        })

        await userEvent.upload(input, svgFile)
        await canvas.findByText(
          'File format not supported. Please attach jpeg (max 1mb)'
        )
      }
    )

    await step(
      'Prevents upload of a file with an invalid file size',
      async () => {
        const largeFile = new File(['a'.repeat(1024 * 1025)], 'large.jpg', {
          type: MimeType.enum['image/jpeg']
        })

        await userEvent.upload(input, largeFile)
        await canvas.findByText('File size must be less than 1mb')
      }
    )

    await step('Accepts file of valid size and type', async () => {
      // Must be a real, decodable image — fake bytes upload fine but can
      // never render in an <img>, regardless of caching.
      const validFile = await createImageFile('valid.jpg', 100, 100)

      await userEvent.upload(input, validFile)

      await canvas.findByRole('button', { name: 'Uploaded photo' })
    })

    await step('Opens the uploaded file without an error', async () => {
      // Retries the click too: the link can briefly stay non-interactive
      // right after upload.
      await waitFor(async () => {
        await userEvent.click(
          canvas.getByRole('button', { name: 'Uploaded photo' })
        )
      })

      // Both checks belong inside the same retrying waitFor: onError/onload
      // fire asynchronously, so a one-off check right after the click can
      // pass by observing the <img> before it has actually settled.
      await waitFor(async () => {
        await expect(
          canvas.queryByText('Failed to load document')
        ).not.toBeInTheDocument()

        const img = canvasElement.querySelector(
          'img'
        ) as HTMLImageElement | null
        await expect(img).not.toBeNull()
        await expect(Boolean(img?.complete && img.naturalWidth > 0)).toBe(true)
      })
    })
  }
}

export const FileInputPdfWithPreview: Story = {
  name: 'File input PDF with preview modal',
  parameters: {
    layout: 'centered',
    reactRouter: {
      router: {
        path: '/event/:eventId',
        element: (
          <StyledFormFieldGenerator
            annotates={null}
            attachmentPath={eventAttachmentPath(storybookEventId)}
            conditionalContext={getTestValidatorContext(
              TestUserRole.enum.LOCAL_REGISTRAR
            )}
            fields={[
              {
                id: 'storybook.file',
                type: FieldType.FILE,
                configuration: {
                  maxFileSize: 5 * 1024 * 1024,
                  acceptedFileTypes: ['application/pdf'],
                  fileName: {
                    defaultMessage: 'Uploaded PDF document',
                    description: 'The name for the uploaded PDF file',
                    id: 'storybook.file.pdf.filename'
                  }
                },
                label: {
                  id: 'storybook.file.pdf.label',
                  defaultMessage: 'Upload a PDF document',
                  description: 'The title for the PDF file input'
                }
              }
            ]}
            id="my-form"
            siblingValues={null}
          />
        )
      },
      initialPath: '/event/123-kalsnk-213'
    }
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)

    await canvas.findByText('Upload a PDF document')

    const input = canvasElement.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement

    await step('Uploads a valid PDF file', async () => {
      const pdfFile = new File([TestPdf], 'document.pdf', {
        type: MimeType.enum['application/pdf']
      })

      // user-event v14 only treats audio/*, image/*, video/* as wildcards.
      // application/* is not handled, so PDF files are silently dropped.
      // Temporarily clear accept to bypass the filter.
      const originalAccept = input.accept
      input.accept = ''
      await userEvent.upload(input, pdfFile)
      input.accept = originalAccept

      await canvas.findByRole('button', { name: 'Uploaded PDF document' })
    })

    // Mock fetch so PDF.js can load the file in Storybook (no service worker available)
    const originalFetch = window.fetch
    window.fetch = async (url, ...args) => {
      if (String(url).includes('.pdf')) {
        return new Response(new Blob([TestPdf], { type: 'application/pdf' }), {
          status: 200,
          headers: { 'Content-Type': 'application/pdf' }
        })
      }
      return originalFetch(url as RequestInfo, ...args)
    }

    await step(
      'Clicking uploaded link opens PDF preview modal and shows loading state',
      async () => {
        const uploadedLink = await canvas.findByRole('button', {
          name: 'Uploaded PDF document'
        })
        await userEvent.click(uploadedLink)

        await expect(
          canvasElement.querySelector('#preview_image_field')
        ).not.toBeNull()

        // Loading... is shown immediately while PDF.js fetches and parses the file
        await canvas.findByText('Loading...')
      }
    )

    await step('PDF is rendered to canvas after loading', async () => {
      // PDF.js renders each page as a <canvas> element inside the viewer container
      await waitFor(
        async () => {
          await expect(canvas.queryByText('Failed to load PDF')).toBeNull()
          await expect(
            canvasElement.querySelector('#preview_image_field canvas')
          ).not.toBeNull()
        },
        { timeout: 10000 }
      )
    })

    window.fetch = originalFetch
  }
}

const PASSPORT_TARGET_SIZE = { width: 350, height: 450 }

/**
 * A file field configured to crop uploads down to `targetSize`.
 */
function maxImageSizeParameters(targetSize: { width: number; height: number }) {
  return {
    layout: 'centered',
    reactRouter: {
      router: {
        path: '/event/:eventId',
        element: (
          <StyledFormFieldGenerator
            annotates={null}
            attachmentPath={eventAttachmentPath(storybookEventId)}
            conditionalContext={getTestValidatorContext(
              TestUserRole.enum.LOCAL_REGISTRAR
            )}
            fields={[
              {
                id: 'storybook.file',
                type: FieldType.FILE,
                configuration: {
                  maxFileSize: 1 * 1024 * 1024,
                  acceptedFileTypes: ['image/jpeg'],
                  maxImageSize: { targetSize },
                  fileName: {
                    defaultMessage: 'Uploaded photo',
                    description: 'The title for the file input',
                    id: 'storybook.file.label'
                  }
                },
                label: {
                  id: 'storybook.file.label',
                  defaultMessage: 'Upload your captured photo',
                  description: 'The title for the file input'
                }
              }
            ]}
            id="my-form"
            siblingValues={null}
          />
        )
      },
      initialPath: '/event/123-kalsnk-213'
    }
  }
}

/**
 * Uploads an image larger than the configured target size, which opens the
 * crop & resize editor.
 */
async function uploadOversizedImage(canvasElement: HTMLElement) {
  const canvas = within(canvasElement)
  await canvas.findByText('Upload your captured photo')

  await userEvent.click(await canvas.findByRole('button', { name: /upload/i }))

  const input = canvasElement.querySelector(
    'input[type="file"]'
  ) as HTMLInputElement

  await userEvent.upload(
    input,
    await createImageFile('largeImage.jpg', 400, 400)
  )
  await canvas.findByText('Crop & resize image')
}

async function applyCrop(canvasElement: HTMLElement) {
  const canvas = within(canvasElement)

  await userEvent.click(await canvas.findByRole('button', { name: 'Apply' }))
  await canvas.findByRole('button', { name: 'Uploaded photo' })
}

export const FileInputButtonMaxImage: Story = {
  name: 'File input without option with maxImageSize configuration',
  parameters: maxImageSizeParameters({ width: 200, height: 200 }),
  play: async ({ canvasElement, step }) => {
    await step(
      'Opens up image resizing when image exceeds maxImageSize',
      async () => uploadOversizedImage(canvasElement)
    )

    await step('Clicking apply button adds the cropped image', async () =>
      applyCrop(canvasElement)
    )
  }
}

export const FileInputCropWindowMatchesTargetSize: Story = {
  name: 'File input crop window matches the configured output aspect ratio',
  parameters: maxImageSizeParameters(PASSPORT_TARGET_SIZE),
  play: async ({ canvasElement, step }) => {
    await step(
      'Opens up image resizing when image exceeds maxImageSize',
      async () => uploadOversizedImage(canvasElement)
    )

    await step(
      'Crop window is rectangular and matches the configured aspect ratio',
      async () => {
        await waitFor(async () => {
          const cropWindow = canvasElement.querySelector(
            '[data-testid="cropper"]'
          ) as HTMLElement | null

          await expect(cropWindow).not.toBeNull()
          await expect(
            cropWindow?.classList.contains('reactEasyCrop_CropAreaRound')
          ).toBe(false)

          const { width, height } = (
            cropWindow as HTMLElement
          ).getBoundingClientRect()

          await expect(width / height).toBeCloseTo(
            PASSPORT_TARGET_SIZE.width / PASSPORT_TARGET_SIZE.height,
            2
          )
        })
      }
    )

    await step('Clicking apply button adds the cropped image', async () =>
      applyCrop(canvasElement)
    )
  }
}
