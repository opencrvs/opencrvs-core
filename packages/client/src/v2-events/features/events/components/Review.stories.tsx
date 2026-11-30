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
import { within, expect, fn, userEvent, waitFor } from 'storybook/test'
import React from 'react'
import superjson from 'superjson'
import { noop } from 'lodash'
import {
  ActionType,
  AddressFieldValue,
  AddressType,
  ConditionalType,
  defineDeclarationForm,
  field,
  FieldConfig,
  FieldType,
  DocumentPath,
  generateEventConfig,
  generateEventDocument,
  generateTranslationConfig,
  never,
  TENNIS_CLUB_DECLARATION_FORM,
  tennisClubMembershipEvent,
  toPlainDate,
  eventAttachmentPath
} from '@opencrvs/commons/client'
import { AppRouter, TRPCProvider } from '@client/v2-events/trpc'
import {
  storybookEventId,
  tennisClubMembershipEventDocument
} from '@client/v2-events/features/events/fixtures'
import { useModal } from '@client/v2-events/hooks/useModal'
import {
  getTestValidatorContext,
  withValidatorContext
} from '../../../../../.storybook/decorators'
import {
  AcceptActionModalResult,
  Review,
  RejectActionModalResult
} from './Review'

/* eslint-disable max-lines */
const mockDeclaration = {
  'applicant.name': {
    firstname: 'John',
    surname: 'Doe'
  },
  'applicant.dob': '1990-01-01',
  'applicant.address': {
    country: 'FAR',
    addressType: AddressType.DOMESTIC,
    administrativeArea: '27160bbd-32d1-4625-812f-860226bfb92a',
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
}

const meta: Meta<typeof Review.Body> = {
  title: 'Components/Review',
  component: Review.Body,
  args: {
    formConfig: TENNIS_CLUB_DECLARATION_FORM,
    form: mockDeclaration,
    onEdit: noop,
    title: 'Member declaration for John Doe'
  },
  decorators: [
    (Story, context) => (
      <TRPCProvider>
        <React.Suspense>
          <Story {...context} />
        </React.Suspense>
      </TRPCProvider>
    ),
    withValidatorContext
  ]
}

export default meta

type Story = StoryObj<typeof Review.Body>
const tRPCMsw = createTRPCMsw<AppRouter>({
  links: [
    httpLink({
      url: '/api/events'
    })
  ],
  transformer: { input: superjson, output: superjson }
})

export const ReviewWithoutChanges: Story = {
  parameters: {
    msw: {
      handlers: {
        event: [
          tRPCMsw.event.get.query(() => {
            return tennisClubMembershipEventDocument
          })
        ]
      }
    }
  }
}

export const ReviewWithValidationErrors: Story = {
  parameters: {
    msw: {
      handlers: {
        event: [
          tRPCMsw.event.get.query(() => {
            return tennisClubMembershipEventDocument
          })
        ]
      }
    }
  },
  args: {
    form: {
      // @ts-ignore
      'applicant.name': {
        firstname: 'Mia',
        surname: undefined
      },
      // @ts-ignore
      'applicant.dob': undefined,
      'applicant.email': 'mia@',
      'applicant.address': {
        country: 'FAR',
        addressType: AddressType.DOMESTIC,
        administrativeArea: 'invalid-uuid'
      } as AddressFieldValue
    }
  },
  render: function Component(args) {
    const [modal, openModal] = useModal()

    async function handleRejection() {
      await openModal<RejectActionModalResult | null>((close) => (
        <Review.ActionModal.Reject
          attachmentPath={eventAttachmentPath(storybookEventId)}
          close={close}
          event={tennisClubMembershipEventDocument}
          eventConfiguration={tennisClubMembershipEvent}
        />
      ))
    }
    return (
      <Review.Body
        {...args}
        form={this.args?.form || {}}
        formConfig={TENNIS_CLUB_DECLARATION_FORM}
        title="My test action"
        onEdit={noop}
      >
        {modal}
      </Review.Body>
    )
  }
}

export const ReviewWithConditionallyHiddenFields: Story = {
  parameters: {
    msw: {
      handlers: {
        event: [
          tRPCMsw.event.get.query(() => {
            return tennisClubMembershipEventDocument
          })
        ]
      }
    }
  },
  args: {
    form: {
      firstname: 'Mia∞$∞©@£$',
      'favourite-animal': 'cat',
      'are-you-feeling-all-right': true
    }
  },
  render: function Component(args) {
    const [modal, openModal] = useModal()

    return (
      <Review.Body
        {...args}
        form={this.args?.form || {}}
        formConfig={defineDeclarationForm({
          label: {
            id: 'declaration.form.label',
            defaultMessage:
              'Form for testing conditionally hidden fields on review page',
            description: ''
          },
          pages: [
            {
              id: 'page1',
              title: {
                id: 'page1.title',
                defaultMessage: 'Page 1 Title',
                description: ''
              },
              fields: [
                // This field should be hidden, since condition is not met
                {
                  id: 'firstname',
                  type: FieldType.TEXT,
                  conditionals: [
                    {
                      type: ConditionalType.DISPLAY_ON_REVIEW,
                      conditional: field('firstname').isValidEnglishName()
                    }
                  ],
                  label: {
                    defaultMessage: 'First name',
                    description: '',
                    id: 'firstname.label'
                  }
                },
                {
                  id: 'favourite-animal',
                  type: FieldType.RADIO_GROUP,
                  // This field should be shown, since both conditions are met
                  conditionals: [
                    {
                      type: ConditionalType.SHOW,
                      conditional: field('firstname').isEqualTo('Mia∞$∞©@£$')
                    },
                    {
                      type: ConditionalType.DISPLAY_ON_REVIEW,
                      conditional: field('favourite-animal').isEqualTo('cat')
                    }
                  ],
                  label: {
                    defaultMessage: 'Favourite animal',
                    description: '',
                    id: 'favourite-animal.label'
                  },
                  options: [
                    {
                      value: 'dog',
                      label: {
                        id: 'favourite-animal.dog',
                        defaultMessage: 'Dog',
                        description: ''
                      }
                    },
                    {
                      value: 'cat',
                      label: {
                        id: 'favourite-animal.cat',
                        defaultMessage: 'Cat',
                        description: ''
                      }
                    }
                  ]
                },
                // These fields should be shown, since there are no conditions
                {
                  id: 'has-it-been-a-nice-day',
                  type: FieldType.CHECKBOX,
                  conditionals: [],
                  label: {
                    defaultMessage: 'Has it been a nice day?',
                    description: '',
                    id: 'has-it-been-a-nice-day.label'
                  }
                },
                {
                  id: 'are-you-feeling-all-right',
                  type: FieldType.CHECKBOX,
                  conditionals: [],
                  label: {
                    defaultMessage: 'Are you feeling all right?',
                    description: '',
                    id: 'are-you-feeling-all-right.label'
                  }
                }
              ]
            }
          ]
        })}
        title="My review page for testing conditionally hidden fields"
        onEdit={noop}
      >
        {modal}
      </Review.Body>
    )
  }
}

const singlePageFormWithRequiredField = defineDeclarationForm({
  label: {
    id: 'accordion.test.form.label',
    defaultMessage: 'Accordion test form',
    description: ''
  },
  pages: [
    {
      id: 'page1',
      title: {
        id: 'accordion.test.page1.title',
        defaultMessage: 'Section with required field',
        description: ''
      },
      fields: [
        {
          id: 'required-field',
          type: FieldType.TEXT,
          required: true,
          conditionals: [],
          label: {
            id: 'accordion.test.required-field.label',
            defaultMessage: 'Required field',
            description: ''
          }
        }
      ]
    }
  ]
})

const singlePageFormWithOptionalField = defineDeclarationForm({
  label: {
    id: 'accordion.test.optional.form.label',
    defaultMessage: 'Accordion test form with optional fields',
    description: ''
  },
  pages: [
    {
      id: 'page1',
      title: {
        id: 'accordion.test.optional.page1.title',
        defaultMessage: 'Section with optional field',
        description: ''
      },
      fields: [
        {
          id: 'optional-field',
          type: FieldType.TEXT,
          required: false,
          conditionals: [],
          label: {
            id: 'accordion.test.optional-field.label',
            defaultMessage: 'Optional field',
            description: ''
          }
        }
      ]
    }
  ]
})

export const AccordionExpandedWhenPageHasRequiredFields: Story = {
  name: 'Accordion: expanded when page has required fields',
  args: {
    form: {},
    formConfig: singlePageFormWithRequiredField,
    title: 'Accordion expand test - required fields'
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Page has required fields, so accordion should be expanded even with no values
    await expect(await canvas.findByText('Hide')).toBeInTheDocument()
    await expect(canvas.queryByText('Show')).not.toBeInTheDocument()
  }
}

export const AccordionExpandedWhenFieldsAreCompleted: Story = {
  name: 'Accordion: expanded when fields have values',
  args: {
    form: { 'optional-field': 'some value' },
    formConfig: singlePageFormWithOptionalField,
    title: 'Accordion expand test - completed fields'
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Page has no required fields but a field has a value, so accordion should be expanded
    await expect(await canvas.findByText('Hide')).toBeInTheDocument()
    await expect(canvas.queryByText('Show')).not.toBeInTheDocument()
  }
}

export const AccordionCollapsedWhenNoRequiredFieldsAndNoValues: Story = {
  name: 'Accordion: collapsed when no required fields and no values',
  args: {
    form: {},
    formConfig: singlePageFormWithOptionalField,
    title: 'Accordion collapse test'
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Page has no required fields and no values, so accordion should be collapsed
    await expect(await canvas.findByText('Show')).toBeInTheDocument()
    await expect(canvas.queryByText('Hide')).not.toBeInTheDocument()
  }
}

/**
 * Mirrors a household member page: nothing required, a checkbox kept off the
 * review page and a field it reveals.
 */
const memberPageForm = defineDeclarationForm({
  label: {
    id: 'accordion.test.member.form.label',
    defaultMessage: 'Accordion test form with a member page',
    description: ''
  },
  pages: [
    {
      id: 'member',
      title: {
        id: 'accordion.test.member.title',
        defaultMessage: 'Member',
        description: ''
      },
      fields: [
        {
          id: 'member.name',
          type: FieldType.NAME,
          required: false,
          label: {
            id: 'accordion.test.member.name.label',
            defaultMessage: 'Member name',
            description: ''
          }
        },
        {
          id: 'member.exactDateUnknown',
          type: FieldType.CHECKBOX,
          required: false,
          conditionals: [
            {
              type: ConditionalType.DISPLAY_ON_REVIEW,
              conditional: never()
            }
          ],
          label: {
            id: 'accordion.test.member.exactDateUnknown.label',
            defaultMessage: 'Exact date unknown',
            description: ''
          }
        },
        {
          id: 'member.age',
          type: FieldType.NUMBER,
          required: false,
          conditionals: [
            {
              type: ConditionalType.SHOW,
              conditional: field('member.exactDateUnknown').isEqualTo(true)
            }
          ],
          label: {
            id: 'accordion.test.member.age.label',
            defaultMessage: 'Age',
            description: ''
          }
        }
      ]
    }
  ]
})

export const AccordionCollapsedWhenPageWasCleared: Story = {
  name: 'Accordion: collapsed when a cleared page leaves only empty or hidden values',
  args: {
    form: {
      'member.name': { firstname: '', surname: '' },
      'member.exactDateUnknown': false,
      'member.age': 34
    },
    formConfig: memberPageForm,
    title: 'Accordion collapse test - cleared page'
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByText('Show')).toBeInTheDocument()
    await expect(canvas.queryByText('Hide')).not.toBeInTheDocument()
  }
}

