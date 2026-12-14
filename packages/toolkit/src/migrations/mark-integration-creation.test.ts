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
import { Project } from 'ts-morph'
import { describe, expect, it, vi } from 'vitest'
import {
  INTEGRATION_TODO,
  markIntegrationCreation
} from './mark-integration-creation'

describe('markIntegrationCreation', () => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)

  it('marks the statement that makes an integration, once', () => {
    const project = new Project({ useInMemoryFileSystem: true })
    const sourceFile = project.createSourceFile(
      'sealing-service.ts',
      `async function provision() {
  const created = await client.integrations.create.mutate({
    name: 'Adoption sealing service'
  })
  await client.integrations.list.query()
}
`
    )

    expect(markIntegrationCreation(sourceFile)).toBe(1)
    expect(markIntegrationCreation(sourceFile)).toBe(0)
    expect(sourceFile.getFullText()).toBe(`async function provision() {
  // ${INTEGRATION_TODO}
  const created = await client.integrations.create.mutate({
    name: 'Adoption sealing service'
  })
  await client.integrations.list.query()
}
`)
  })
})
