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
import { removeUnknownActionIcons } from './remove-unknown-action-icons'

function run(source: string) {
  const project = new Project({ useInMemoryFileSystem: true })
  const sourceFile = project.createSourceFile('event.ts', source)
  const removed = removeUnknownActionIcons(sourceFile)
  return { removed, text: sourceFile.getFullText() }
}

describe('removeUnknownActionIcons', () => {
  it('removes an unknown action icon and keeps a known one', () => {
    const { removed, text } = run(`
const actions = [
  {
    type: ActionType.CUSTOM,
    customActionType: 'DISSOLVE_MARRIAGE',
    icon: 'Break',
    label: { id: 'dissolve', defaultMessage: 'Dissolve', description: '' }
  },
  { type: ActionType.CUSTOM, customActionType: 'SEAL', icon: 'Lock' }
]
`)

    expect(removed).toEqual([{ line: 6, icon: 'Break' }])
    expect(text).not.toContain(`icon: 'Break'`)
    expect(text).toContain(`customActionType: 'DISSOLVE_MARRIAGE',\n    label:`)
    expect(text).toContain(`icon: 'Lock'`)
  })

  it('leaves an icon that is not on an action', () => {
    const { removed } = run(`
const field = { type: 'LINK_BUTTON', configuration: { icon: 'Break' } }
`)

    expect(removed).toEqual([])
  })

  it('is idempotent', () => {
    const { text } = run(`
const action = { type: ActionType.ARCHIVE, icon: 'Unknown' }
`)
    expect(run(text)).toEqual({ removed: [], text })
  })
})
