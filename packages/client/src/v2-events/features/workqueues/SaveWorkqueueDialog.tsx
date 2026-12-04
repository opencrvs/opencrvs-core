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
import React, { useState } from 'react'
import styled from 'styled-components'
import {
  Button,
  Dialog,
  Icon,
  InputLabel,
  Stack,
  Text,
  TextInput
} from '@opencrvs/components'
import { AvailableIcons } from '@opencrvs/commons/client'
import { SAVED_WORKQUEUE_ICONS } from './savedWorkqueues'

const IconGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(6, 44px);
  gap: 8px;
  margin-top: 8px;
`

const IconOption = styled.button<{ $selected: boolean }>`
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: 4px;
  border: 2px solid
    ${({ theme, $selected }) =>
      $selected ? theme.colors.purple : theme.colors.grey200};
  background: ${({ theme, $selected }) =>
    $selected ? theme.colors.purpleLighter : theme.colors.white};
`

const FullWidthInput = styled(TextInput)`
  width: 100%;
  margin-top: 8px;
`

export type SaveWorkqueueResult = { name: string; icon: AvailableIcons } | null

export function SaveWorkqueueDialog({
  close
}: {
  close: (result: SaveWorkqueueResult) => void
}) {
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<AvailableIcons>(SAVED_WORKQUEUE_ICONS[0])

  return (
    <Dialog
      isOpen
      actions={[
        <Button key="cancel" type="tertiary" onClick={() => close(null)}>
          {'Cancel'}
        </Button>,
        <Button
          key="save"
          disabled={!name.trim()}
          id="confirm_save_workqueue"
          type="primary"
          onClick={() => close({ name: name.trim(), icon })}
        >
          {'Save'}
        </Button>
      ]}
      id="save_workqueue_dialog"
      title="Save as workqueue"
      onClose={() => close(null)}
    >
      <Stack alignItems="stretch" direction="column" gap={24}>
        <Text color="grey500" element="p" variant="reg16">
          {
            'The workqueue shows the records that match this search. Only you can see it.'
          }
        </Text>
        <div>
          <InputLabel htmlFor="saved_workqueue_name">{'Name'}</InputLabel>
          <FullWidthInput
            autoFocus
            id="saved_workqueue_name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div>
          <InputLabel>{'Icon'}</InputLabel>
          <IconGrid>
            {SAVED_WORKQUEUE_ICONS.map((option) => (
              <IconOption
                key={option}
                $selected={option === icon}
                aria-label={option}
                type="button"
                onClick={() => setIcon(option)}
              >
                <Icon color="purple" name={option} size="large" />
              </IconOption>
            ))}
          </IconGrid>
        </div>
      </Stack>
    </Dialog>
  )
}
