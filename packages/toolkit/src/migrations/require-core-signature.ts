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
 * Codemod: make country config accept only the requests that core signs.
 *
 * Core signs its requests to country config and sends no token with them. The
 * codemod sets `auth: 'core'` on the routes that core calls, registers
 * `coreRequestAuth`, and removes the `isServiceToken` checks of the template.
 * It adds a TODO comment above each read of the token of the incoming request,
 * except in the handlers of the routes that users call and of
 * `/trigger/system/ready`. It cannot know which scopes that code needs.
 *
 * It lists what it cannot change, with the file and the line.
 */

import {
  Node,
  ObjectLiteralExpression,
  Project,
  SourceFile,
  ExpressionStatement,
  Statement,
  SyntaxKind
} from 'ts-morph'
import path from 'path'
import {
  addNamedImport,
  applyTextEdits,
  CONSTANTS_MODULE,
  findProperty,
  findValueImport,
  indentationOf,
  insertAfterProperty,
  insertAt,
  layoutOf,
  location,
  TextEdit
} from './utils'

const REQUEST_SIGNING_MODULE = '@opencrvs/toolkit/request-signing'
const AUTHENTICATION_MODULE = '@opencrvs/toolkit/authentication'
const CORE_REQUEST_AUTH = 'coreRequestAuth'
const CORE_AUTH = `auth: 'core'`
const REMOVED_EXPORTS = ['isServiceToken', 'SERVICE_USER_ID']

const TOKEN_TODO =
  "TODO(OpenCRVS 2.2, https://github.com/opencrvs/opencrvs-core/issues/14240): Core signs its requests and sends no token. On a route with auth: 'core', request.auth.credentials holds only the key ID of core. To call core, get a token with getCoreApiToken() from src/api/core-api-token.ts, and give the scopes that the call needs to the 'Country config' integration."

const SYSTEM_READY_PATH = '/trigger/system/ready'

