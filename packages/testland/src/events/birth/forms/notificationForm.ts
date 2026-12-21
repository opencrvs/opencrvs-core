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

import {
  ConditionalType,
  defineDeclarationForm,
  FieldType,
  field,
  defineFormPage,
  FieldConfigInput,
  not,
  PageTypes
} from '@opencrvs/toolkit/events'
import {
  BIRTH_LATE_REGISTRATION_TARGET_DAYS,
  securePageWhileSealed,
  LATE_REGISTRATION_ANCHOR
} from '@countryconfig/events/utils'
import {
  childPage,
  typeOfBirthOptions,
  attendantAtBirthOptions
} from './pages/child'
import {
  farajalandNameConfig,
  invalidNameValidator,
  MAX_NAME_LENGTH
} from '../validators'
import { motherPage } from './pages/mother'
import { BirthVersion } from '../versions'
import { connectToMOSIPIdReader } from '@countryconfig/events/mosip'

/**
 * Child fields captured on a birth notification. The fields are taken from the
 * declaration form, so their values pre-fill the declaration.
 */
const NOTIFICATION_CHILD_FIELD_IDS = [
  'child.gender',
  'child.placeOfBirth',
  'child.birthLocation',
  'child.birthLocation.privateHome',
  'child.birthLocation.other',
  'child.weightAtBirth',
  'child.birthLocationId'
]

// Fields directly picked from the declaration form.
function pickedFields(version: BirthVersion) {
  return childPage(version).fields.filter(({ id }) =>
    NOTIFICATION_CHILD_FIELD_IDS.includes(id)
  )
}

// Fields which are different on the notification form.
function differentFields(version: BirthVersion): FieldConfigInput[] {
  return [
    {
      id: 'child.name',
      type: FieldType.NAME,
      required: true,
      configuration: {
        name: {
          firstname: { required: false },
          surname: { required: true }
        },
        maxLength: MAX_NAME_LENGTH
      },
      hideLabel: true,
      label: {
        defaultMessage: "Child's name",
        description: 'This is the label for the field',
        id: 'event.birth.action.declare.form.section.child.field.name.label'
      },
      validation: [invalidNameValidator('child.name')]
    },
    // For notification, dont allow late registration.
    {
      id: 'child.dob',
      analytics: true,
      type: FieldType.DATE,
      required: true,
      secured: true,
      validation: [
        {
          message: {
            defaultMessage: 'Must be a valid Birthdate',
            description: 'This is the error message for invalid date',
            id: 'event.birth.action.declare.form.section.child.field.dob.error'
          },
          validator: field('child.dob').isBefore().now()
        },
        {
          message: {
            defaultMessage: 'Late registration is not allowed',
            description: 'This is the error message for late registration',
            id: 'event.birth.action.notify.form.section.child.field.dob.error'
          },
          validator: field('child.dob')
            .isAfter()
            .days(BIRTH_LATE_REGISTRATION_TARGET_DAYS)
            .beforeAction(LATE_REGISTRATION_ANCHOR)
        }
      ],
      label: {
        defaultMessage: 'Date of birth',
        description: 'This is the label for the field',
        id: 'event.birth.action.declare.form.section.child.field.dob.label'
      }
    },
    // This field is required on the notification form, but optional on the declaration form.
    ...(version === BirthVersion.V2
      ? [
          {
            id: 'child.birthType',
            analytics: true,
            type: FieldType.SELECT,
            required: true,
            label: {
              defaultMessage: 'Type of birth',
              description: 'This is the label for the field',
              id: 'event.birth.action.declare.form.section.child.field.birthType.label'
            },
            options: typeOfBirthOptions
          }
        ]
      : []),
    // This field is required on the notification form, but optional on the declaration form.
    {
      id: 'child.attendantAtBirth',
      type: FieldType.SELECT,
      analytics: true,
      required: true,
      label: {
        defaultMessage: 'Attendant at birth',
        description: 'This is the label for the field',
        id: 'event.birth.action.declare.form.section.child.field.attendantAtBirth.label'
      },
      options: attendantAtBirthOptions
    }
  ]
}

