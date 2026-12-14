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

/**
 * Upgrade step: format the code that the upgrade changed, with the Prettier of
 * the country config.
 *
 * Why:
 *   The codemods do not always write code in the style of the country config.
 *   Formatting all of `src/` by hand also changes files that the upgrade did
 *   not touch, and Prettier breaks the Handlebars email templates.
 *
 * What it does:
 *   - `snapshotSources()` reads the TypeScript and JavaScript files of the
 *     country config before the upgrade
 *   - `main()` formats each of these files that the upgrade changed or added,
 *     with the Prettier that the country config installs and its Prettier
 *     config. It skips the files that `.prettierignore` names
 *   - Without Prettier in the country config, it lists the changed files
 */

import { readdirSync, readFileSync, writeFileSync } from 'fs'
import { createRequire } from 'module'
import path from 'path'

const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']

/** The part of the Prettier API that this step uses, in v2 and v3. */
export interface Prettier {
  resolveConfig(filePath: string): Promise<Record<string, unknown> | null>
  getFileInfo(
    filePath: string,
    options: { ignorePath: string }
  ): Promise<{ ignored: boolean }>
  format(
    source: string,
    options: Record<string, unknown>
  ): string | Promise<string>
}

/** The source files under the directory, relative to the root. */
function listSources(root: string, dir = ''): string[] {
  return readdirSync(path.join(root, dir), { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((entry) => {
      const relative = path.join(dir, entry.name)

      if (entry.name === 'node_modules' || entry.name.startsWith('.')) {
        return []
      }
      if (entry.isDirectory()) {
        return listSources(root, relative)
      }

      return SOURCE_EXTENSIONS.includes(path.extname(entry.name))
        ? [relative]
        : []
    })
}

/** The contents of the source files, by their path relative to the root. */
export function snapshotSources(root = process.cwd()) {
  return new Map(
    listSources(root).map((file) => [
      file,
      readFileSync(path.join(root, file), 'utf8')
    ])
  )
}

/**
 * Formats the source files that changed or were added since the snapshot.
 *
 * @returns the files that it formatted.
 */
export async function formatChangedFiles(
  root: string,
  before: Map<string, string>,
  prettier: Prettier
) {
  const formatted: string[] = []

  for (const [file, source] of snapshotSources(root)) {
    if (before.get(file) === source) {
      continue
    }

    const filePath = path.join(root, file)

    try {
      const { ignored } = await prettier.getFileInfo(filePath, {
        ignorePath: path.join(root, '.prettierignore')
      })

      if (ignored) {
        continue
      }

      const options = (await prettier.resolveConfig(filePath)) ?? {}
      const result = await prettier.format(source, {
        ...options,
        filepath: filePath
      })

      if (result !== source) {
        writeFileSync(filePath, result)
        formatted.push(file)
      }
    } catch (error) {
      console.warn(
        `  ⚠️  [${file}] Prettier could not format this file: ${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  return formatted
}

export async function main(before: Map<string, string>) {
  const root = process.cwd()
  let prettier: Prettier

  try {
    prettier = createRequire(path.join(root, 'package.json'))('prettier')
  } catch {
    const changed = [...snapshotSources(root)]
      .filter(([file, source]) => before.get(file) !== source)
      .map(([file]) => file)

    console.warn(
      `  ⚠️  Prettier is not installed in the country config. Format the files that the upgrade changed:\n${changed.map((file) => `    ${file}`).join('\n')}`
    )
    return
  }

  for (const file of await formatChangedFiles(root, before, prettier)) {
    console.log(`  [${file}] Formatted with Prettier`)
  }
}
