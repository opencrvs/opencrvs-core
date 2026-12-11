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
 * Codemod: give each event document that the code writes out a
 * `configVersionId`.
 *
 * Why:
 *   A record stores the id of the configuration version that it was created
 *   under, so `EventDocument` requires `configVersionId`. An event document
 *   written in the code without it does not compile. The records from before
 *   v2.2 have the version `initial`. See CHANGELOG.md ("Records carry
 *   `configVersionId`").
 *
 * What it does:
 *   - Adds `configVersionId: INITIAL_EVENT_CONFIG_VERSION_ID` to each object
 *     literal that is declared as an `EventDocument`
 *     (`const event: EventDocument = { ... }` or
 *     `{ ... } satisfies EventDocument`) and has no `configVersionId`
 *   - Imports `INITIAL_EVENT_CONFIG_VERSION_ID` from `@opencrvs/toolkit/events`
 *   - Leaves an object with a spread alone, because the spread can hold the id
 */

import { Node, ObjectLiteralExpression, Project, SourceFile } from 'ts-morph'
import path from 'path'
import {
  addToolkitImport,
  applyTextEdits,
  findToolkitImportName,
  insertAfterProperty,
  location
} from './utils'

const EVENT_DOCUMENT = 'EventDocument'
const CONFIG_VERSION_ID = 'configVersionId'
const INITIAL_VERSION = 'INITIAL_EVENT_CONFIG_VERSION_ID'

/** The name that the file imports `EventDocument` from the toolkit by. */
function importedEventDocumentName(sourceFile: SourceFile) {
  const imported = sourceFile
    .getImportDeclarations()
    .filter(
      (declaration) =>
        declaration.getModuleSpecifierValue() === '@opencrvs/toolkit/events'
    )
    .flatMap((declaration) => declaration.getNamedImports())
    .find((namedImport) => namedImport.getName() === EVENT_DOCUMENT)

  return imported && (imported.getAliasNode()?.getText() ?? EVENT_DOCUMENT)
}

/** The object literals that the file declares as event documents. */
function eventDocumentLiterals(sourceFile: SourceFile, typeName: string) {
  const literals: ObjectLiteralExpression[] = []

  sourceFile.forEachDescendant((node) => {
    const declaredType = Node.isVariableDeclaration(node)
      ? node.getTypeNode()
      : Node.isSatisfiesExpression(node)
        ? node.getTypeNode()
        : undefined
    const value = Node.isVariableDeclaration(node)
      ? node.getInitializer()
      : Node.isSatisfiesExpression(node)
        ? node.getExpression()
        : undefined

    if (
      declaredType?.getText() === typeName &&
      Node.isObjectLiteralExpression(value)
    ) {
      literals.push(value)
    }
  })

  return literals
}

/**
 * Adds `configVersionId` to the event documents that the file writes out.
 *
 * @returns the number of event documents changed.
 */
export function addConfigVersionId(sourceFile: SourceFile): number {
  const typeName = importedEventDocumentName(sourceFile)

  if (!typeName) {
    return 0
  }

  const literals = eventDocumentLiterals(sourceFile, typeName).filter(
    (literal) =>
      !literal.getProperty(CONFIG_VERSION_ID) &&
      !literal.getProperties().some(Node.isSpreadAssignment) &&
      literal.getProperties().length > 0
  )

  if (literals.length === 0) {
    return 0
  }

  const initialVersion = findToolkitImportName(sourceFile, INITIAL_VERSION)

  if (!initialVersion) {
    console.warn(
      `  ⚠️  [${location(literals[0])}] ${INITIAL_VERSION} is already a name in this file. Add ${CONFIG_VERSION_ID} to each ${EVENT_DOCUMENT} in it by hand.`
    )
    return 0
  }

  applyTextEdits(
    sourceFile,
    literals.flatMap((literal) => {
      const properties = literal.getProperties()

      return insertAfterProperty(literal, properties[properties.length - 1], [
        `${CONFIG_VERSION_ID}: ${initialVersion}`
      ])
    })
  )
  addToolkitImport(sourceFile, INITIAL_VERSION)

  return literals.length
}

export async function main() {
  const project = new Project({
    tsConfigFilePath: path.join(process.cwd(), 'tsconfig.json')
  })
  const sourceFiles = project
    .getSourceFiles()
    .filter((sf) => !sf.getFilePath().includes('/node_modules/'))

  for (const sourceFile of sourceFiles) {
    const changed = addConfigVersionId(sourceFile)

    if (changed > 0) {
      await sourceFile.save()
      console.log(
        `  [${path.relative(process.cwd(), sourceFile.getFilePath())}] Added ${CONFIG_VERSION_ID} to ${changed} ${EVENT_DOCUMENT}(s)`
      )
    }
  }
}
