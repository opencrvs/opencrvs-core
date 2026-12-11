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
import { describe, expect, it } from 'vitest'
import { addConfigVersionId } from './add-config-version-id'

describe('addConfigVersionId', () => {
  it('adds the initial version to each event document without one, once', () => {
    const project = new Project({ useInMemoryFileSystem: true })
    const sourceFile = project.createSourceFile(
      'testData.ts',
      `import { EventDocument } from '@opencrvs/toolkit/events'

const notified: EventDocument = {
  id: 'a',
  trackingId: 'PRZIB7'
}

const declared = { id: 'b', trackingId: 'PRZIB8' } satisfies EventDocument

const copy: EventDocument = { ...notified, id: 'c' }

const versioned: EventDocument = { id: 'd', configVersionId: 'v2' }
`
    )

    expect(addConfigVersionId(sourceFile)).toBe(2)
    expect(addConfigVersionId(sourceFile)).toBe(0)
    expect(sourceFile.getFullText())
      .toBe(`import { EventDocument, INITIAL_EVENT_CONFIG_VERSION_ID } from '@opencrvs/toolkit/events'

const notified: EventDocument = {
  id: 'a',
  trackingId: 'PRZIB7',
  configVersionId: INITIAL_EVENT_CONFIG_VERSION_ID
}

const declared = { id: 'b', trackingId: 'PRZIB8', configVersionId: INITIAL_EVENT_CONFIG_VERSION_ID } satisfies EventDocument

const copy: EventDocument = { ...notified, id: 'c' }

const versioned: EventDocument = { id: 'd', configVersionId: 'v2' }
`)
  })
})
