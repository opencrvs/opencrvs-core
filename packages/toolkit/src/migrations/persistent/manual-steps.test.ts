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
import { describe, expect, it, vi } from 'vitest'
import { printManualSteps, recordWarnings } from './manual-steps'

describe('manual steps', () => {
  it('lists the warnings of the steps again at the end', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)

    const recording = recordWarnings()
    console.warn('  ⚠️  [src/index.ts:12] reads the token of the request.')
    console.warn('')
    const warnings = recording.stop()
    console.warn('after the upgrade')

    printManualSteps(warnings, '2.2')

    expect(warnings).toEqual([
      '⚠️  [src/index.ts:12] reads the token of the request.'
    ])
    expect(log.mock.calls.map(([line]) => line)).toEqual([
      '\n⚠️  Make these 1 change(s) by hand. Also search your code for "TODO(OpenCRVS 2.2", and read the version upgrade guide.\n',
      '  - [src/index.ts:12] reads the token of the request.'
    ])

    warn.mockRestore()
    log.mockRestore()
  })
})
