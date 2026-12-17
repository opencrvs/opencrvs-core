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
 * Codemod: remove the `icon` of an action when the icon is not in `AvailableIcons`.
 *
 * Why:
 *   As of v2.2, the `icon` of an action must be a name from `AvailableIcons`.
 *   Before, any string was accepted, and an unknown name showed the default
 *   icon. Now an unknown name stops the event configuration from loading. See
 *   CHANGELOG.md ("Action `icon` must be a name from the icon list").
 *
 * What it does:
 *   - Removes `icon: '<name>'` from an action object when `<name>` is not in
 *     `AvailableIcons`. The action then shows the default icon, as in v2.1
 *   - Logs each removed icon, so that a person can pick an icon from the list
 */

import {
  Node,
  ObjectLiteralExpression,
  Project,
  SourceFile,
  SyntaxKind
} from 'ts-morph'
import path from 'path'
import { AvailableIcons } from '@opencrvs/commons/events'
import { findProperty } from './utils'

function isActionObject(object: ObjectLiteralExpression) {
  const type = findProperty(object, 'type')
  if (!Node.isPropertyAssignment(type)) {
    return false
  }
  const value = type.getInitializerOrThrow()
  return (
    Node.isStringLiteral(value) ||
    /^ActionType\.[A-Z_]+$/.test(value.getText())
  )
}

/**
 * Removes unknown action icons in place.
 * Returns the line number and name of each removed icon.
 */
export function removeUnknownActionIcons(sourceFile: SourceFile) {
  const removed: { line: number; icon: string }[] = []

  for (const object of sourceFile.getDescendantsOfKind(
    SyntaxKind.ObjectLiteralExpression
  )) {
    const icon = findProperty(object, 'icon')
    if (!Node.isPropertyAssignment(icon) || !isActionObject(object)) {
      continue
    }
    const value = icon.getInitializerOrThrow()
    if (
      !Node.isStringLiteral(value) ||
      AvailableIcons.safeParse(value.getLiteralValue()).success
    ) {
      continue
    }
    removed.push({
      line: icon.getStartLineNumber(),
      icon: value.getLiteralValue()
    })
    icon.remove()
  }

  return removed
}

export async function main() {
  const project = new Project({
    tsConfigFilePath: path.join(process.cwd(), 'tsconfig.json')
  })
  const sourceFiles = project
    .getSourceFiles()
    .filter((sf) => !sf.getFilePath().includes('/node_modules/'))

  for (const sourceFile of sourceFiles) {
    const relPath = path.relative(process.cwd(), sourceFile.getFilePath())
    const removed = removeUnknownActionIcons(sourceFile)

    if (removed.length > 0) {
      await sourceFile.save()
    }
    for (const { line, icon } of removed) {
      console.warn(
        `  [${relPath}:${line}] Removed the unknown action icon '${icon}'. The action shows the default icon. To set an icon, pick a name from AvailableIcons`
      )
    }
  }
}
