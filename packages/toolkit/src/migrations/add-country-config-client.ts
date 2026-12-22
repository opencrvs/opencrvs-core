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
 * Codemod: give country config its own system client for its calls to core.
 *
 * Core signs its requests to country config and sends no token that country
 * config could reuse. The codemod reads COUNTRY_CONFIG_CLIENT_ID and
 * COUNTRY_CONFIG_CLIENT_SECRET from the environment, copies
 * `src/api/core-api-token.ts` from the template, and declares the
 * "Country config" integration in `GET /config/integrations`.
 *
 * It lists what it cannot change.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import path from 'path'
import * as z from 'zod/v4'
import { Node, Project, SourceFile, SyntaxKind } from 'ts-morph'
import { findTemplateDir } from './template-files'
import {
  addNamedImport,
  applyTextEdits,
  CONSTANTS_MODULE,
  findProperty,
  indentationOf,
  insertAfterProperty,
  insertAt
} from './utils'

const ENVIRONMENT_FILE = 'src/environment.ts'
const CONSTANTS_FILE = 'src/constants.ts'
const TOKEN_FILE = 'src/api/core-api-token.ts'
const INTEGRATION_FILE = 'src/api/integration/declared.ts'
const INDEX_FILE = 'src/index.ts'
const INTEGRATION_NAME = 'Country config'

const UUID_VALIDATOR = [
  '/** A UUID. Events rejects a client ID that is not a UUID. */',
  'const uuid = makeValidator<string>((value) => z.uuid().parse(value))'
].join('\n')

const CLIENT_VARIABLES: {
  name: string
  validator: 'uuid' | 'str'
  devDefault: string
  desc: string
}[] = [
  {
    name: 'COUNTRY_CONFIG_CLIENT_ID',
    validator: 'uuid',
    devDefault: '3c726498-2b2f-47ae-8e53-f6e406a0de13',
    desc: "OpenCRVS system client ID that country config calls core with, e.g. to read locations after an action confirmation. Core's requests to country config carry no token. The opencrvs-services chart sets it."
  },
  {
    name: 'COUNTRY_CONFIG_CLIENT_SECRET',
    validator: 'str',
    devDefault: '0fe62f63-657a-40fb-a406-cec6657dc0cc',
    desc: 'OpenCRVS system client secret for COUNTRY_CONFIG_CLIENT_ID. The opencrvs-services chart generates it.'
  }
]

type VariablesResult =
  | { status: 'added'; names: string[] }
  | { status: 'present' | 'none' }

const CLIENT_VARIABLE_NAMES = CLIENT_VARIABLES.map(({ name }) => name)

/** A string literal in single quotes, or in double quotes when it has a single quote. */
function quote(text: string) {
  return text.includes("'") ? JSON.stringify(text) : `'${text}'`
}

/** Adds the `uuid` validator of the template after the imports. */
function addUuidValidator(sourceFile: SourceFile) {
  const imports = sourceFile.getImportDeclarations()
  const last = imports[imports.length - 1]

  applyTextEdits(sourceFile, [
    insertAt(
      last ? last.getEnd() : 0,
      `\n\n${UUID_VALIDATOR}${last ? '' : '\n'}`
    )
  ])

  if (!sourceFile.getLocal('makeValidator')) {
    addNamedImport(sourceFile, 'envalid', 'makeValidator')
  }

  if (!sourceFile.getLocal('z')) {
    addNamedImport(sourceFile, 'zod', 'z')
  }
}

/**
 * Adds the client variables to `cleanEnv(...)`.
 *
 * @returns 'added' with the names that it added, 'present' when the call has
 * them already, or 'none' when the file has no `cleanEnv(...)` call with an
 * object of variables.
 */
