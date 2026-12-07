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
import { bool, cleanEnv, makeValidator, port, str, url } from 'envalid'
import { z } from 'zod'

/** A UUID. Events rejects a client ID that is not a UUID. */
const uuid = makeValidator<string>((value) => z.uuid().parse(value))

export const env = cleanEnv(process.env, {
  DOMAIN: str({ devDefault: '*' }),
  GATEWAY_URL: url({ devDefault: 'http://localhost:7070' }),
  LOGIN_URL: url({ devDefault: 'http://localhost:3020/' }),
  CLIENT_APP_URL: url({ devDefault: 'http://localhost:3000/' }),
  COUNTRY_CONFIG_HOST: str({ default: '0.0.0.0' }),
  COUNTRY_CONFIG_PORT: port({ default: 3040 }),
  AUTH_URL: url({ devDefault: 'http://localhost:4040' }),
  COUNTRY_CONFIG_URL: url({ devDefault: 'http://localhost:3040' }),
  TWO_FA_ENABLED: bool({ default: true }),
  OPENCRVS_ENVIRONMENT: str({ devDefault: 'development' }),
  EVENTS_URL: url({ devDefault: 'http://localhost:5555/' }),
  ANALYTICS_DATABASE_URL: url({
    devDefault:
      'postgres://events_analytics:analytics_password@localhost:5432/events',
    desc: 'The database URL for reads and writes to `analytics.events`. See `/infrastructure/postgres/setup-analytics.sh` for how the default database is set up for your country.'
  }),
  TELEMETRY_ENABLED: bool({
    default: false,
    desc: 'When true, usage telemetry received from the events service is forwarded to the OpenCRVS status service.'
  }),
  COUNTRY_CODE: str({
    default: 'FAR',
    desc: 'ISO-style country code of this instance, reported with telemetry.'
  }),
  ENVIRONMENT_NAME: str({
    default: 'development',
    desc: 'Environment name (e.g. "production", "staging") reported as the telemetry environment.'
  }),
  ORGANISATION: str({
    default: '',
    desc: 'Organisation running this instance, reported with telemetry. Empty by default.'
  }),
  COUNTRY_CONFIG_CLIENT_ID: uuid({
    devDefault: '3c726498-2b2f-47ae-8e53-f6e406a0de13',
    desc: "OpenCRVS system client ID that country config calls core with, e.g. to read locations after an action confirmation. Core's requests to country config carry no token. The opencrvs-services chart sets it."
  }),
  COUNTRY_CONFIG_CLIENT_SECRET: str({
    devDefault: '0fe62f63-657a-40fb-a406-cec6657dc0cc',
    desc: 'OpenCRVS system client secret for COUNTRY_CONFIG_CLIENT_ID. The opencrvs-services chart generates it.'
  })
})