export const AccordionExpandedWhenMemberHasAValue: Story = {
  name: 'Accordion: expanded when a member field shown on review has a value',
  args: {
    form: {
      'member.name': { firstname: '', surname: 'Lovelace' },
      'member.exactDateUnknown': false
    },
    formConfig: memberPageForm,
    title: 'Accordion expand test - member with a value'
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByText('Hide')).toBeInTheDocument()
    await expect(canvas.queryByText('Show')).not.toBeInTheDocument()
  }
}

const annotationTextField: FieldConfig = {
  id: 'annotation.comment',
  type: FieldType.TEXT,
  conditionals: [],
  label: {
    id: 'annotation.comment.label',
    defaultMessage: 'Comment',
    description: 'Label for annotation comment field'
  }
}

const reviewCommentField: FieldConfig = {
  id: 'review.comment',
  type: FieldType.TEXT,
  label: {
    id: 'review.comment.label',
    defaultMessage: 'Comment',
    description: 'Label for review comment field'
  }
}

const reviewSignatureField: FieldConfig = {
  id: 'review.signature',
  type: FieldType.SIGNATURE,
  conditionals: [],
  signaturePromptLabel: {
    id: 'review.signature.prompt',
    defaultMessage: 'Please sign here',
    description: 'Prompt label for review signature modal'
  },
  label: {
    id: 'review.signature.label',
    defaultMessage: 'Signature',
    description: 'Label for review signature field'
  },
  configuration: {
    maxFileSize: 5 * 1024 * 1024
  }
}

