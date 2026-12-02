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
import { expect, test } from '@playwright/test'
import { v4 as uuidv4 } from 'uuid'
import {
  ActionType,
  aggregateActionDeclarations
} from '@opencrvs/toolkit/events'
import { createRegisteredEventForAgent } from '@e2e/support/events-rest-api/helpers'

test('Custom action with a declaration does not change a registered record', async () => {
  const { eventId, declaration, client, agentId } =
    await createRegisteredEventForAgent()

  await test.step('Custom action with a declaration is refused', async () => {
    await client.event.actions.assignment.assign.mutate({
      eventId,
      transactionId: uuidv4(),
      type: ActionType.ASSIGN,
      assignedTo: agentId
    })

    await expect(
      client.event.actions.custom.request.mutate({
        eventId,
        transactionId: uuidv4(),
        customActionType: 'ESCALATE',
        annotation: {
          'escalate-to': 'REGISTRAR_GENERAL',
          reason: 'Escalation reason'
        },
        declaration: {
          // @ts-expect-error - A custom action does not accept a declaration
          'child.name': { firstname: 'Changed', surname: 'Bycustomaction' }
        }
      })
    ).rejects.toMatchObject({ data: { code: 'BAD_REQUEST' } })
  })

  await test.step('Record keeps the registered child name', async () => {
    const event = await client.event.get.query({ eventId })

    expect(aggregateActionDeclarations(event)['child.name']).toEqual(
      declaration['child.name']
    )
  })
})