export function addClientToEnvironment(
  sourceFile: SourceFile
): VariablesResult {
  const call = sourceFile
    .getDescendantsOfKind(SyntaxKind.CallExpression)
    .find((candidate) => candidate.getExpression().getText() === 'cleanEnv')
  const variables = call?.getArguments()[1]
  const properties = Node.isObjectLiteralExpression(variables)
    ? variables.getProperties()
    : []
  const last = properties[properties.length - 1]

  if (!Node.isObjectLiteralExpression(variables) || !last) {
    return { status: 'none' }
  }

  const missing = CLIENT_VARIABLES.filter(
    ({ name }) => !variables.getProperty(name)
  )

  if (missing.length === 0) {
    return { status: 'present' }
  }

  const indent = indentationOf(last)
  const added = missing.map(({ name, validator, devDefault, desc }) =>
    [
      `${name}: ${validator}({`,
      `${indent}  devDefault: '${devDefault}',`,
      `${indent}  desc: ${quote(desc)}`,
      `${indent}})`
    ].join('\n')
  )

  applyTextEdits(sourceFile, insertAfterProperty(variables, last, added))

  for (const validator of new Set(missing.map(({ validator }) => validator))) {
    if (sourceFile.getLocal(validator)) {
      continue
    }
    if (validator === 'uuid') {
      addUuidValidator(sourceFile)
    } else {
      addNamedImport(sourceFile, 'envalid', validator)
    }
  }

  return { status: 'added', names: missing.map(({ name }) => name) }
}

/**
 * Exports the client variables from the constants file, which reads them from
 * `env`.
 *
 * @returns 'added' with the names that it added, 'present' when the file
 * exports them already, or 'none' when the file has no `env`.
 */
export function addClientToConstants(sourceFile: SourceFile): VariablesResult {
  if (!sourceFile.getLocal('env')) {
    return { status: 'none' }
  }

  const missing = CLIENT_VARIABLE_NAMES.filter(
    (name) => !sourceFile.getVariableDeclaration(name)
  )

  if (missing.length === 0) {
    return { status: 'present' }
  }

  const text = sourceFile.getFullText()
  const lines = missing.map((name) => `export const ${name} = env.${name}\n`)

  applyTextEdits(sourceFile, [
    insertAt(text.length, `${text.endsWith('\n') ? '' : '\n'}${lines.join('')}`)
  ])

  return { status: 'added', names: missing }
}

/** The value of the `name` of an integration object, if it is a literal. */
function integrationName(element: Node) {
  const name = Node.isObjectLiteralExpression(element)
    ? findProperty(element, 'name')
    : undefined
  const value = Node.isPropertyAssignment(name)
    ? name.getInitializer()
    : undefined

  return Node.isStringLiteral(value) ||
    Node.isNoSubstitutionTemplateLiteral(value)
    ? value.getLiteralValue()
    : undefined
}

/**
 * Adds the "Country config" integration to the `INTEGRATIONS` list.
 *
 * @returns 'added', 'present' when the list has it already, or 'none' when
 * the file has no `INTEGRATIONS` array.
 */
export function addCountryConfigIntegration(sourceFile: SourceFile): {
  status: 'added' | 'present' | 'none'
} {
  const list = sourceFile
    .getVariableDeclaration('INTEGRATIONS')
    ?.getInitializer()

  if (!Node.isArrayLiteralExpression(list)) {
    return { status: 'none' }
  }

  const present = list
    .getElements()
    .some(
      (element) =>
        integrationName(element) === INTEGRATION_NAME ||
        element.getText().includes('COUNTRY_CONFIG_CLIENT_ID')
    )

  if (present) {
    return { status: 'present' }
  }

  const elements = list.getElements()
  const last = elements[elements.length - 1]
  const indent = last ? indentationOf(last) : `${indentationOf(list)}  `
  const integration = [
    `// The client of country config for its calls to core. Core signs its`,
    `// requests to country config and sends no token that it could reuse.`,
    `{`,
    `  name: '${INTEGRATION_NAME}',`,
    `  scopes: [{ type: 'organisation.read-locations' }],`,
    `  clientId: COUNTRY_CONFIG_CLIENT_ID`,
    `}`
  ]
    .map((line) => `${indent}${line}`)
    .join('\n')

  applyTextEdits(sourceFile, [
    last
      ? insertAt(last.getEnd(), `,\n${integration}`)
      : {
          start: list.getStart(),
          end: list.getEnd(),
          text: `[\n${integration}\n${indentationOf(list)}]`
        }
  ])

  if (!sourceFile.getLocal('COUNTRY_CONFIG_CLIENT_ID')) {
    addNamedImport(sourceFile, CONSTANTS_MODULE, 'COUNTRY_CONFIG_CLIENT_ID')
  }

  return { status: 'added' }
}

/** Copies the file from the template, unless the file exists. */
function copyFromTemplate(cwd: string, templateDir: string, file: string) {
  const target = path.join(cwd, file)

  if (existsSync(target)) {
    return false
  }

  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, readFileSync(path.join(templateDir, file), 'utf8'))
  return true
}