const annotationPrintButtonField: FieldConfig = {
  id: 'annotation.printButton',
  type: FieldType.ALPHA_PRINT_BUTTON,
  conditionals: [],
  label: {
    id: 'annotation.printButton.label',
    defaultMessage: 'Print',
    description: 'Label for annotation print button field'
  },
  configuration: {
    template: 'birth-certificate'
  }
}

const annotationConditionalTextField: FieldConfig = {
  id: 'annotation.conditionalField',
  type: FieldType.TEXT,
  conditionals: [
    {
      type: ConditionalType.DISPLAY_ON_REVIEW,
      conditional: field('annotation.conditionalField').isEqualTo('show-me')
    }
  ],
  label: {
    id: 'annotation.conditionalField.label',
    defaultMessage: 'Conditional field',
    description: 'Label for conditionally shown annotation field'
  }
}

/**
 * During record creation the annotation fields (e.g. signature, comment) are shown
 * as editable inputs via FormFieldGenerator. The readonly list of annotations is
 * not shown because there are no previously submitted annotation values to display.
 *
 * Requires reactRouter with /event/:eventId so SignatureField.Input can upload files.
 */
export const ReviewDuringCreateNoAnnotationFields: Story = {
  parameters: {
    reactRouter: {
      router: {
        path: '/event/:eventId',
        element: (
          <Review.Body
            anchor={toPlainDate('2025-01-01')}
            annotation={{}}
            attachmentPath={eventAttachmentPath(storybookEventId)}
            conditionalContext={getTestValidatorContext()}
            form={mockDeclaration}
            formConfig={TENNIS_CLUB_DECLARATION_FORM}
            readonlyMode={false}
            reviewFields={[reviewCommentField, reviewSignatureField]}
            title="Member declaration for John Doe"
            onAnnotationChange={noop}
            onEdit={noop}
          />
        )
      },
      initialPath: '/event/test-event-123'
    }
  }
}

