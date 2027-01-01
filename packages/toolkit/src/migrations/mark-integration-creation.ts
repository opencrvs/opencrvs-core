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
 * Codemod: mark each place where country config makes an integration.
 *
 * Why:
 *   Country config declares its integrations in `GET /config/integrations`,
 *   and the deployment makes their client ids and secrets. `integrations.create`
 *   rejects a system client. See CHANGELOG.md ("Only users can make
 *   integrations").
 *
 * What it does:
 *   - Adds a TODO comment above each statement that calls
 *     `integrations.create.mutate()`. It does not change the call, because the
 *     integration can be declared or replaced by the "Country config"
 *     integration, and the country decides which.
 */

import { CallExpression, Node, Project, SourceFile, SyntaxKind } from 'ts-morph'
import path from 'path'
import { applyTextEdits, indentationOf, insertAt, location } from './utils'

export const INTEGRATION_TODO =
  "TODO(OpenCRVS 2.2, https://github.com/opencrvs/opencrvs-core/issues/14241): Country config declares its integrations. Declare this integration in INTEGRATIONS in src/api/integration/declared.ts, and the deployment makes its client id and secret. If country config uses the integration to call core, give its scopes to the 'Country config' integration and get a token with getCoreApiToken() from src/api/core-api-token.ts. integrations.create rejects a system client."

/** Whether the call is `<client>.integrations.create.mutate(...)`. */
function isIntegrationCreation(call: CallExpression) {
  const mutate = call.getExpression()
  const create = Node.isPropertyAccessExpression(mutate)
    ? mutate.getExpression()
    : undefined
  const integrations = Node.isPropertyAccessExpression(create)
    ? create.getExpression()
    : undefined

  return (
    Node.isPropertyAccessExpression(mutate) &&
    mutate.getName() === 'mutate' &&
    Node.isPropertyAccessExpression(create) &&
    create.getName() === 'create' &&
    Node.isPropertyAccessExpression(integrations) &&
    integrations.getName() === 'integrations'
  )
}

/**
 * Adds the TODO comment above each statement that makes an integration.
 *
 * @returns the number of comments added.
 */
export function markIntegrationCreation(sourceFile: SourceFile): number {
  const text = sourceFile.getFullText()

  const edits = sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter(isIntegrationCreation)
    .flatMap((call) => {
      const statement = call.getAncestors().find(Node.isStatement)

      if (!statement) {
        return []
      }

      const lineStart = text.lastIndexOf('\n', statement.getStart() - 1) + 1
      const previousLine = text.slice(
        text.lastIndexOf('\n', lineStart - 2) + 1,
        lineStart
      )

      if (previousLine.includes(INTEGRATION_TODO)) {
        return []
      }

      console.warn(`  ⚠️  [${location(call)}] ${INTEGRATION_TODO}`)

      return [
        insertAt(
          lineStart,
          `${indentationOf(statement)}// ${INTEGRATION_TODO}\n`
        )
      ]
    })

  if (edits.length > 0) {
    applyTextEdits(sourceFile, edits)
  }

  return edits.length
}

export async function main() {
  const project = new Project({
    tsConfigFilePath: path.join(process.cwd(), 'tsconfig.json')
  })
  const sourceFiles = project
    .getSourceFiles()
    .filter((sf) => !sf.getFilePath().includes('/node_modules/'))

  for (const sourceFile of sourceFiles) {
    if (markIntegrationCreation(sourceFile) > 0) {
      await sourceFile.save()
    }
  }
}
