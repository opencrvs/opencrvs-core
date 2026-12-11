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
 * Codemod: Give every NOTIFY action the `notificationForm` and `review` it
 * requires.
 *
 * Usage:
 *   ts-node -r tsconfig-paths/register src/migrations/add-notify-config.ts
 *
 * Why:
 *   As of v2.2 a NOTIFY action must configure its `notificationForm` and
 *   `review`. A notification form is validated like any form, so a plain copy
 *   of the declaration would make NOTIFY reject incomplete records.
 *   `toNotificationForm` and `toNotificationReview` copy the DECLARE form and
 *   review with every field optional, which keeps NOTIFY accepting them.
 *
 * What it does:
 *   - Scans all TypeScript files under `src/`
 *   - Finds the NOTIFY action in the `actions` of every call to the toolkit's
 *     `defineConfig`
 *   - Adds `notificationForm: toNotificationForm(<DECLARE declaration>)` and
 *     `review: toNotificationReview(<DECLARE review>)` when missing, after its
 *     `label` (or its `type` when it has no `label`)
 *   - Adds the helpers to the file's `@opencrvs/toolkit/events` import
 *   - Adds a NOTIFY action after the DECLARE action of an event that a role
 *     holds `record.notify` for, when the event has none. Its notification
 *     form and review are empty, with a TODO comment: the country defines
 *     them, or uses `toNotificationForm` and `toNotificationReview`
 *   - Logs the other events without a NOTIFY action, which cannot be notified
 *   - Adds a TODO comment above each role scope that core rejects in v2.2: a
 *     `record.notify` for an event that the role also declares, and a
 *     `record.edit` that can match DECLARED records of a notified event
 *   - Logs, without changing, configs it cannot rewrite safely: a config not
 *     given as an object literal, `actions` that is not an array literal, a
 *     NOTIFY action not written inline, and a DECLARE `declaration` or
 *     `review` not given as a name (e.g. written inline)
 *   - Saves the modified files in-place
 */

import {
  CallExpression,
  Node,
  ObjectLiteralExpression,
  Project,
  PropertyAssignment,
  ShorthandPropertyAssignment,
  SourceFile,
  SyntaxKind
} from 'ts-morph'
import path from 'path'
import {
  addToolkitImport,
  applyTextEdits,
  findProperty,
  findToolkitImportName,
  indentationOf,
  insertAt,
  insertIntoAction,
  isAction,
  isToolkitDefineConfigCall,
  location,
  mayBeAction,
  TextEdit
} from './utils'
import {
  EventIds,
  markNotifyScopeConflicts,
  notifiedEvents
} from './notify-role-scopes'

const DEFINE_CONFIG_NAME = 'defineConfig'
const ACTIONS_PROPERTY_NAME = 'actions'
const DECLARATION_PROPERTY_NAME = 'declaration'
const NOTIFY_ACTION_TYPE = 'NOTIFY'
const DECLARE_ACTION_TYPE = 'DECLARE'
const UPGRADE_GUIDE_URL =
  'https://documentation.opencrvs.org/v2.2/technical/guides/version-upgrades'

/** The NOTIFY properties added, each copied from a DECLARE property through a toolkit helper. */
const NOTIFY_PROPERTIES = [
  {
    name: 'notificationForm',
    helper: 'toNotificationForm',
    declareProperty: DECLARATION_PROPERTY_NAME
  },
  {
    name: 'review',
    helper: 'toNotificationReview',
    declareProperty: 'review'
  }
] as const

/**
 * Returns the value of the property as text when it is a name or a property
 * access, which can be referred to again from the NOTIFY action.
 */
function referenceOf(
  property: PropertyAssignment | ShorthandPropertyAssignment | undefined
) {
  if (Node.isShorthandPropertyAssignment(property)) {
    return property.getName()
  }

  const value = property?.getInitializer()

  return Node.isIdentifier(value) || Node.isPropertyAccessExpression(value)
    ? value.getText()
    : undefined
}

