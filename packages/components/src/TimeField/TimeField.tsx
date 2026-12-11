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
import * as React from 'react'
import styled from 'styled-components'
import { ITextInputProps, TextInput } from '../TextInput/TextInput'
import { ISelectProps, Select } from '../Select/Select'

export interface IProps {
  id: string
  disabled?: boolean
  meta?: { touched: boolean; error: string }
  focusInput?: boolean
  notice?: string
  value?: string
  ignorePlaceHolder?: boolean
  use12HourFormat?: boolean
  onChange: (dateString: string) => void
}

interface TimeAs24Hours {
  hh: string
  mm: string
}

interface TimeAs12Hours {
  hh: string
  mm: string
  amPm: 'AM' | 'PM'
}

const Container = styled.div`
  width: 100%;
  display: flex;
  gap: 16px;
`

export type ITimeFieldProps = IProps &
  Omit<ITextInputProps, 'onChange' | 'value'> &
  Omit<ISelectProps, 'onChange' | 'value'>

function get24HourNormalisedFormat(time: TimeAs12Hours): string {
  let hours = parseInt(time.hh, 10)

  const ampmTime = time
  if (ampmTime.amPm === 'PM' && hours !== 12) {
    hours += 12
  } else if (ampmTime.amPm === 'AM' && hours === 12) {
    hours = 0
  }

  const formattedHours = hours.toString().padStart(2, '0')
  return `${formattedHours}:${time.mm.padStart(2, '0')}`
}

function stringify24HourTime(time: TimeAs24Hours): string {
  const hours = parseInt(time.hh, 10)
  const formattedHours = hours.toString().padStart(2, '0')
  return `${formattedHours}:${time.mm.padStart(2, '0')}`
}

function isValidMinutes(minutes: string) {
  if (minutes.length !== 2) {
    return false
  }
  const parsed = Number(minutes)
  if (isNaN(parsed)) {
    return false
  }
  return parsed >= 0 && parsed <= 59
}

function isValidHours(hours: string, use12HourFormat: boolean) {
  if (hours.length !== 2) return false

  const parsed = Number(hours)

  if (isNaN(parsed)) return false

  return use12HourFormat
    ? parsed >= 1 && parsed <= 12
    : parsed >= 0 && parsed <= 23
}

function TimeInput12(props: ITimeFieldProps) {
  const {
    id,
    meta,
    focusInput,
    notice,
    ignorePlaceHolder,
    onChange,
    ...otherProps
  } = props

  const [state, setState] = React.useState<TimeAs12Hours>({
    hh: '',
    mm: '',
    amPm: 'AM'
  })

  React.useEffect(() => {
    function getInitialState(time: string): TimeAs12Hours {
      const [hh, mm] = time.split(':')

      const hours24 = parseInt(hh, 10)

      let hours12 = hours24
      if (hours24 === 0) {
        hours12 = 12
      } else if (hours24 > 12) {
        hours12 = hours24 - 12
      }

      return {
        hh: hours12.toString().padStart(2, '0') || '',
        mm: mm || '',
        amPm: hours24 >= 12 ? 'PM' : 'AM'
      }
    }

    const isValidTime = (time: string) => {
      const cleanTime = time.replace(/\s?(AM|PM)$/i, '')

      const parts = cleanTime.split(':')

      if (parts.length !== 2) return false

      return isValidHours(parts[0], false) && isValidMinutes(parts[1])
    }

    if (props.value && isValidTime(props.value)) {
      setState(getInitialState(props.value))
    }
  }, [props.value])

  const hh = React.useRef<HTMLInputElement>(null)
  const mm = React.useRef<HTMLInputElement>(null)

  // Only user edits send a value, so a prefilled time stays when the field loads.
  // An incomplete time sends an empty value, so the form never keeps an old time.
  function update(next: TimeAs12Hours) {
    setState(next)
    onChange(
      isValidHours(next.hh, true) && isValidMinutes(next.mm)
        ? get24HourNormalisedFormat(next)
        : ''
    )
  }

  function change(event: React.ChangeEvent<HTMLInputElement>) {
    const val = event.target.value
    if (event.target.id.includes('hh')) {
      if (val === '00' || Number(val) < 0 || Number(val) > 12) return
      if (val.length === 2 && mm?.current !== null) {
        mm.current.focus()
      }
      update({ ...state, hh: val })
    } else if (event.target.id.includes('mm')) {
      if (Number(val) < 0 || Number(val) > 59 || val.length > 2) return
      update({ ...state, mm: val })
    }
  }

  function padStart(part: 'hh' | 'mm') {
    return (event: React.FocusEvent<HTMLInputElement>) => {
      const val = event.target.value
      // Do not fill in a time that the user did not enter.
      // A lone '0' is not a valid 12-hour hour, so keep it as typed.
      if (!val || (part === 'hh' && val === '0')) {
        return
      }

      update({ ...state, [part]: val.padStart(2, '0') })
    }
  }

  return (
    <Container id={id}>
      <TextInput
        {...otherProps}
        id={`${id}-hh`}
        data-testid={`${otherProps['data-testid']}-hh-twelve`}
        ref={hh}
        error={Boolean(meta && meta.error)}
        isDisabled={props.disabled}
        touched={meta && meta.touched}
        focusInput={focusInput}
        type="number"
        placeholder={ignorePlaceHolder ? '' : 'hh'}
        min={1}
        max={12}
        value={state.hh}
        onChange={change}
        onBlur={padStart('hh')}
        onWheel={(event: React.WheelEvent<HTMLInputElement>) => {
          event.currentTarget.blur()
        }}
      />
      <TextInput
        {...otherProps}
        id={`${id}-mm`}
        data-testid={`${otherProps['data-testid']}-mm-twelve`}
        ref={mm}
        error={Boolean(meta && meta.error)}
        isDisabled={props.disabled}
        touched={meta && meta.touched}
        focusInput={focusInput}
        type="number"
        placeholder={ignorePlaceHolder ? '' : 'mm'}
        min={0}
        max={59}
        value={state.mm}
        onChange={change}
        onBlur={padStart('mm')}
        onWheel={(event: React.WheelEvent<HTMLInputElement>) => {
          event.currentTarget.blur()
        }}
      />
      <Select
        {...props}
        id={`${id}-amPm`}
        error={Boolean(meta && meta.error)}
        touched={meta && meta.touched}
        focusInput={focusInput}
        placeholder={ignorePlaceHolder ? '' : 'mm'}
        options={[
          {
            label: 'AM',
            value: 'AM'
          },
          {
            label: 'PM',
            value: 'PM'
          }
        ]}
        value={state.amPm}
        onChange={(value: string) =>
          update({
            ...state,
            amPm: value as 'AM' | 'PM'
          })
        }
      />
    </Container>
  )
}

