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
import { Project, SourceFile } from 'ts-morph'
import { describe, expect, it } from 'vitest'
import {
  addClientToConstants,
  addClientToEnvironment,
  addCountryConfigIntegration,
  findRouteTasks
} from './add-country-config-client'

function run<T>(source: string, change: (sourceFile: SourceFile) => T) {
  const project = new Project({ useInMemoryFileSystem: true })
  const sourceFile = project.createSourceFile('file.ts', source)
  const result = change(sourceFile)
  return { result, text: sourceFile.getFullText() }
}

describe('addClientToEnvironment', () => {
  const environment = `import { bool, cleanEnv, str } from 'envalid'

export const env = cleanEnv(process.env, {
  DOMAIN: str({ devDefault: '*' }),
  TELEMETRY_ENABLED: bool({ default: true })
})
`

  it('adds the client variables at the end, with the uuid validator of the template', () => {
    const { result, text } = run(environment, addClientToEnvironment)

    expect(result).toEqual({
      status: 'added',
      names: ['COUNTRY_CONFIG_CLIENT_ID', 'COUNTRY_CONFIG_CLIENT_SECRET']
    })
    expect(text)
      .toBe(`import { bool, cleanEnv, str, makeValidator } from 'envalid'
import { z } from 'zod'

/** A UUID. Events rejects a client ID that is not a UUID. */
const uuid = makeValidator<string>((value) => z.uuid().parse(value))

export const env = cleanEnv(process.env, {
  DOMAIN: str({ devDefault: '*' }),
  TELEMETRY_ENABLED: bool({ default: true }),
  COUNTRY_CONFIG_CLIENT_ID: uuid({
    devDefault: '3c726498-2b2f-47ae-8e53-f6e406a0de13',
    desc: "OpenCRVS system client ID that country config calls core with, e.g. to read locations after an action confirmation. Core's requests to country config carry no token. The opencrvs-services chart sets it."
  }),
  COUNTRY_CONFIG_CLIENT_SECRET: str({
    devDefault: '0fe62f63-657a-40fb-a406-cec6657dc0cc',
    desc: 'OpenCRVS system client secret for COUNTRY_CONFIG_CLIENT_ID. The opencrvs-services chart generates it.'
  })
})
`)
  })

  it('imports str and uses the uuid validator that the file has', () => {
    const { text } = run(
      `import { bool, cleanEnv, makeValidator } from 'envalid'
import { z } from 'zod'

const uuid = makeValidator<string>((value) => z.uuid().parse(value))

export const env = cleanEnv(process.env, {
  TELEMETRY_ENABLED: bool({ default: true })
})
`,
      addClientToEnvironment
    )

    expect(text).toContain(
      `import { bool, cleanEnv, makeValidator, str } from 'envalid'\nimport { z } from 'zod'\n\nconst uuid =`
    )
    expect(text.match(/const uuid =/g)).toHaveLength(1)
  })

  it('reports a file without cleanEnv', () => {
    const source = `export const env = process.env\n`

    expect(run(source, addClientToEnvironment)).toEqual({
      result: { status: 'none' },
      text: source
    })
  })

  it('is idempotent', () => {
    const { text } = run(environment, addClientToEnvironment)

    expect(run(text, addClientToEnvironment)).toEqual({
      result: { status: 'present' },
      text
    })
  })
})

describe('addClientToConstants', () => {
  it('exports the client variables from env', () => {
    const { result, text } = run(
      `import { env } from './environment'

export const AUTH_URL = env.AUTH_URL
`,
      addClientToConstants
    )

    expect(result).toEqual({
      status: 'added',
      names: ['COUNTRY_CONFIG_CLIENT_ID', 'COUNTRY_CONFIG_CLIENT_SECRET']
    })
    expect(text).toBe(`import { env } from './environment'

export const AUTH_URL = env.AUTH_URL
export const COUNTRY_CONFIG_CLIENT_ID = env.COUNTRY_CONFIG_CLIENT_ID
export const COUNTRY_CONFIG_CLIENT_SECRET = env.COUNTRY_CONFIG_CLIENT_SECRET
`)
    expect(run(text, addClientToConstants)).toEqual({
      result: { status: 'present' },
      text
    })
  })

  it('leaves a file without env alone', () => {
    const source = `export const AUTH_URL = process.env.AUTH_URL\n`

    expect(run(source, addClientToConstants)).toEqual({
      result: { status: 'none' },
      text: source
    })
  })
})

describe('addCountryConfigIntegration', () => {
  it('fills the empty list of the template', () => {
    const { result, text } = run(
      `import { EVENTS_URL } from '@countryconfig/constants'

const INTEGRATIONS: IntegrationConfig[] = []
`,
      addCountryConfigIntegration
    )

    expect(result).toEqual({ status: 'added' })
    expect(text)
      .toBe(`import { EVENTS_URL, COUNTRY_CONFIG_CLIENT_ID } from '@countryconfig/constants'

const INTEGRATIONS: IntegrationConfig[] = [
  // The client of country config for its calls to core. Core signs its
  // requests to country config and sends no token that it could reuse.
  {
    name: 'Country config',
    scopes: [{ type: 'organisation.read-locations' }],
    clientId: COUNTRY_CONFIG_CLIENT_ID
  }
]
`)
    expect(run(text, addCountryConfigIntegration)).toEqual({
      result: { status: 'present' },
      text
    })
  })

  it('adds the integration after the others', () => {
    const { text } = run(
      `const INTEGRATIONS: IntegrationConfig[] = [
  {
    name: 'MOSIP',
    scopes: []
  }
]
`,
      addCountryConfigIntegration
    )

    expect(text).toContain(`    scopes: []
  },
  // The client of country config`)
    expect(text).toContain(
      `import { COUNTRY_CONFIG_CLIENT_ID } from '@countryconfig/constants'`
    )
  })

  it('finds the integration when its name has double quotes', () => {
    const source = `const INTEGRATIONS: IntegrationConfig[] = [
  { name: "Country config", scopes: [], clientId: ID }
]
`

    expect(run(source, addCountryConfigIntegration)).toEqual({
      result: { status: 'present' },
      text: source
    })
  })

  it('reports a file without the list', () => {
    expect(run(`export {}\n`, addCountryConfigIntegration).result).toEqual({
      status: 'none'
    })
  })
})

describe('findRouteTasks', () => {
  it('asks for the integrations route and the removal of system/ready', () => {
    const tasks = findRouteTasks(
      `server.route({ path: '/trigger/system/ready' })`
    )

    expect(tasks).toHaveLength(2)
    expect(tasks[0]).toContain('GET /config/integrations')
    expect(tasks[1]).toContain('Remove the /trigger/system/ready route')
  })

  it('asks for nothing when the routes are as in the template', () => {
    expect(
      findRouteTasks(`server.route({ path: '/config/integrations' })`)
    ).toEqual([])
  })
})