function findConfigLiteral(call: CallExpression) {
  const config = call.getArguments()[0]

  if (Node.isObjectLiteralExpression(config)) {
    return config
  }

  console.warn(
    `  [${location(call)}] Skipped: \`${DEFINE_CONFIG_NAME}\` is not given an object literal. If the event has a NOTIFY action, give it a \`notificationForm\` and \`review\` by hand.`
  )

  return undefined
}

/**
 * Finds the NOTIFY action in `actions`, or logs why the config is not
 * rewritten and returns undefined.
 */
function findNotifyAction(config: ObjectLiteralExpression, actions: Node[]) {
  const candidates = actions.filter((action) =>
    mayBeAction(action, NOTIFY_ACTION_TYPE)
  )

  if (
    candidates.length !== 1 ||
    !Node.isObjectLiteralExpression(candidates[0])
  ) {
    console.warn(
      `  [${location(config)}] Skipped: could not find exactly one ${NOTIFY_ACTION_TYPE} action written as an object literal in \`${ACTIONS_PROPERTY_NAME}\`. Give it a \`notificationForm\` and \`review\` by hand.`
    )
    return undefined
  }

  return candidates[0]
}

/** The text of a NOTIFY action with an empty notification form and review. */
function emptyNotifyAction({
  type,
  eventId,
  declaration,
  review,
  indent,
  unit
}: {
  type: string
  eventId: string
  declaration: string
  review: string
  indent: string
  unit: string
}) {
  const property = indent + unit
  const nested = property + unit
  const translation = (
    defaultMessage: string,
    description: string,
    id: string
  ) => [
    `${nested}defaultMessage: '${defaultMessage}',`,
    `${nested}description: '${description}',`,
    `${nested}id: 'event.${eventId}.action.notify.${id}'`
  ]

  return [
    '{',
    `${property}type: ${type},`,
    `${property}label: {`,
    ...translation(
      'Notify',
      'This is shown as the action name anywhere the user can trigger the action from',
      'label'
    ),
    `${property}},`,
    `${property}// TODO(OpenCRVS 2.2): Define a custom notification form here, with the fields`,
    `${property}// that a user with record.notify fills in. Each field must also be in the`,
    `${property}// declaration form, with the same type. Alternatively, copy the declaration`,
    `${property}// form with every field optional:`,
    `${property}//   notificationForm: toNotificationForm(${declaration}),`,
    `${property}// See ${UPGRADE_GUIDE_URL}`,
    `${property}notificationForm: {`,
    `${nested}label: {`,
    ...translation(
      'Notification form',
      'This is what the notification form is referred as',
      'form.label'
    ).map((line) => unit + line),
    `${nested}},`,
    `${nested}pages: []`,
    `${property}},`,
    `${property}// TODO(OpenCRVS 2.2): Define the review page of the notification here.`,
    `${property}// Alternatively, copy the review page of the declaration:`,
    `${property}//   review: toNotificationReview(${review}),`,
    `${property}review: {`,
    `${nested}title: {`,
    ...translation(
      'Notification',
      'Title of the form to show in review page',
      'form.review.title'
    ).map((line) => unit + line),
    `${nested}},`,
    `${nested}fields: []`,
    `${property}}`,
    `${indent}}`
  ].join('\n')
}

/**
 * Returns the edit that adds a NOTIFY action after the DECLARE action, when a
 * role holds `record.notify` for the event. Otherwise logs that the event
 * cannot be notified.
 */