export const ReadonlyAnnotationList: Story = {
  args: {
    readonlyMode: true,
    reviewFields: [annotationTextField],
    annotation: {
      'annotation.comment': 'Only annotation'
    }
  }
}

export const ReadonlyAnnotationHidesAlphaPrintButton: Story = {
  args: {
    readonlyMode: true,
    reviewFields: [annotationTextField, annotationPrintButtonField],
    annotation: {
      'annotation.comment': 'Hides alpha print button',
      'annotation.printButton': null
    }
  }
}

export const ReadonlyAnnotationFromNotifyAction: Story = {
  args: {
    readonlyMode: true,
    reviewFields: [annotationTextField],
    annotation: {
      'annotation.comment': 'Notified by field agent'
    }
  }
}

export const ReadonlyAnnotationConditionallyHiddenField: Story = {
  args: {
    readonlyMode: true,
    reviewFields: [annotationTextField, annotationConditionalTextField],
    annotation: {
      'annotation.comment': 'Always visible. One field hidden.',
      // condition not satisfied — value does not equal 'show-me'
      'annotation.conditionalField': 'hidden-value'
    }
  }
}

export const ReadonlyAnnotationConditionallyShownField: Story = {
  args: {
    readonlyMode: true,
    reviewFields: [annotationTextField, annotationConditionalTextField],
    annotation: {
      'annotation.comment': 'Always visible.',
      // condition satisfied — value equals 'show-me'
      'annotation.conditionalField': 'show-me'
    }
  }
}

