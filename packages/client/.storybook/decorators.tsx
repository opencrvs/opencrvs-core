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
import type { Decorator } from '@storybook/react-vite'
import {
  FormConditionalContext,
  ActionFormConditionalContext,
  EventlessFormConditionalContext,
  EventConfig,
  EventDocument,
  getOrThrow,
  getTokenPayload,
  TestUserRole,
  V2_DEFAULT_MOCK_ADMINISTRATIVE_AREAS_MAP
} from '@opencrvs/commons/client'
import { testDataGenerator } from '@client/tests/test-data-generators'
import { getLeafAdministrativeAreaIds } from '@client/v2-events/hooks/useAdministrativeAreas'

const generator = testDataGenerator(1337)

/**
 *
 * @returns Storybook decorator that provides the context for conditionals in a form, based on the user role in the story parameters.
 *
 * @example Setting up meta for a story:
 *
 * const meta: Meta<FormFieldGeneratorProps> = {
    decorators: [
      (Story, context) => <TRPCProvider><Story {...context} /></TRPCProvider>,
      withValidatorContext
    ]
  }
 * @example Setting user role in a story:
export const DataDisplayWithConditionallyHiddenFields: StoryObj<
  typeof FormFieldGenerator
> = {
      parameters: {
        layout: 'centered',
        userRole: TestUserRole.enum.REGISTRATION_AGENT
      }
    }
 */
export const withValidatorContext: Decorator = (Story, context) => {
  const conditionalContext = getTestValidatorContext(
    context.parameters.userRole
  )

  return (
    <Story
      args={{ ...context.args, conditionalContext }}
      conditionalContext={conditionalContext}
    />
  )
}

function getTestUser(userRole?: TestUserRole) {
  let token

  if (userRole === TestUserRole.enum.FIELD_AGENT) {
    token = generator.user.token.fieldAgent
  } else if (userRole === TestUserRole.enum.LOCAL_SYSTEM_ADMIN) {
    token = generator.user.token.localSystemAdmin
  } else if (userRole === TestUserRole.enum.REGISTRATION_AGENT) {
    token = generator.user.token.registrationAgent
  } else if (userRole === TestUserRole.enum.COMMUNITY_LEADER) {
    token = generator.user.token.communityLeader
  } else if (userRole === TestUserRole.enum.PROVINCIAL_REGISTRAR) {
    token = generator.user.token.provincialRegistrar
  } else {
    token = generator.user.token.localRegistrar
  }

  return getOrThrow(
    getTokenPayload(token),
    'Token payload missing. User is not logged in'
  )
}

/**
 * Returns the context for conditionals in a form, for the given user role and event.
 * Without an event, the result is the context for a user form.
 */
export function getTestValidatorContext(
  userRole?: TestUserRole
): EventlessFormConditionalContext
export function getTestValidatorContext(
  userRole: TestUserRole | undefined,
  eventWithConfig: { event: EventDocument; eventConfig: EventConfig }
): ActionFormConditionalContext
export function getTestValidatorContext(
  userRole?: TestUserRole,
  eventWithConfig?: { event: EventDocument; eventConfig: EventConfig }
): FormConditionalContext {
  const eventlessContext = {
    user: getTestUser(userRole),
    leafAdminStructureLocationIds: getLeafAdministrativeAreaIds(
      V2_DEFAULT_MOCK_ADMINISTRATIVE_AREAS_MAP
    )
  }

  if (!eventWithConfig) {
    return { ...eventlessContext, eventDocument: null }
  }

  return {
    ...eventlessContext,
    eventDocument: eventWithConfig.event,
    eventConfig: eventWithConfig.eventConfig
  }
}