function addNotifyAction(
  config: ObjectLiteralExpression,
  declareAction: ObjectLiteralExpression | undefined,
  notified: EventIds
): TextEdit | undefined {
  const id = findProperty(config, 'id')
  const eventId = Node.isPropertyAssignment(id)
    ? id.getInitializerOrThrow().getType().getLiteralValue()
    : undefined

  if (
    typeof eventId !== 'string' ||
    (notified !== 'all' && !notified.includes(eventId))
  ) {
    console.warn(
      `  [${location(config)}] No ${NOTIFY_ACTION_TYPE} action: the event cannot be notified. If a role has \`record.notify\` for it, add a ${NOTIFY_ACTION_TYPE} action with a \`notificationForm\` and \`review\`.`
    )
    return undefined
  }

  const declareType = declareAction && findProperty(declareAction, 'type')

  if (!declareAction || !Node.isPropertyAssignment(declareType)) {
    console.warn(
      `  ⚠️  [${location(config)}] A role has \`record.notify\` for '${eventId}', but the event has no ${NOTIFY_ACTION_TYPE} action, and no ${DECLARE_ACTION_TYPE} action written inline to add one after. Add a ${NOTIFY_ACTION_TYPE} action with a \`notificationForm\` and \`review\` by hand.`
    )
    return undefined
  }

  const indent = indentationOf(declareAction)
  const firstProperty = declareAction.getProperties()[0]
  const unit =
    (firstProperty && indentationOf(firstProperty).slice(indent.length)) || '  '
  const declareReference = (name: string) =>
    referenceOf(
      findProperty(declareAction, name) ??
        (name === DECLARATION_PROPERTY_NAME
          ? findProperty(config, name)
          : undefined)
    ) ?? `<the ${DECLARE_ACTION_TYPE} action's ${name}>`

  console.warn(
    `  ⚠️  [${location(declareAction)}] Added a ${NOTIFY_ACTION_TYPE} action with an empty \`notificationForm\` and \`review\`, because a role has \`record.notify\` for '${eventId}'. Define them, or use \`toNotificationForm\` and \`toNotificationReview\`, as its TODO comments say.`
  )

  return insertAt(
    declareAction.getEnd(),
    `,\n${indent}${emptyNotifyAction({
      type: declareType
        .getInitializerOrThrow()
        .getText()
        .replace(DECLARE_ACTION_TYPE, NOTIFY_ACTION_TYPE),
      eventId,
      declaration: declareReference(DECLARATION_PROPERTY_NAME),
      review: declareReference('review'),
      indent,
      unit
    })}`
  )
}

/**
 * Adds the missing `notificationForm` and `review` to the NOTIFY action of
 * every toolkit `defineConfig` call in the file, and a NOTIFY action to an
 * event in `notified` that has none.
 *
 * @returns the number of NOTIFY actions rewritten or added.
 */