/**
 * Mother's identity fields are picked from the declaration form, including the
 * MOSIP / E-Signet integration. `requireMotherDetails` in their conditionals is
 * always true here, as the notification form has neither the informant's
 * relation nor the "details not available" checkbox.
 */
const pickMotherFields = (version: BirthVersion, ids: string[]) =>
  motherPage(version).fields.filter(({ id }) => ids.includes(id))

function motherIdReaderFields(version: BirthVersion) {
  return pickMotherFields(version, [
    'mother.verified',
    'mother.query-params',
    'mother.verify-nid-http-fetch',
    'mother.fetch-loader',
    'mother.id-reader'
  ])
}

// The ID type is optional on a notification, so notifications without the
// mother's ID stay valid. Once a type is chosen, its ID number is required.
function motherIdFields(version: BirthVersion) {
  return pickMotherFields(version, [
    'mother.idType',
    'mother.nid',
    'mother.passport',
    'mother.brn'
  ]).map((f) => (f.id === 'mother.idType' ? { ...f, required: false } : f))
}

function notificationChildPage(version: BirthVersion) {
  return defineFormPage({
    id: 'child',
    type: PageTypes.enum.FORM,
    title: {
      defaultMessage: "Child's details",
      description: 'Form section title for Child',
      id: 'form.birth.child.title'
    },
    fields: [...differentFields(version), ...pickedFields(version)]
  })
}

function mothersPage(version: BirthVersion) {
  return defineFormPage({
    id: 'mother',
    type: PageTypes.enum.FORM,
    title: {
      defaultMessage: "Mother's details",
      description: 'Form section title for mothers details',
      id: 'form.section.mother.title'
    },
    fields: [
      ...motherIdReaderFields(version),
      connectToMOSIPIdReader(
        {
          id: 'mother.name',
          type: FieldType.NAME,
          required: true,
          configuration: farajalandNameConfig,
          hideLabel: true,
          label: {
            defaultMessage: "Mother's name",
            description: 'This is the label for the field',
            id: 'event.birth.action.declare.form.section.mother.field.name.label'
          },
          validation: [invalidNameValidator('mother.name')]
        },
        {
          valuePath: 'data.name',
          disableIf: ['pending', 'verified', 'authenticated']
        }
      ),
      connectToMOSIPIdReader(
        {
          id: 'mother.dob',
          type: 'DATE',
          required: true,
          secured: true,
          analytics: true,
          validation:
            version === BirthVersion.V2
              ? [
                  {
                    message: {
                      defaultMessage: 'Must be a valid birth date',
                      description: 'This is the error message for invalid date',
                      id: 'event.birth.action.declare.form.section.person.field.dob.error'
                    },
                    validator: field('mother.dob').isBefore().now()
                  },
                  {
                    message: {
                      defaultMessage:
                        "Birth date must be 18 years before child's birth date",
                      description:
                        "This is the error message for a birth date after child's birth date",
                      id: 'event.birth.action.declare.form.section.mother.dob.afterChild'
                    },
                    validator: field('mother.dob')
                      .isBefore()
                      .days(6570)
                      .fromDate(field('child.dob'))
                  }
                ]
              : [],
          label: {
            defaultMessage: 'Date of birth',
            description: 'This is the label for the field',
            id: 'event.birth.action.declare.form.section.person.field.dob.label'
          },
          // DATA fields also look up this config. Hide it, as the declaration does, when only the age is known.
          conditionals: [
            {
              type: ConditionalType.SHOW,
              conditional: not(field('mother.dobUnknown').isEqualTo(true))
            }
          ]
        },
        {
          valuePath: 'data.birthDate',
          disableIf: ['pending', 'verified', 'authenticated']
        }
      ),
      ...motherIdFields(version)
    ]
  })
}

export function birthNotificationForm(version: BirthVersion) {
  return defineDeclarationForm({
    label: {
      defaultMessage: 'Birth notification form',
      id: 'event.birth.action.notify.form.label',
      description: 'This is what the birth notification form is referred as'
    },
    pages: [
      securePageWhileSealed(notificationChildPage(version)),
      securePageWhileSealed(mothersPage(version))
    ]
  })
}