function TimeInput24(props: ITimeFieldProps) {
  const {
    id,
    meta,
    focusInput,
    notice,
    ignorePlaceHolder,
    onChange,
    ...otherProps
  } = props

  const [state, setState] = React.useState({
    hh: '',
    mm: ''
  })

  React.useEffect(() => {
    function getInitialState(time: string): TimeAs24Hours {
      const dateSegmentVals = time.split(':')
      return {
        hh: dateSegmentVals[0],
        mm: dateSegmentVals[1]
      }
    }

    const isValidTime = (time: string) => {
      const parts = time.split(':')

      if (parts.length !== 2) {
        return false
      }

      return isValidHours(parts[0], false) && isValidMinutes(parts[1])
    }

    if (props.value && isValidTime(props.value)) {
      setState(getInitialState(props.value))
    }
  }, [props.value])

  const hh = React.useRef<HTMLInputElement>(null)
  const mm = React.useRef<HTMLInputElement>(null)

  // Only user edits send a value, so a prefilled time stays when the field loads.
  // An incomplete time sends an empty value, so the form never keeps an old time.
  function update(next: TimeAs24Hours) {
    setState(next)
    onChange(
      isValidHours(next.hh, false) && isValidMinutes(next.mm)
        ? stringify24HourTime(next)
        : ''
    )
  }

  function change(event: React.ChangeEvent<HTMLInputElement>) {
    const val = event.target.value
    if (event.target.id.includes('hh')) {
      if (Number(val) < 0 || Number(val) > 23) return
      if (val.length === 2 && mm?.current !== null) {
        mm.current.focus()
      }
      update({ ...state, hh: val })
    } else if (event.target.id.includes('mm')) {
      if (Number(val) < 0 || Number(val) > 59 || val.length > 2) return
      update({ ...state, mm: val })
    }
  }

  function padStart(part: 'hh' | 'mm') {
    return (event: React.FocusEvent<HTMLInputElement>) => {
      const val = event.target.value
      // Do not fill in a time that the user did not enter.
      if (!val) {
        return
      }

      update({ ...state, [part]: val.padStart(2, '0') })
    }
  }

  return (
    <Container id={id}>
      <TextInput
        {...otherProps}
        id={`${id}-hh`}
        data-testid={`${otherProps['data-testid']}-hh-twentyfour`}
        ref={hh}
        error={Boolean(meta && meta.error)}
        isDisabled={props.disabled}
        touched={meta && meta.touched}
        focusInput={focusInput}
        type="number"
        placeholder={ignorePlaceHolder ? '' : 'hh'}
        min={0}
        max={23}
        value={state.hh}
        onChange={change}
        onBlur={padStart('hh')}
        onWheel={(event: React.WheelEvent<HTMLInputElement>) => {
          event.currentTarget.blur()
        }}
      />
      <TextInput
        {...otherProps}
        id={`${id}-mm`}
        data-testid={`${otherProps['data-testid']}-mm-twentyfour`}
        ref={mm}
        error={Boolean(meta && meta.error)}
        isDisabled={props.disabled}
        touched={meta && meta.touched}
        focusInput={focusInput}
        type="number"
        placeholder={ignorePlaceHolder ? '' : 'mm'}
        min={0}
        max={59}
        value={state.mm}
        onChange={change}
        onBlur={padStart('mm')}
        onWheel={(event: React.WheelEvent<HTMLInputElement>) => {
          event.currentTarget.blur()
        }}
      />
    </Container>
  )
}

export function TimeField(props: ITimeFieldProps) {
  return props.use12HourFormat ? (
    <TimeInput12 {...props} />
  ) : (
    <TimeInput24 {...props} />
  )
}
