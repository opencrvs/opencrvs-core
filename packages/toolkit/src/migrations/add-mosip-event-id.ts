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
 * Codemod: send the id of the record to mosip-api when a record is registered.
 *
 * Why:
 *   Since v2.1, mosip-api requires `eventId` in the payload of
 *   `POST /events/registration`, and the `@opencrvs/mosip` client types it as
 *   required. A country config that still uses an older client sends no
 *   `eventId`, so mosip-api rejects the registration. The upgrade sets the
 *   client to the version of the toolkit, so the payload must also have the
 *   id. See CHANGELOG.md ("Registration confirmation no longer uses OAuth
 *   token exchange").
 *
 * What it does:
 *   - In a file that imports `@opencrvs/mosip`, finds each
 *     `<client>.register({ trackingId, requestFields, ... })` call without
 *     `eventId`
 *   - Adds `eventId: <event>.id` next to `trackingId: <event>.trackingId`
 *   - Adds a TODO comment above a call that has no `<event>.trackingId` to copy
 *     the record from
 */

import {
  CallExpression,
  Node,
  ObjectLiteralExpression,
  Project,
  SourceFile,
  SyntaxKind
} from 'ts-morph'
import path from 'path'
import {
  applyTextEdits,
  findProperty,
  indentationOf,
  insertAt,
  location,
  TextEdit
} from './utils'

export const EVENT_ID_TODO =
  'TODO(OpenCRVS 2.2): mosip-api requires the id of the record in `eventId`. Add `eventId` to this payload.'

/** The payload of a call that registers a record in MOSIP, without `eventId`. */
function registrationPayload(call: CallExpression) {
  const callee = call.getExpression()
  const [payload] = call.getArguments()

  if (
    !Node.isPropertyAccessExpression(callee) ||
    callee.getName() !== 'register' ||
    !Node.isObjectLiteralExpression(payload)
  ) {
    return undefined
  }

  const isMosipPayload =
    findProperty(payload, 'trackingId') &&
    findProperty(payload, 'requestFields')

  return isMosipPayload && !findProperty(payload, 'eventId')
    ? payload
    : undefined
}

function addEventId(payload: ObjectLiteralExpression): TextEdit | undefined {
  const trackingId = findProperty(payload, 'trackingId')
  const value = Node.isPropertyAssignment(trackingId)
    ? trackingId.getInitializer()
    : undefined

  if (
    !trackingId ||
    !Node.isPropertyAccessExpression(value) ||
    value.getName() !== 'trackingId'
  ) {
    return undefined
  }

  const eventId = `eventId: ${value.getExpression().getText()}.id`
  const separator = payload.getText().includes('\n')
    ? `,\n${indentationOf(trackingId)}`
    : ', '

  return insertAt(trackingId.getStart(), `${eventId}${separator}`)
}

function todoAbove(call: CallExpression, text: string): TextEdit | undefined {
  const statement = call.getAncestors().find(Node.isStatement)

  if (!statement) {
    return undefined
  }

  const lineStart = text.lastIndexOf('\n', statement.getStart() - 1) + 1
  const previousLine = text.slice(
    text.lastIndexOf('\n', lineStart - 2) + 1,
    lineStart
  )

  if (previousLine.includes(EVENT_ID_TODO)) {
    return undefined
  }

  console.warn(`  ⚠️  [${location(call)}] ${EVENT_ID_TODO}`)

  return insertAt(lineStart, `${indentationOf(statement)}// ${EVENT_ID_TODO}\n`)
}

/**
 * Adds `eventId` to the MOSIP registration payloads of the file.
 *
 * @returns the number of payloads that it changed.
 */
export function addMosipEventId(sourceFile: SourceFile): number {
  const importsMosip = sourceFile
    .getImportDeclarations()
    .some((declaration) =>
      declaration.getModuleSpecifierValue().startsWith('@opencrvs/mosip')
    )

  if (!importsMosip) {
    return 0
  }

  const text = sourceFile.getFullText()
  let added = 0

  const edits = sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .flatMap((call) => {
      const payload = registrationPayload(call)

      if (!payload) {
        return []
      }

      const edit = addEventId(payload)

      if (edit) {
        added++
        return [edit]
      }

      return [todoAbove(call, text)].filter(
        (todo): todo is TextEdit => todo !== undefined
      )
    })

  if (edits.length > 0) {
    applyTextEdits(sourceFile, edits)
  }

  return added
}

export async function main() {
  const project = new Project({
    tsConfigFilePath: path.join(process.cwd(), 'tsconfig.json')
  })
  const sourceFiles = project
    .getSourceFiles()
    .filter((sf) => !sf.getFilePath().includes('/node_modules/'))

  for (const sourceFile of sourceFiles) {
    const before = sourceFile.getFullText()
    const added = addMosipEventId(sourceFile)

    if (sourceFile.getFullText() !== before) {
      await sourceFile.save()
    }
    if (added > 0) {
      console.log(
        `  [${path.relative(process.cwd(), sourceFile.getFilePath())}] Added eventId to ${added} MOSIP registration payload(s)`
      )
    }
  }
}