export const ReadonlyNoAnnotationSection: Story = {
  args: {
    readonlyMode: true,
    reviewFields: undefined,
    annotation: undefined
  }
}

export const ReadonlyAnnotationWithSignature: Story = {
  args: {
    readonlyMode: true,
    reviewFields: [reviewCommentField, reviewSignatureField],
    annotation: {
      'review.comment': 'commentsssdsdsds',
      'review.signature': {
        path: '4f095fc4-4312-4de2-aa38-86dcc0f71044.png' as DocumentPath,
        type: 'image/png',
        originalFilename: 'signature-review____signature-1773128010978.png'
      }
    }
  }
}

const modalCommentsField: FieldConfig = {
  id: 'comments',
  type: FieldType.TEXTAREA,
  conditionals: [],
  label: generateTranslationConfig('Comments')
}

const modalCategoryField: FieldConfig = {
  id: 'category',
  type: FieldType.SELECT,
  conditionals: [],
  label: generateTranslationConfig('Category'),
  options: [
    { value: 'option-a', label: generateTranslationConfig('Option A') },
    { value: 'option-b', label: generateTranslationConfig('Option B') }
  ]
}

const acceptModalRequiredField: FieldConfig = {
  id: 'required-comment',
  type: FieldType.TEXT,
  required: true,
  conditionals: [],
  label: generateTranslationConfig('Required comment')
}

/**
 * AcceptActionModal (Review.ActionModal.Accept) renders configurable form fields
 * via FormFieldGenerator. With no required fields present, there are no
 * validation errors, so the confirm button starts out enabled.
 */
