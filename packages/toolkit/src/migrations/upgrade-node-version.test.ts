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
import { describe, expect, it } from 'vitest'
import {
  findNodeMajor,
  upgradeDockerfile,
  upgradeEngines,
  upgradeNvmrc
} from './upgrade-node-version'

const options = { corepackVersion: '0.37.0', yarnVersion: '1.22.22' }

describe('findNodeMajor', () => {
  it.each([
    ['22.x.x', 22],
    ['v22.15.1', 22],
    ['>=22', 22],
    ['^26.1.0', 26],
    ['lts/*', undefined]
  ])('finds the major version in %s', (version, major) => {
    expect(findNodeMajor(version)).toBe(major)
  })
})

describe('upgradeNvmrc', () => {
  it('writes the target version over an older version', () => {
    expect(upgradeNvmrc('22.15.1\n', '26.14.0')).toBe('26.14.0\n')
    expect(upgradeNvmrc('v22', '26.14.0')).toBe('26.14.0\n')
  })

  it('leaves the same or a newer major version alone', () => {
    expect(upgradeNvmrc('26.1.0\n', '26.14.0')).toBeUndefined()
    expect(upgradeNvmrc('27.0.0\n', '26.14.0')).toBeUndefined()
  })

  it('leaves an alias alone', () => {
    expect(upgradeNvmrc('lts/*\n', '26.14.0')).toBeUndefined()
  })
})

describe('upgradeEngines', () => {
  it('sets engines.node and keeps the rest of the file as written', () => {
    const packageJson = `{
  "name": "country-config",
  "engines": {
    "node":  "22.x.x"
  },
  "dependencies": { "node": "22.0.0" }
}
`

    expect(upgradeEngines(packageJson, '26.x.x')).toBe(`{
  "name": "country-config",
  "engines": {
    "node":  "26.x.x"
  },
  "dependencies": { "node": "22.0.0" }
}
`)
  })

  it('leaves a package.json without engines.node alone', () => {
    expect(
      upgradeEngines('{ "dependencies": { "node": "22.0.0" } }', '26.x.x')
    ).toBeUndefined()
  })

  it('is idempotent', () => {
    const upgraded = upgradeEngines(
      '{ "engines": { "node": ">=22" } }',
      '26.x.x'
    )
    expect(upgraded).toBe('{ "engines": { "node": "26.x.x" } }')
    expect(upgradeEngines(upgraded!, '26.x.x')).toBeUndefined()
  })
})

describe('upgradeDockerfile', () => {
  it('installs Yarn in each stage that runs it', () => {
    const dockerfile = `FROM node:22-alpine AS deps
WORKDIR /usr/src/app
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile --production

FROM node:22-alpine AS runner
COPY package.json yarn.lock tsconfig.json ./
CMD ["yarn", "start:prod"]
`

    expect(upgradeDockerfile(dockerfile, '26.14.0', options))
      .toBe(`FROM node:26-alpine AS deps
# The Node.js 26 images do not include Yarn, so install it with npm.
RUN npm install -g yarn@1.22.22 && npm cache clean --force
WORKDIR /usr/src/app
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile --production

FROM node:26-alpine AS runner
# The Node.js 26 images do not include Yarn, so install it with npm.
RUN npm install -g yarn@1.22.22 && npm cache clean --force
COPY package.json yarn.lock tsconfig.json ./
CMD ["yarn", "start:prod"]
`)
  })

  it('installs Corepack in a stage that runs it', () => {
    const dockerfile = `FROM node:22.23.4-alpine AS deps
RUN corepack enable pnpm
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
`

    expect(upgradeDockerfile(dockerfile, '26.14.0', options))
      .toBe(`FROM node:26.14.0-alpine AS deps
# Node.js 25 and later do not include Corepack, so install it with npm.
RUN npm install -g corepack@0.37.0 && npm cache clean --force
RUN corepack enable pnpm
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
`)
  })

  it('keeps the number of version parts of the tag', () => {
    expect(
      upgradeDockerfile(
        'FROM --platform=linux/amd64 node:22.15 AS base\n',
        '26.14.0',
        options
      )
    ).toBe('FROM --platform=linux/amd64 node:26.14 AS base\n')
  })

  it('does not install a tool that the stage installs already', () => {
    const dockerfile = `FROM node:22-slim
RUN npm install --global yarn@1.22.19
RUN yarn install
`

    expect(upgradeDockerfile(dockerfile, '26.14.0', options))
      .toBe(`FROM node:26-slim
RUN npm install --global yarn@1.22.19
RUN yarn install
`)
  })

  it('leaves other images and newer node images alone', () => {
    expect(
      upgradeDockerfile(
        'FROM alpine:3.20\nFROM node:26-alpine\nRUN yarn build\nFROM node:lts\n',
        '26.14.0',
        options
      )
    ).toBeUndefined()
  })

  it('is idempotent', () => {
    const upgraded = upgradeDockerfile(
      'FROM node:22-alpine\nCMD ["yarn", "start"]\n',
      '26.14.0',
      options
    )
    expect(upgraded).toBeDefined()
    expect(upgradeDockerfile(upgraded!, '26.14.0', options)).toBeUndefined()
  })
})