function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? '' : 's'}`
}

/** The registration of `coreRequestAuth` on the server, one line in each item. */
function registrationLines(server: string) {
  return [
    `await ${server}.register({`,
    `  plugin: ${CORE_REQUEST_AUTH},`,
    `  options: { jwksUrl: new URL('/.well-known/jwks.json', AUTH_URL).toString() }`,
    `})`
  ]
}

/** The registration, indented for a warning in the console. */
const REGISTRATION_HINT = registrationLines('server')
  .map((line) => `       ${line}`)
  .join('\n')

/** The paths of the routes that only core calls, as a prefix or in full. */
const SIGNED_PATHS = [
  { path: '/config/', prefix: true },
  { path: '/certificates', prefix: false },
  { path: '/trigger/events/', prefix: true },
  { path: '/trigger/user/', prefix: true },
  { path: '/trigger/telemetry', prefix: false },
  { path: '/trigger/system/ready', prefix: false },
  { path: '/reindex', prefix: false }
]

/** Whether core calls the path. `{}` in the path stands for a `${...}`. */
function isSignedPath(routePath: string) {
  return SIGNED_PATHS.some(({ path: signed, prefix }) =>
    prefix ? routePath.startsWith(signed) : routePath === signed
  )
}

/**
 * Whether the source text of a path that the codemod cannot read can be a
 * path that core calls, such as `${CONFIG_PREFIX}/roles`.
 */
function mayBeSignedPath(pathText: string) {
  return SIGNED_PATHS.some(({ path: signed }) =>
    pathText.toLowerCase().includes(signed.split('/')[1])
  )
}

/**
 * The path of a route object, with `{}` in place of each `${...}`, or
 * undefined when the object is not a route.
 */
function routePathOf(route: ObjectLiteralExpression) {
  if (!findProperty(route, 'method')) {
    return undefined
  }

  const property = findProperty(route, 'path')

  if (!Node.isPropertyAssignment(property)) {
    return undefined
  }

  const value = property.getInitializer()

  if (
    Node.isStringLiteral(value) ||
    Node.isNoSubstitutionTemplateLiteral(value)
  ) {
    return value.getLiteralValue()
  }

  if (Node.isTemplateExpression(value)) {
    return (
      value.getHead().getLiteralText() +
      value
        .getTemplateSpans()
        .map((span) => `{}${span.getLiteral().getLiteralText()}`)
        .join('')
    )
  }

  return undefined
}

type CoreAuthEdits =
  | { status: 'edits'; edits: TextEdit[] }
  | { status: 'skipped'; reason: string }

/**
 * Returns the edits that set `auth: 'core'` on the route, or the reason why
 * the codemod cannot set it.
 */
function coreAuthEdits(route: ObjectLiteralExpression): CoreAuthEdits {
  const options = route.getProperty('options')

  if (!options) {
    const properties = route.getProperties()
    return {
      status: 'edits',
      edits: insertAfterProperty(route, properties[properties.length - 1], [
        `options: { ${CORE_AUTH} }`
      ])
    }
  }

  const literal = Node.isPropertyAssignment(options)
    ? options.getInitializer()
    : undefined

  if (!Node.isObjectLiteralExpression(literal)) {
    return {
      status: 'skipped',
      reason: 'its options are not an object literal'
    }
  }

  const auth = literal.getProperty('auth')

  if (!auth) {
    const first = literal.getProperties()[0]

    if (!first) {
      return {
        status: 'edits',
        edits: [
          {
            start: literal.getStart(),
            end: literal.getEnd(),
            text: `{ ${CORE_AUTH} }`
          }
        ]
      }
    }

    const layout = layoutOf(first)
    return {
      status: 'edits',
      edits: [
        layout.ownsLines
          ? insertAt(layout.start, `${CORE_AUTH},\n${indentationOf(first)}`)
          : insertAt(first.getStart(), `${CORE_AUTH}, `)
      ]
    }
  }

  const value = Node.isPropertyAssignment(auth)
    ? auth.getInitializer()
    : undefined

  if (Node.isStringLiteral(value) && value.getLiteralValue() === 'core') {
    return { status: 'edits', edits: [] }
  }

  // `false` or the name of a strategy. An auth object can hold settings, such
  // as scopes, that the codemod must not drop.
  if (
    Node.isStringLiteral(value) ||
    value?.getKind() === SyntaxKind.FalseKeyword
  ) {
    return {
      status: 'edits',
      edits: [{ start: auth.getStart(), end: auth.getEnd(), text: CORE_AUTH }]
    }
  }

  return { status: 'skipped', reason: `its auth is ${auth.getText()}` }
}

/**
 * Sets `auth: 'core'` on each route that core calls.
 * Returns the number of routes that it changed and what it could not change.
 */
export function setCoreAuthOnRoutes(sourceFile: SourceFile) {
  const edits: TextEdit[] = []
  const warnings: string[] = []
  let routes = 0

  for (const literal of sourceFile.getDescendantsOfKind(
    SyntaxKind.ObjectLiteralExpression
  )) {
    const routePathText = routePathOf(literal)

    // A path that starts with a variable can be any path
    if (routePathText === undefined || routePathText.startsWith('{}')) {
      const pathProperty = findProperty(literal, 'path')
      if (
        findProperty(literal, 'method') &&
        pathProperty &&
        mayBeSignedPath(pathProperty.getText())
      ) {
        warnings.push(
          `${location(literal)} The codemod cannot read the path of the route. If core calls the route, set ${CORE_AUTH} on it yourself.`
        )
      }
      continue
    }

    if (!isSignedPath(routePathText)) {
      continue
    }

    const result = coreAuthEdits(literal)

    if (result.status === 'skipped') {
      warnings.push(
        `${location(literal)} Core signs its requests to ${routePathText}, but ${result.reason}. Set ${CORE_AUTH} on the route yourself.`
      )
      continue
    }

    if (result.edits.length > 0) {
      edits.push(...result.edits)
      routes++
    }
  }

  if (edits.length > 0) {
    applyTextEdits(sourceFile, edits)
  }

  return { routes, warnings }
}

/** The `server` of a `server.auth.strategy(...)` or `server.auth.default(...)` call. */
function findAuthSetup(sourceFile: SourceFile) {
  for (const call of sourceFile.getDescendantsOfKind(
    SyntaxKind.CallExpression
  )) {
    const method = call.getExpression()
    const auth = Node.isPropertyAccessExpression(method)
      ? method.getExpression()
      : undefined

    if (
      Node.isPropertyAccessExpression(method) &&
      ['strategy', 'default'].includes(method.getName()) &&
      Node.isPropertyAccessExpression(auth) &&
      auth.getName() === 'auth'
    ) {
      return { call, server: auth.getExpression().getText() }
    }
  }

  return undefined
}

/** Whether the statement is `await <server>.register(...)`. */
function isRegisterStatement(statement: Statement, server: string) {
  const awaited = Node.isExpressionStatement(statement)
    ? statement.getExpression()
    : undefined
  const call = Node.isAwaitExpression(awaited)
    ? awaited.getExpression()
    : undefined

  return (
    Node.isCallExpression(call) &&
    call.getExpression().getText() === `${server}.register`
  )
}

type Registration =
  | { status: 'none' | 'present' | 'registered' }
  | { status: 'failed'; location: string }

/**
 * Registers `coreRequestAuth` in the file that sets the auth strategy of the
 * server.
 *
 * @returns 'none' when the file does not set an auth strategy, 'present' when
 * it registers `coreRequestAuth` already, 'registered' when the codemod added
 * it, and 'failed' with the auth strategy call when the codemod could not
 * find where to add it.
 */
export function registerCoreRequestAuth(sourceFile: SourceFile): Registration {
  const setup = findAuthSetup(sourceFile)

  if (!setup) {
    return { status: 'none' }
  }

  const alreadyRegistered = sourceFile
    .getDescendantsOfKind(SyntaxKind.Identifier)
    .some(
      (identifier) =>
        identifier.getText() === CORE_REQUEST_AUTH &&
        !identifier.getFirstAncestorByKind(SyntaxKind.ImportDeclaration)
    )

  if (alreadyRegistered) {
    return { status: 'present' }
  }

  const block = setup.call.getFirstAncestorByKind(SyntaxKind.Block)
  const register = block
    ?.getStatements()
    .find(
      (statement) =>
        statement.getEnd() <= setup.call.getStart() &&
        isRegisterStatement(statement, setup.server)
    )

  if (!register) {
    return { status: 'failed', location: location(setup.call) }
  }

  const indent = indentationOf(register)
  const registration = registrationLines(setup.server)
    .map((line) => `\n${indent}${line}`)
    .join('')

  applyTextEdits(sourceFile, [insertAt(register.getEnd(), registration)])
  addNamedImport(sourceFile, REQUEST_SIGNING_MODULE, CORE_REQUEST_AUTH)

  if (!sourceFile.getLocal('AUTH_URL')) {
    addNamedImport(sourceFile, CONSTANTS_MODULE, 'AUTH_URL')
  }

  return { status: 'registered' }
}

/**
 * Returns the edit that removes the statement with the comments above it. It
 * also removes a blank line that the removal would leave doubled, or at the
 * start of a block.
 */
function removeStatement(statement: Statement): TextEdit {
  const text = statement.getSourceFile().getFullText()
  const fullStart = statement.getFullStart()
  // A comment on the line that the previous statement ends on belongs to it
  const comment = statement
    .getLeadingCommentRanges()
    .find((range) => text.slice(fullStart, range.getPos()).includes('\n'))
  const first = comment?.getPos() ?? statement.getStart()
  const start = text.lastIndexOf('\n', first - 1) + 1
  const lineEnd = text.indexOf('\n', statement.getEnd())
  let end = lineEnd === -1 ? text.length : lineEnd + 1

  const before = text.slice(0, start)
  const blankAfter = /^[ \t]*\n/.exec(text.slice(end))

  if (
    blankAfter &&
    (/\n[ \t]*\n$/.test(before) || /\{[ \t]*\n$/.test(before))
  ) {
    end += blankAfter[0].length
  }

  return { start, end, text: '' }
}

/** The statement that the node is in, directly inside a block or the file. */
function enclosingStatement(node: Node) {
  let current = node

  for (
    let parent = current.getParent();
    parent;
    current = parent, parent = parent.getParent()
  ) {
    if (
      Node.isBlock(parent) ||
      Node.isSourceFile(parent) ||
      Node.isCaseClause(parent) ||
      Node.isDefaultClause(parent) ||
      Node.isModuleBlock(parent)
    ) {
      return Node.isStatement(current) ? current : undefined
    }
  }

  return undefined
}

/** Whether the statement is `<server>.ext('onPostAuth', ...)`. */
function isOnPostAuthExtension(
  statement: Node
): statement is ExpressionStatement {
  const call = Node.isExpressionStatement(statement)
    ? statement.getExpression()
    : undefined
  const method = Node.isCallExpression(call) ? call.getExpression() : undefined
  const [event] = Node.isCallExpression(call) ? call.getArguments() : []

  return (
    Node.isPropertyAccessExpression(method) &&
    method.getName() === 'ext' &&
    Node.isStringLiteral(event) &&
    event.getLiteralValue() === 'onPostAuth'
  )
}

/**
 * The statement that checks the service token and that the codemod removes:
 * the `onPostAuth` extension that only checks the service token, or an
 * `if (!isServiceToken(...))` without an `else`.
 */
function serviceTokenCheck(identifier: Node) {
  const extension = identifier.getAncestors().find(isOnPostAuthExtension)

  return extension && onlyChecksServiceToken(extension, identifier.getText())
    ? extension
    : negatedCheck(identifier)
}

/**
 * Whether the handler of the extension only checks the service token. Each
 * statement before `return h.continue` is an `if` without an `else` that
 * calls `isServiceToken`, or declares variables that only those `if`
 * statements use. The codemod keeps an extension with other logic.
 */
function onlyChecksServiceToken(
  extension: ExpressionStatement,
  localName: string
) {
  const call = extension.getExpression()
  const handler = Node.isCallExpression(call)
    ? call.getArguments()[1]
    : undefined
  const body =
    Node.isArrowFunction(handler) || Node.isFunctionExpression(handler)
      ? handler.getBody()
      : undefined

  if (!Node.isBlock(body)) {
    return false
  }

  const statements = body.getStatements()
  const last = statements[statements.length - 1]
  const checks = statements.filter(
    (statement) =>
      Node.isIfStatement(statement) &&
      !statement.getElseStatement() &&
      statement
        .getExpression()
        .getDescendantsOfKind(SyntaxKind.Identifier)
        .some((identifier) => identifier.getText() === localName)
  )
  const isInCheck = (node: Node) =>
    checks.some((check) => node.getAncestors().includes(check))

  return (
    checks.length > 0 &&
    Node.isReturnStatement(last) &&
    statements.slice(0, -1).every((statement) => {
      if (checks.includes(statement)) {
        return true
      }

      if (!Node.isVariableStatement(statement)) {
        return false
      }

      return statement.getDeclarations().every((declaration) => {
        const name = declaration.getName()
        return body
          .getDescendantsOfKind(SyntaxKind.Identifier)
          .filter(
            (identifier) =>
              identifier.getText() === name &&
              identifier !== declaration.getNameNode()
          )
          .every(isInCheck)
      })
    })
  )
}

/** The `if (!isServiceToken(...))` statement without an `else` that calls the identifier. */
function negatedCheck(identifier: Node) {
  const call = identifier.getParent()
  const negation = call?.getParent()
  const ifStatement = negation?.getParent()

  if (
    Node.isCallExpression(call) &&
    call.getExpression() === identifier &&
    Node.isPrefixUnaryExpression(negation) &&
    negation.getOperatorToken() === SyntaxKind.ExclamationToken &&
    Node.isIfStatement(ifStatement) &&
    ifStatement.getExpression() === negation &&
    !ifStatement.getElseStatement()
  ) {
    return ifStatement
  }

  return undefined
}

/** The uses in the file of the import, outside of the import declaration. */
function usesOf(sourceFile: SourceFile, localName: string) {
  return sourceFile
    .getDescendantsOfKind(SyntaxKind.Identifier)
    .filter((identifier) => {
      const parent = identifier.getParent()
      return (
        identifier.getText() === localName &&
        !identifier.getFirstAncestorByKind(SyntaxKind.ImportDeclaration) &&
        // The name in `something.isServiceToken` is a property, not the import
        !(
          Node.isPropertyAccessExpression(parent) &&
          parent.getNameNode() === identifier
        )
      )
    })
}

function findIsServiceTokenImport(sourceFile: SourceFile) {
  return findValueImport(sourceFile, AUTHENTICATION_MODULE)
    ?.getNamedImports()
    .find((namedImport) => namedImport.getName() === 'isServiceToken')
}

/**
 * Removes the `isServiceToken` checks, and the import when no use is left.
 * Returns the number of checks that it removed.
 */
export function removeServiceTokenChecks(sourceFile: SourceFile) {
  const imported = findIsServiceTokenImport(sourceFile)

  if (!imported) {
    return 0
  }

  const localName = imported.getAliasNode()?.getText() ?? 'isServiceToken'
  const checks = new Set<Statement>()

  for (const use of usesOf(sourceFile, localName)) {
    const check = serviceTokenCheck(use)
    if (check) {
      checks.add(check)
    }
  }

  if (checks.size === 0) {
    return 0
  }

  applyTextEdits(sourceFile, [...checks].map(removeStatement))

  const namedImport = findIsServiceTokenImport(sourceFile)

  if (namedImport && usesOf(sourceFile, localName).length === 0) {
    const declaration = namedImport.getImportDeclaration()

    if (
      declaration.getNamedImports().length === 1 &&
      !declaration.getDefaultImport()
    ) {
      declaration.remove()
    } else {
      namedImport.remove()
    }
  }

  return checks.size
}

/**
 * The imports of the exports that the toolkit removed, and the uses of each,
 * as `file:line`.
 */
export function findRemovedImports(sourceFile: SourceFile) {
  const declarations = sourceFile
    .getImportDeclarations()
    .filter(
      (declaration) =>
        declaration.getModuleSpecifierValue() === AUTHENTICATION_MODULE
    )

  const named = declarations
    .flatMap((declaration) => declaration.getNamedImports())
    .filter((namedImport) => REMOVED_EXPORTS.includes(namedImport.getName()))
    .map((namedImport) => ({
      name: namedImport.getName(),
      location: location(namedImport),
      uses: usesOf(
        sourceFile,
        namedImport.getAliasNode()?.getText() ?? namedImport.getName()
      ).map((use) => location(use))
    }))

  // `import * as authentication from ...` and `authentication.isServiceToken`
  const throughNamespace = declarations.flatMap((declaration) => {
    const namespace = declaration.getNamespaceImport()?.getText()
    const accesses = sourceFile
      .getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)
      .filter((access) => access.getExpression().getText() === namespace)

    return REMOVED_EXPORTS.flatMap((name) => {
      const uses = accesses.filter((access) => access.getName() === name)
      return namespace && uses.length > 0
        ? [
            {
              name,
              location: location(declaration),
              uses: uses.map((use) => location(use))
            }
          ]
        : []
    })
  })

  return [...named, ...throughNamespace]
}

/** Whether the node reads `.auth.artifacts`, `.auth.credentials` or `.headers.authorization`. */
function isTokenRead(node: Node) {
  if (!Node.isPropertyAccessExpression(node)) {
    return false
  }

  const parent = node.getExpression()

  if (!Node.isPropertyAccessExpression(parent)) {
    return false
  }

  const name = node.getName()

  return (
    (parent.getName() === 'auth' &&
      (name === 'artifacts' || name === 'credentials')) ||
    (parent.getName() === 'headers' && name === 'authorization')
  )
}

/** The function of the handler of the route, inline or declared elsewhere. */
function handlerFunctions(route: ObjectLiteralExpression): Node[] {
  const handler = findProperty(route, 'handler')
  const value = Node.isPropertyAssignment(handler)
    ? handler.getInitializer()
    : undefined

  if (Node.isArrowFunction(value) || Node.isFunctionExpression(value)) {
    return [value]
  }

  if (!Node.isIdentifier(value)) {
    return []
  }

  return value.getDefinitionNodes().flatMap((definition): Node[] => {
    if (Node.isFunctionDeclaration(definition)) {
      return [definition]
    }

    const initializer = Node.isVariableDeclaration(definition)
      ? definition.getInitializer()
      : undefined

    return Node.isArrowFunction(initializer) ||
      Node.isFunctionExpression(initializer)
      ? [initializer]
      : []
  })
}

/**
 * The handlers in which the token is still there: the handlers of the routes
 * that users call, and of `/trigger/system/ready`, to which events sends its
 * bootstrap token. A handler that a route of core also uses is not in the set.
 */
function handlersWithToken(sourceFile: SourceFile) {
  const withToken = new Set<Node>()
  const ofCore = new Set<Node>()

  for (const file of sourceFile.getProject().getSourceFiles()) {
    for (const route of file.getDescendantsOfKind(
      SyntaxKind.ObjectLiteralExpression
    )) {
      const routePath = routePathOf(route)

      if (routePath === undefined) {
        continue
      }

      const target =
        isSignedPath(routePath) && routePath !== SYSTEM_READY_PATH
          ? ofCore
          : withToken
      handlerFunctions(route).forEach((handler) => target.add(handler))
    }
  }

  return new Set([...withToken].filter((handler) => !ofCore.has(handler)))
}

/**
 * The reads of the token outside of the handlers that still get a token. The
 * template names the handler of `/trigger/system/ready`
 * `systemReadyHandler`, so the codemod skips that name also when it cannot
 * find the route.
 */
function findTokenReads(sourceFile: SourceFile) {
  const withToken = handlersWithToken(sourceFile)

  return sourceFile
    .getDescendantsOfKind(SyntaxKind.PropertyAccessExpression)
    .filter(
      (node) =>
        isTokenRead(node) &&
        !node
          .getAncestors()
          .some(
            (ancestor) =>
              withToken.has(ancestor) ||
              (Node.isFunctionDeclaration(ancestor) &&
                ancestor.getName() === 'systemReadyHandler')
          )
    )
}

/**
 * Adds the TODO comment above each statement that reads the token of the
 * incoming request. Returns where the reads are after the change.
 */
export function markTokenReads(sourceFile: SourceFile) {
  const text = sourceFile.getFullText()
  const statements = new Map<number, Statement>()

  for (const read of findTokenReads(sourceFile)) {
    const statement = enclosingStatement(read)
    if (statement) {
      statements.set(statement.getStart(), statement)
    }
  }

  const edits = [...statements.values()].flatMap((statement) => {
    const lineStart = text.lastIndexOf('\n', statement.getStart() - 1) + 1
    const previousLineStart = text.lastIndexOf('\n', lineStart - 2) + 1
    const previousLine = text.slice(previousLineStart, lineStart)

    if (previousLine.includes(TOKEN_TODO)) {
      return []
    }

    return [
      insertAt(lineStart, `${indentationOf(statement)}// ${TOKEN_TODO}\n`)
    ]
  })

  if (edits.length > 0) {
    applyTextEdits(sourceFile, edits)
  }

  return findTokenReads(sourceFile).map((read) => location(read))
}

