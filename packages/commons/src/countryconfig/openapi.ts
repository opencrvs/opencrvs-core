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

import * as yaml from 'yaml'
import * as z from 'zod/v4'
import {
  createDocument,
  createSchema,
  oas31,
  ZodOpenApiPathsObject,
  ZodOpenApiResponsesObject
} from 'zod-openapi'
import { countryConfigApi } from '.'
import {
  SIGNED_COMPONENTS,
  SIGNATURE_LABEL,
  SIGNATURE_WINDOW_SECONDS,
  SIGNATURE_TAG
} from '../request-signing/signature'

const CORE_SIGNATURE_SCHEME = 'coreRequestSignature'

const SIGNATURE_DESCRIPTION = `Core signs its requests to country config with Ed25519, in the [RFC 9421](https://www.rfc-editor.org/rfc/rfc9421) format. Each signed request has 3 headers:

- \`Content-Digest\`: the SHA-256 of the raw body, in the [RFC 9530](https://www.rfc-editor.org/rfc/rfc9530) format, for example \`sha-256=:<base64>:\`. A request without a body has the digest of an empty body.
- \`Signature-Input\`: \`${SIGNATURE_LABEL}=${SIGNED_COMPONENTS};created=<unix time>;keyid="<key id>";alg="ed25519";tag="${SIGNATURE_TAG}"\`.
- \`Signature\`: \`${SIGNATURE_LABEL}=:<base64 signature>:\`.

The signature covers the method, the path, the query and the \`Content-Digest\`. Country config must check that the \`Content-Digest\` is the digest of the body that it received. A signature is valid from ${SIGNATURE_WINDOW_SECONDS} seconds before \`created\` to ${SIGNATURE_WINDOW_SECONDS} seconds after \`created\`.

Country config gets the public keys from \`{AUTH_URL}/.well-known/jwks.json\` and finds the key by \`keyid\`.

The \`coreRequestAuth\` Hapi plugin from \`@opencrvs/toolkit/request-signing\` does all of these checks. It registers the \`core\` auth strategy. A route with \`auth: 'core'\` returns 403 for a request that core did not sign.`

/**
 * Country config sends each response and core parses it, so a response schema
 * must show what core accepts: the input of the zod schema. zod-openapi
 * renders a response in output mode, where a field with a default is required.
 * This function renders each response schema in input mode, and collects the
 * schemas that the responses refer to.
 */
function withResponsesAsInput(paths: ZodOpenApiPathsObject) {
  const components: Record<string, oas31.SchemaObject> = {}

  function toInput(responses: ZodOpenApiResponsesObject) {
    return Object.fromEntries(
      Object.entries(responses).map(([status, response]) => {
        const schema = response.content?.['application/json']?.schema
        if (!(schema instanceof z.ZodType)) {
          return [status, response]
        }
        const rendered = createSchema(schema, { io: 'input' })
        Object.assign(components, rendered.components)
        return [
          status,
          {
            ...response,
            content: { 'application/json': { schema: rendered.schema } }
          }
        ]
      })
    )
  }

  const inputPaths = Object.fromEntries(
    Object.entries(paths).map(([path, item]) => [
      path,
      Object.fromEntries(
        Object.entries(item).map(([method, operation]) => [
          method,
          { ...operation, responses: toInput(operation.responses) }
        ])
      )
    ])
  )

  return { paths: inputPaths, components }
}

const { paths, components: responseSchemas } =
  withResponsesAsInput(countryConfigApi)

const document = createDocument({
  openapi: '3.1.0',
  info: {
    title: 'Countryconfig implementation requirements',
    version: '2.2.0',
    description: `A country config server must have these routes for OpenCRVS core.

Core signs its requests to country config, and country config must check the signature before it accepts a request. Each route requires the signature, except a route that has an empty \`security\` list, such as \`GET /ping\`. Use \`coreRequestAuth\` from \`@opencrvs/toolkit/request-signing\` and set \`auth: 'core'\` on each route that requires the signature. The security scheme describes the signature.`
  },
  components: {
    schemas: responseSchemas,
    securitySchemes: {
      [CORE_SIGNATURE_SCHEME]: {
        type: 'apiKey',
        in: 'header',
        name: 'Signature',
        description: SIGNATURE_DESCRIPTION
      }
    }
  },
  security: [{ [CORE_SIGNATURE_SCHEME]: [] }],
  paths
})

// eslint-disable-next-line no-console
console.log(yaml.stringify(document, { aliasDuplicateObjects: false }))
