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

import { createHash, timingSafeEqual } from 'crypto'
import * as bcrypt from 'bcryptjs'

interface SaltedHash {
  hash: string
  salt: string
}

export async function compare(password: string, hash: string) {
  return new Promise((resolve, reject) => {
    bcrypt.compare(password, hash, (err, res) => {
      if (err) {
        reject(err)
      } else {
        resolve(res)
      }
    })
  })
}

/**
 * Compares a secret with a SHA-256 hash in hex, in constant time.
 *
 * Use this only for a secret that is random and long, for example the 32 random
 * bytes that the deployment makes for a declared integration. SHA-256 is fast,
 * so an attacker who has the hash can guess a secret that is short or that a
 * person chose, for example by trying many common passwords.
 */
export function matchesSha256Hash(secret: string, hexHash: string) {
  const actual = createHash('sha256').update(secret).digest()
  // Buffer.from() stops at the first character that is not hex, so a value
  // that is not a hash gives a shorter buffer and the length check rejects it
  const expected = Buffer.from(hexHash, 'hex')

  return expected.length === actual.length && timingSafeEqual(actual, expected)
}

export async function generateHash(
  content: string,
  salt: string
): Promise<string> {
  return new Promise((resolve, reject) => {
    bcrypt.hash(content, salt, (err, hash) => {
      if (err) {
        return reject(err)
      }
      resolve(hash)
    })
  })
}

export async function generateSaltedHash(
  password: string
): Promise<SaltedHash> {
  const salt = await new Promise<string>((resolve, reject) => {
    bcrypt.genSalt(10, (err, generatedSalt) => {
      if (err) {
        return reject(err)
      }
      resolve(generatedSalt)
    })
  })

  return {
    hash: await generateHash(password, salt),
    salt
  }
}
