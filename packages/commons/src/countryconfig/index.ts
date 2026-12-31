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

import * as z from 'zod/v4'
import {
  ActionTypes,
  BaseDeclarationActionInput,
  EventDocument,
  IntegrationConfig,
  VersionedEventConfig,
  WorkqueueConfig
} from '../events'
import { CertificateConfig } from '../events/offline/CertificateConfig'
import { ApplicationConfig } from '../application-config'
import { Role } from '../users/Role'
import { TriggerEvent, TriggerPayload } from '../notification/UserNotifications'
import { ZodOpenApiPathsObject } from 'zod-openapi'
import { InitialUser, SeedLocations } from './seed-data'
import { CoreTelemetryReport } from './telemetry'

export * from './seed-data'
export * from './telemetry'

const ok = { '200': { description: '200 OK' } }

function jsonBody(schema: z.ZodType) {
  return { content: { 'application/json': { schema } } }
}

function okWith(schema: z.ZodType) {
  return { '200': { description: '200 OK', ...jsonBody(schema) } }
}

export const countryConfigApi: ZodOpenApiPathsObject = {
  '/ping': {
    get: {
      tags: ['Health'],
      description:
        'Check that the country config server runs. The events service calls this route and does not sign the request.',
      security: [],
      responses: okWith(z.object({ success: z.boolean() }))
    }
  },

  '/config/application': {
    get: {
      tags: ['Configuration'],
      description:
        'Get the application configuration. Country config can add more fields for its own client code.',
      responses: okWith(
        // JSON cannot hold a RegExp, so core receives the pattern as a string.
        ApplicationConfig.extend({ PHONE_NUMBER_PATTERN: z.string() }).loose()
      )
    }
  },

  '/config/events': {
    get: {
      tags: ['Configuration'],
      description: 'Get the event configurations.',
      responses: okWith(z.array(VersionedEventConfig))
    }
  },

  '/config/workqueues': {
    get: {
      tags: ['Configuration'],
      description: 'Get the workqueue configurations.',
      responses: okWith(z.array(WorkqueueConfig))
    }
  },

  '/config/roles': {
    get: {
      tags: ['Configuration'],
      description: 'Get the user roles and their scopes.',
      responses: okWith(z.array(Role))
    }
  },

  '/config/integrations': {
    get: {
      tags: ['Configuration'],
      description:
        'Get the integrations that the country config declares. The events service makes a system client for each one. If the route returns 404, the events service does not change any integration.',
      responses: okWith(z.array(IntegrationConfig))
    }
  },

  '/certificates': {
    get: {
      tags: ['Configuration'],
      description:
        'Get the certificate templates. Country config can add more fields to each template.',
      responses: okWith(z.array(CertificateConfig.loose()))
    }
  },

  '/config/users': {
    get: {
      tags: ['Seed-data'],
      description:
        'Get the initial users. The data seeder reads them during seeding.',
      responses: okWith(z.array(InitialUser))
    }
  },

  '/config/locations': {
    get: {
      tags: ['Seed-data'],
      description:
        'Get the administrative areas and the locations. The data seeder reads them during seeding.',
      responses: okWith(SeedLocations)
    }
  },

  '/trigger/events/{eventType}/actions/{actionType}': {
    post: {
      tags: ['Events'],
      description:
        'Ask country config to confirm an action. Core sends the record (an `EventDocument`) with the requested action. Return 200 to accept the action, 202 to confirm it later, or 400 to reject it. Core treats every other status as a failure.',
      requestParams: {
        path: z.object({
          eventType: z.string(),
          actionType: ActionTypes
        })
      },
      requestBody: jsonBody(EventDocument),
      responses: {
        '200': {
          description:
            'Country config accepts the action. The body can add to the declaration and the annotation of the action. For a `REGISTER` action, the body must have the `registrationNumber`.',
          ...jsonBody(
            BaseDeclarationActionInput.pick({
              declaration: true,
              annotation: true
            })
              .partial()
              .extend({ registrationNumber: z.string().optional() })
          )
        },
        '202': {
          description:
            'Country config confirms or rejects the action later through the events API. Core accepts 202 only when the request does not keep the assignment for a next action (`keepAssignment`, `keepAssignmentIfAccepted` or `keepAssignmentIfRejected`), for example a `DECLARE` that a registrar sends before a `REGISTER`. Otherwise, core treats 202 as a failure.'
        },
        '400': { description: 'Country config rejects the action.' }
      }
    }
  },

  ...Object.fromEntries(
    Object.entries(TriggerPayload).map(([event, payload]) => [
      `/trigger/user/${event}`,
      {
        post: {
          tags: ['Notifications'],
          description:
            event === TriggerEvent.ALL_USER_NOTIFICATION
              ? 'Send an announcement by email. Core sends one request for each chunk of users. `recipient.email` is the user who made the announcement, and `recipient.bcc` has the email addresses of the users in the chunk.'
              : `Send the \`${event}\` notification to a user.`,
          requestBody: jsonBody(payload),
          responses: ok
        }
      }
    ])
  ),

  '/trigger/telemetry': {
    post: {
      tags: ['Telemetry'],
      description:
        'Receive the daily usage report from the events service. Country config decides if it sends the report to the status service.',
      requestBody: jsonBody(CoreTelemetryReport),
      responses: ok
    }
  },

  '/reindex': {
    post: {
      tags: ['Events'],
      description:
        'Receive a batch of records during a reindex. The events service sends all records in batches.',
      requestBody: jsonBody(z.array(EventDocument)),
      responses: ok
    }
  }
}
