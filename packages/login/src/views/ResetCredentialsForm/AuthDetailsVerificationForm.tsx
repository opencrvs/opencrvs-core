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
import { authApi } from '@login/utils/authApi'
import { emailAddressFormat, phoneNumberFormat } from '@login/utils/validate'
import {
  InputField,
  TextInput,
  Frame,
  Content,
  ContentSize,
  AppBar,
  Button,
  Icon,
  Toast
} from '@opencrvs/components'
import { isAxiosError, AxiosError } from 'axios'
import React, { useEffect, useState } from 'react'
import { injectIntl, WrappedComponentProps } from 'react-intl'
import styled from 'styled-components'
import { messages } from '@login/i18n/messages/views/resetCredentialsForm'
import { messages as stepOneMessages } from '@login/i18n/messages/views/stepOneForm'
import { convertToMSISDN } from '@login/utils/dataCleanse'
import { messages as validationMessages } from '@login/i18n/messages/validations'
import { constantsMessages } from '@login/i18n/messages/constants'
import { useLocation, useNavigate } from 'react-router-dom'
import * as routes from '@login/navigation/routes'

const Actions = styled.div`
  & > div {
    margin-bottom: 16px;
  }
`

const AuthDetailsVerificationComponent = ({ intl }: WrappedComponentProps) => {
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [touched, setTouched] = useState(false)
  const [error, setError] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [networkError, setNetworkError] = useState(false)
  const [notificationMethod] = useState(
    window.config.USER_NOTIFICATION_DELIVERY_METHOD
  )
  // <{ forgottenItem: FORGOTTEN_ITEMS }>
  const location = useLocation()
  const navigate = useNavigate()

  const [forgottenItem] = useState(() => {
    return (
      location.state?.forgottenItem || sessionStorage.getItem('forgottenItem')
    )
  })

  useEffect(() => {
    if (location.state?.forgottenItem) {
      sessionStorage.setItem('forgottenItem', location.state.forgottenItem)
    }
  }, [location.state?.forgottenItem])

  const handleMobileChange = (value: string) => {
    setPhone(value)
    setTouched(true)
    setError(phoneNumberFormat(value) ? true : false)
  }

  const handleEmailChange = (value: string) => {
    setEmail(value)
    setTouched(true)
    setError(emailAddressFormat(value) ? true : false)
  }

  const handleContinue = async (event: React.FormEvent) => {
    event.preventDefault()

    if (notificationMethod === 'sms' && (!phone || error)) {
      setError(true)
      setTouched(true)
      // Do not let callers know if an account with the provided phone
      // number does not exist
      setErrorMessage(intl.formatMessage(validationMessages.phoneNumberFormat))
      return
    }
    if (notificationMethod === 'email' && (!email || error)) {
      setError(true)
      setTouched(true)
      setErrorMessage(intl.formatMessage(validationMessages.emailAddressFormat))
      return
    }

    // /verifyUser answers 200 empty either way: no route, message or timing may
    // distinguish a known address from an unknown one. So every answer from the
    // server leads to the same page. Only a request that did not reach the
    // server shows an error.
    try {
      await authApi.verifyUser({
        mobile:
          notificationMethod === 'sms'
            ? convertToMSISDN(phone, window.config.COUNTRY)
            : undefined,
        email: notificationMethod === 'email' ? email : undefined,
        retrieveFlow: forgottenItem
      })
    } catch (err) {
      // If the request failed due to a network error, show a network error toast message
      // And return early to prevent navigation to the next page
      if (isAxiosError(err) && err.code === AxiosError.ERR_NETWORK) {
        setNetworkError(true)
        return
      }
    }

    navigate(routes.RECOVERY_LINK_SENT, { state: { forgottenItem } })
  }

  const validationError =
    error &&
    (notificationMethod === 'sms'
      ? phoneNumberFormat(phone)
      : emailAddressFormat(email))

  return (
    <>
      <Frame
        header={
          <AppBar
            desktopLeft={
              <Button
                aria-label="Go back"
                size="medium"
                type="icon"
                onClick={() => navigate(routes.FORGOTTEN_ITEM)}
              >
                <Icon name="ArrowLeft" />
              </Button>
            }
            mobileLeft={
              <Button
                aria-label="Go back"
                size="medium"
                type="icon"
                onClick={() => navigate(routes.FORGOTTEN_ITEM)}
              >
                <Icon name="ArrowLeft" />
              </Button>
            }
            mobileTitle={intl.formatMessage(
              messages.credentialsResetFormTitle,
              {
                forgottenItem
              }
            )}
            desktopTitle={intl.formatMessage(
              messages.credentialsResetFormTitle,
              {
                forgottenItem
              }
            )}
          />
        }
        skipToContentText={intl.formatMessage(
          constantsMessages.skipToMainContent
        )}
      >
        <form id="phone-or-email-verification-form" onSubmit={handleContinue}>
          <Content
            size={ContentSize.SMALL}
            title={
              notificationMethod === 'sms'
                ? intl.formatMessage(
                    messages.phoneNumberConfirmationFormBodyHeader
                  )
                : intl.formatMessage(
                    messages.emailAddressConfirmationFormBodyHeader
                  )
            }
            bottomActionButtons={[
              <Button
                key="1"
                id="continue"
                onClick={handleContinue}
                type="primary"
                size="large"
              >
                {intl.formatMessage(messages.continueButtonLabel)}
              </Button>
            ]}
            showTitleOnMobile
          >
            <Actions id="phone-or-email-verification">
              <InputField
                id="phone-or-email-for-notification"
                key="phoneOrEmailFieldInputContainer"
                label={
                  notificationMethod === 'sms'
                    ? intl.formatMessage(messages.phoneNumberFieldLabel)
                    : notificationMethod === 'email'
                      ? intl.formatMessage(messages.emailAddressFieldLabel)
                      : ''
                }
                touched={touched}
                error={
                  validationError
                    ? intl.formatMessage(
                        validationError.message,
                        validationError.props
                      )
                    : error
                      ? errorMessage
                      : ''
                }
                hideAsterisk={true}
              >
                {notificationMethod === 'sms' && (
                  <TextInput
                    id="phone-number-input"
                    type="tel"
                    key="phoneNumberInputField"
                    name="phoneNumberInput"
                    isSmallSized={true}
                    value={phone}
                    onChange={(e) => handleMobileChange(e.target.value)}
                    touched={touched}
                    error={error}
                  />
                )}
                {notificationMethod === 'email' && (
                  <TextInput
                    id="email-address-input"
                    key="emailAddressInputField"
                    name="emailAddressInput"
                    isSmallSized={true}
                    value={email}
                    onChange={(e) => handleEmailChange(e.target.value)}
                    touched={touched}
                    error={error}
                  />
                )}
              </InputField>
            </Actions>
          </Content>
        </form>
        {networkError && (
          <Toast type="error" onClose={() => setNetworkError(false)}>
            {intl.formatMessage(stepOneMessages.networkError)}
          </Toast>
        )}
      </Frame>
    </>
  )
}

export const AuthDetailsVerification = injectIntl(
  AuthDetailsVerificationComponent
)
