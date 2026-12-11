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
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createRequire } from 'module'
import { tmpdir } from 'os'
import path from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  formatChangedFiles,
  Prettier,
  snapshotSources
} from './format-changed-files'

const prettier: Prettier = createRequire(__filename)('prettier')
const UNFORMATTED = 'const a = {b:1}\n'
const FORMATTED = 'const a = { b: 1 };\n'

describe('formatChangedFiles', () => {
  let root: string

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('formats only the source files that changed or were added', async () => {
    root = mkdtempSync(path.join(tmpdir(), 'format-changed-files-'))
    mkdirSync(path.join(root, 'src'))
    writeFileSync(path.join(root, 'src/changed.ts'), 'const a = 1\n')
    writeFileSync(path.join(root, 'src/untouched.ts'), UNFORMATTED)

    const before = snapshotSources(root)
    writeFileSync(path.join(root, 'src/changed.ts'), UNFORMATTED)
    writeFileSync(path.join(root, 'src/added.ts'), UNFORMATTED)
    writeFileSync(path.join(root, 'src/template.html'), '<p>{{name}}</p>')

    expect(await formatChangedFiles(root, before, prettier)).toEqual([
      'src/added.ts',
      'src/changed.ts'
    ])
    expect(readFileSync(path.join(root, 'src/changed.ts'), 'utf8')).toBe(
      FORMATTED
    )
    expect(readFileSync(path.join(root, 'src/untouched.ts'), 'utf8')).toBe(
      UNFORMATTED
    )
  })
})