export const AcceptModalWithFormFields: Story = {
  render: function Component() {
    return (
      <Review.ActionModal.Accept
        action="Declare"
        attachmentPath={eventAttachmentPath(storybookEventId)}
        close={fn()}
        copy={{
          title: generateTranslationConfig('Declare this event?'),
          onConfirm: generateTranslationConfig('Confirm')
        }}
        declaration={{}}
        event={tennisClubMembershipEventDocument}
        eventConfiguration={tennisClubMembershipEvent}
        eventType="Tennis club membership"
        fields={[modalCommentsField, modalCategoryField]}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    await expect(await canvas.findByText('Comments')).toBeInTheDocument()
    await expect(await canvas.findByText('Category')).toBeInTheDocument()

    const confirmButton = await canvas.findByRole('button', {
      name: 'Confirm'
    })
    await expect(confirmButton).toBeEnabled()
  }
}

/**
 * A print button configured in the action dialog prints the record the action
 * is taken on. The dialog has to hand that record over: without it the button
 * throws and the page falls back to the error screen.
 */
export const AcceptModalWithPrintButton: Story = {
  render: function Component() {
    return (
      <Review.ActionModal.Accept
        action="Declare"
        attachmentPath={eventAttachmentPath(storybookEventId)}
        close={fn()}
        copy={{
          title: generateTranslationConfig('Declare this event?'),
          onConfirm: generateTranslationConfig('Confirm')
        }}
        declaration={{}}
        event={tennisClubMembershipEventDocument}
        eventConfiguration={tennisClubMembershipEvent}
        eventType="Tennis club membership"
        fields={[
          {
            id: 'modal-print',
            type: FieldType.ALPHA_PRINT_BUTTON,
            conditionals: [],
            label: generateTranslationConfig('Print'),
            configuration: { template: 'simple-certificate' }
          }
        ]}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    const printButton = await canvas.findByTestId('modal-print')
    await expect(printButton).toBeEnabled()
  }
}

const acceptModalRequiredFieldClose =
  fn<(result: AcceptActionModalResult | null) => void>()

/**
 * When a configured field is required, the confirm button is disabled until
 * the field has a valid value. Confirming afterwards resolves `close` with
 * the entered value.
 */
export const AcceptModalWithRequiredField: Story = {
  render: function Component() {
    return (
      <Review.ActionModal.Accept
        action="Declare"
        attachmentPath={eventAttachmentPath(storybookEventId)}
        close={acceptModalRequiredFieldClose}
        copy={{
          title: generateTranslationConfig('Declare this event?'),
          onConfirm: generateTranslationConfig('Confirm')
        }}
        declaration={{}}
        event={tennisClubMembershipEventDocument}
        eventConfiguration={tennisClubMembershipEvent}
        eventType="Tennis club membership"
        fields={[acceptModalRequiredField]}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    const confirmButton = await canvas.findByRole('button', {
      name: 'Confirm'
    })
    await expect(confirmButton).toBeDisabled()

    const input = await canvas.findByTestId('text__required-comment')
    await userEvent.type(input, 'Looks good to me')
    await userEvent.tab()

    await expect(confirmButton).toBeEnabled()

    // The required-field error must clear once the committed value is valid
    await waitFor(async () =>
      expect(canvas.queryByText('Required')).not.toBeInTheDocument()
    )

    await userEvent.click(confirmButton)

    await waitFor(async () =>
      expect(acceptModalRequiredFieldClose).toHaveBeenCalledWith({
        values: { 'required-comment': 'Looks good to me' }
      })
    )
  }
}

const rejectModalWithFormFieldsClose =
  fn<(result: RejectActionModalResult | null) => void>()

/**
 * RejectActionModal already has a core-defined form: the rejection reason
 * textarea. Config-defined fields render below it, and their values are
 * resolved alongside the reason on confirm.
 */
export const RejectModalWithFormFields: Story = {
  render: function Component() {
    return (
      <Review.ActionModal.Reject
        attachmentPath={eventAttachmentPath(storybookEventId)}
        close={rejectModalWithFormFieldsClose}
        event={tennisClubMembershipEventDocument}
        eventConfiguration={tennisClubMembershipEvent}
        fields={[modalCommentsField, modalCategoryField]}
      />
    )
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)

    // Core-defined reason field and config-defined fields render together
    const reasonInput = await canvas.findByTestId('reject-reason')
    await expect(await canvas.findByText('Comments')).toBeInTheDocument()
    await expect(await canvas.findByText('Category')).toBeInTheDocument()

    const confirmButton = await canvas.findByRole('button', {
      name: 'Send For Update'
    })
    // The core reason field gates the confirm button
    await expect(confirmButton).toBeDisabled()

    await userEvent.type(reasonInput, 'Missing supporting documents')
    await expect(confirmButton).toBeEnabled()

    const commentsInput = canvasElement.querySelector('textarea#comments')
    await expect(commentsInput).toBeInTheDocument()
    await userEvent.type(
      commentsInput as HTMLTextAreaElement,
      'Please attach the certificate'
    )
    await userEvent.tab()

    await userEvent.click(confirmButton)

    await waitFor(async () =>
      expect(rejectModalWithFormFieldsClose).toHaveBeenCalledWith({
        reason: 'Missing supporting documents',
        values: { comments: 'Please attach the certificate' }
      })
    )
  }
}

/** The date of birth in the declaration. */
const APPLICANT_DATE_OF_BIRTH = '2025-01-23'

/** A date of birth that the record does not have. */
const OTHER_DATE_OF_BIRTH = '1999-01-01'

/** Visible only when the declaration that the dialog annotates has this date of birth. */
const rejectFieldShownByDeclaration: FieldConfig = {
  id: 'missing-document',
  type: FieldType.TEXT,
  required: true,
  label: generateTranslationConfig('Missing document'),
  conditionals: [
    {
      type: ConditionalType.SHOW,
      conditional: field('applicant.dob').isEqualTo(APPLICANT_DATE_OF_BIRTH)
    }
  ]
}

/** Hidden, because the declaration has a different date of birth. */
const rejectFieldHiddenByDeclaration: FieldConfig = {
  id: 'other-note',
  type: FieldType.TEXT,
  label: generateTranslationConfig('Other note'),
  conditionals: [
    {
      type: ConditionalType.SHOW,
      conditional: field('applicant.dob').isEqualTo(OTHER_DATE_OF_BIRTH)
    }
  ]
}

const rejectDialogEventConfig = generateEventConfig({
  id: 'reject-dialog-test',
  fields: [
    {
      id: 'applicant.dob',
      type: FieldType.DATE,
      label: generateTranslationConfig('Date of birth')
    }
  ]
})

const rejectDialogEvent = generateEventDocument({
  configuration: rejectDialogEventConfig,
  actions: [
    { type: ActionType.CREATE },
    {
      type: ActionType.DECLARE,
      declarationOverrides: { 'applicant.dob': APPLICANT_DATE_OF_BIRTH }
    }
  ]
})

const rejectModalReadsDeclarationClose =
  fn<(result: RejectActionModalResult | null) => void>()

/**
 * The fields of the reject dialog annotate the declaration.
 * Their conditionals and validations read the declaration values.
 */
export const RejectModalReadsDeclaration: Story = {
  render: function Component() {
    return (
      <Review.ActionModal.Reject
        attachmentPath={eventAttachmentPath(rejectDialogEvent.id)}
        close={rejectModalReadsDeclarationClose}
        event={rejectDialogEvent}
        eventConfiguration={rejectDialogEventConfig}
        fields={[rejectFieldShownByDeclaration, rejectFieldHiddenByDeclaration]}
      />
    )
  },
  play: async ({ canvasElement, step }) => {
    const canvas = within(canvasElement)
    const confirmButton = await canvas.findByRole('button', {
      name: 'Send For Update'
    })

    await step('The declaration decides which fields show', async () => {
      await canvas.findByText('Missing document')
      await expect(canvas.queryByText('Other note')).not.toBeInTheDocument()
    })

    await step(
      'The visible required field blocks the confirm button',
      async () => {
        await userEvent.type(
          await canvas.findByTestId('reject-reason'),
          'Missing supporting documents'
        )
        await expect(confirmButton).toBeDisabled()
      }
    )

    await step('The dialog sends the value of the visible field', async () => {
      await userEvent.type(
        await canvas.findByTestId('text__missing-document'),
        'Birth certificate'
      )
      await userEvent.tab()
      await expect(confirmButton).toBeEnabled()

      await userEvent.click(confirmButton)

      await waitFor(async () =>
        expect(rejectModalReadsDeclarationClose).toHaveBeenCalledWith({
          reason: 'Missing supporting documents',
          values: { 'missing-document': 'Birth certificate' }
        })
      )
    })
  }
}