export function addNotifyConfig(
  sourceFile: SourceFile,
  notified: EventIds = []
): number {
  const configs = sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .filter(isToolkitDefineConfigCall)
    .map(findConfigLiteral)
    .filter(Node.isObjectLiteralExpression)

  const helperNames = Object.fromEntries(
    NOTIFY_PROPERTIES.map(({ helper }) => [
      helper,
      findToolkitImportName(sourceFile, helper)
    ])
  )

  const edits: TextEdit[] = []
  const usedHelpers = new Set<string>()
  let changes = 0

  for (const config of configs) {
    const actions = findProperty(config, ACTIONS_PROPERTY_NAME)
    const actionsValue = Node.isPropertyAssignment(actions)
      ? actions.getInitializer()
      : undefined

    if (!Node.isArrayLiteralExpression(actionsValue)) {
      console.warn(
        `  [${location(config)}] Skipped: \`${ACTIONS_PROPERTY_NAME}\` is not an array literal. If the event has a ${NOTIFY_ACTION_TYPE} action, give it a \`notificationForm\` and \`review\` by hand.`
      )
      continue
    }

    const declareAction = actionsValue
      .getElements()
      .find(
        (action): action is ObjectLiteralExpression =>
          Node.isObjectLiteralExpression(action) &&
          isAction(action, DECLARE_ACTION_TYPE)
      )

    if (
      !actionsValue
        .getElements()
        .some((action) => mayBeAction(action, NOTIFY_ACTION_TYPE))
    ) {
      const edit = addNotifyAction(config, declareAction, notified)

      if (edit) {
        edits.push(edit)
        changes++
      }
      continue
    }

    const notifyAction = findNotifyAction(config, actionsValue.getElements())

    if (!notifyAction) {
      continue
    }

    const properties = NOTIFY_PROPERTIES.filter(
      ({ name }) => !findProperty(notifyAction, name)
    ).flatMap(({ name, helper, declareProperty }) => {
      const helperName = helperNames[helper]
      // A `declaration` not yet moved onto the DECLARE action is still at the top level
      const reference = referenceOf(
        (declareAction && findProperty(declareAction, declareProperty)) ??
          (declareProperty === DECLARATION_PROPERTY_NAME
            ? findProperty(config, declareProperty)
            : undefined)
      )

      if (!helperName) {
        console.warn(
          `  [${location(notifyAction)}] Skipped \`${name}\`: the file already declares its own \`${helper}\`. Add \`${name}\` to the ${NOTIFY_ACTION_TYPE} action by hand, using the toolkit's \`${helper}\`.`
        )
        return []
      }

      if (!reference) {
        console.warn(
          `  [${location(notifyAction)}] Skipped \`${name}\`: the ${DECLARE_ACTION_TYPE} action's \`${declareProperty}\` is not given as a name. Add \`${name}: ${helper}(<${DECLARE_ACTION_TYPE} ${declareProperty}>)\` to the ${NOTIFY_ACTION_TYPE} action by hand.`
        )
        return []
      }

      if (helperName === helper) {
        usedHelpers.add(helper)
      }

      return [`${name}: ${helperName}(${reference})`]
    })

    if (properties.length === 0) {
      continue
    }

    console.log(
      `  [${location(notifyAction)}] Added \`${properties.join('`, `')}\` to the ${NOTIFY_ACTION_TYPE} action`
    )

    edits.push(...insertIntoAction(notifyAction, properties))
    changes++
  }

  if (changes === 0) {
    return 0
  }

  applyTextEdits(sourceFile, edits)

  for (const helper of usedHelpers) {
    addToolkitImport(sourceFile, helper)
  }

  return changes
}

async function main() {
  const srcDir = path.join(process.cwd(), 'src')
  console.log(`Scanning for NOTIFY actions in: ${srcDir}\n`)

  const project = new Project({
    tsConfigFilePath: path.resolve(srcDir, '../tsconfig.json'),
    skipAddingFilesFromTsConfig: false
  })

  const sourceFiles = project.getSourceFiles().filter((sf) => {
    const fp = sf.getFilePath()
    return fp.includes('/src/') && !fp.includes('/node_modules/')
  })

  console.log(`Found ${sourceFiles.length} source file(s) to analyse.\n`)

  const notified = notifiedEvents(sourceFiles)
  let totalChanges = 0
  const modifiedFiles: SourceFile[] = []

  for (const sourceFile of sourceFiles) {
    const changes =
      addNotifyConfig(sourceFile, notified) +
      markNotifyScopeConflicts(sourceFile)

    if (changes > 0) {
      totalChanges += changes
      modifiedFiles.push(sourceFile)
    }
  }

  if (modifiedFiles.length === 0) {
    console.log('No NOTIFY actions to update. Nothing to do.')
    return
  }

  console.log(`\nSaving ${modifiedFiles.length} modified file(s)...`)

  for (const sourceFile of modifiedFiles) {
    await sourceFile.save()
    console.log(
      `  Saved: ${path.relative(process.cwd(), sourceFile.getFilePath())}`
    )
  }

  console.log(
    `\nDone. Made ${totalChanges} change(s) to NOTIFY actions and role scopes across ${modifiedFiles.length} file(s).`
  )
}

export { main }