function isTestFile(filePath: string) {
  return /\.test\.tsx?$/.test(filePath)
}

export async function main() {
  console.log(
    'Making country config accept only the requests that core signs...\n'
  )

  const project = new Project({
    tsConfigFilePath: path.join(process.cwd(), 'tsconfig.json')
  })
  const sourceFiles = project
    .getSourceFiles()
    .filter(
      (sourceFile) => !sourceFile.getFilePath().includes('/node_modules/')
    )

  let routes = 0
  let authSetupFound = false

  for (const sourceFile of sourceFiles) {
    const relPath = path.relative(process.cwd(), sourceFile.getFilePath())
    const original = sourceFile.getFullText()

    if (!isTestFile(relPath)) {
      const result = setCoreAuthOnRoutes(sourceFile)
      routes += result.routes
      result.warnings.forEach((warning) => console.warn(`  ⚠️  ${warning}`))
      if (result.routes > 0) {
        console.log(
          `  ✓ [${relPath}] set ${CORE_AUTH} on ${plural(result.routes, 'route')}`
        )
      }

      const registration = registerCoreRequestAuth(sourceFile)
      authSetupFound ||= registration.status !== 'none'
      if (registration.status === 'registered') {
        console.log(`  ✓ [${relPath}] registered ${CORE_REQUEST_AUTH}`)
      } else if (registration.status === 'failed') {
        console.warn(
          `  ⚠️  ${registration.location} sets the auth strategy, but the codemod found no \`await server.register(...)\` before it. Register ${CORE_REQUEST_AUTH} yourself:\n${REGISTRATION_HINT}`
        )
      }

      const removed = removeServiceTokenChecks(sourceFile)
      if (removed > 0) {
        console.log(
          `  ✓ [${relPath}] removed ${plural(removed, 'service token check')}`
        )
      }

      for (const read of markTokenReads(sourceFile)) {
        console.warn(
          `  ⚠️  ${read} reads the token of the incoming request. Core sends no token with the requests that it signs. See the TODO comment.`
        )
      }
    }

    for (const removed of findRemovedImports(sourceFile)) {
      const uses =
        removed.uses.length > 0
          ? ` The file uses it at ${removed.uses.join(', ')}.`
          : ''
      console.warn(
        `  ⚠️  ${removed.location} imports ${removed.name}, which the toolkit removed.${uses} Remove the import and the code that uses it.`
      )
    }

    if (sourceFile.getFullText() !== original) {
      await sourceFile.save()
    }
  }

  if (!authSetupFound) {
    console.warn(
      `  ⚠️  No file sets the auth strategy of the server, so the codemod did not register ${CORE_REQUEST_AUTH}. The routes with ${CORE_AUTH} need it. Register it on the server:\n${REGISTRATION_HINT}`
    )
  }

  if (routes > 0) {
    console.log(
      `\n  Tests that call these routes must sign their requests. Use createTestCoreKey() from ${REQUEST_SIGNING_MODULE}. The template has an example in src/tests/core-request.ts.\n`
    )
  }
}