/** What to change by hand in the routes, because events reads `GET /config/integrations`. */
export function findRouteTasks(indexSource: string) {
  const tasks: string[] = []

  if (!indexSource.includes("'/config/integrations'")) {
    tasks.push(
      `Add the GET /config/integrations route with declaredIntegrationsHandler from ${INTEGRATION_FILE}, as in the template.`
    )
  }
  if (indexSource.includes("'/trigger/system/ready'")) {
    tasks.push(
      'Remove the /trigger/system/ready route. Events does not call it any more. Move the integrations that it made to INTEGRATIONS, without a secret.'
    )
  }

  return tasks
}

const PackageJson = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional()
})

/** The dependencies of the token helper that the country config does not have. */
function missingDependencies(cwd: string) {
  const packageJson = PackageJson.parse(
    JSON.parse(readFileSync(path.join(cwd, 'package.json'), 'utf8'))
  )
  const dependencies = {
    ...packageJson.dependencies,
    ...packageJson.devDependencies
  }

  return ['zod', 'node-fetch'].filter((name) => !dependencies[name])
}

export async function main() {
  console.log('Adding the system client of country config...\n')

  const cwd = process.cwd()
  const project = new Project({
    tsConfigFilePath: path.join(cwd, 'tsconfig.json')
  })

  /**
   * Runs the step on the file. Logs what it added, or warns what to do by
   * hand when the file does not exist or the step finds nothing to change.
   */
  function runStep<T extends { status: 'added' | 'present' | 'none' }>(
    file: string,
    step: (sourceFile: SourceFile) => T,
    messages: {
      added: (result: Extract<T, { status: 'added' }>) => string
      problem: string
      task: string
    }
  ) {
    const sourceFile = project.getSourceFile(path.join(cwd, file))

    if (!sourceFile) {
      console.warn(`  ⚠️  ${file} does not exist. ${messages.task}`)
      return
    }

    const result = step(sourceFile)
    const isAdded = (value: T): value is Extract<T, { status: 'added' }> =>
      value.status === 'added'

    if (result.status === 'none') {
      console.warn(`  ⚠️  ${file} ${messages.problem}. ${messages.task}`)
    } else if (isAdded(result)) {
      console.log(`  ✓ [${file}] ${messages.added(result)}`)
    }
  }

  function addedNames(result: { names: string[] }) {
    return `added ${result.names.join(', ')}`
  }

  const variableNames = CLIENT_VARIABLE_NAMES.join(' and ')

  runStep(ENVIRONMENT_FILE, addClientToEnvironment, {
    added: addedNames,
    problem: 'has no cleanEnv(...) call with the variables',
    task: `Read ${variableNames} from the environment yourself.`
  })
  runStep(CONSTANTS_FILE, addClientToConstants, {
    added: addedNames,
    problem: 'does not read env',
    task: `Export ${variableNames} from ${CONSTANTS_MODULE} yourself.`
  })

  const templateDir = await findTemplateDir()

  if (copyFromTemplate(cwd, templateDir, TOKEN_FILE)) {
    console.log(`  ✓ created ${TOKEN_FILE}`)
  }

  const missing = missingDependencies(cwd)
  if (missing.length > 0) {
    console.warn(
      `  ⚠️  ${TOKEN_FILE} needs ${missing.join(' and ')}. Add them to the dependencies in package.json.`
    )
  }

  // The template file declares the "Country config" integration already
  if (copyFromTemplate(cwd, templateDir, INTEGRATION_FILE)) {
    console.log(`  ✓ created ${INTEGRATION_FILE}`)
  } else {
    runStep(INTEGRATION_FILE, addCountryConfigIntegration, {
      added: () => `added the "${INTEGRATION_NAME}" integration`,
      problem: 'has no INTEGRATIONS list',
      task: `Declare the "${INTEGRATION_NAME}" integration with COUNTRY_CONFIG_CLIENT_ID, or getCoreApiToken() fails. See ${INTEGRATION_FILE} in the country config template.`
    })
  }

  const indexPath = path.join(cwd, INDEX_FILE)
  if (existsSync(indexPath)) {
    for (const task of findRouteTasks(readFileSync(indexPath, 'utf8'))) {
      console.warn(`  ⚠️  [${INDEX_FILE}] ${task}`)
    }
  }

  await project.save()
}
