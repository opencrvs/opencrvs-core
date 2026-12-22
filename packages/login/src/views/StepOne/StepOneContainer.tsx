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

import React from 'react'

import {
  getErrorCode,
  getSubmissionError,
  getsubmitting,
  selectApplicationName
} from '@login/login/selectors'
import { useDispatch, useSelector } from 'react-redux'
import { IntlShape, useIntl } from 'react-intl'
import { Field, Form } from 'react-final-form'
import {
  Box,
  InputField,
  PasswordInput,
  TextInput,
  Button,
  Toast,
  Text,
  Stack
} from '@opencrvs/components'
import { messages } from '@login/i18n/messages/views/stepOneForm'
import { stepOneFields } from '@login/views/StepOne/stepOneFields'
import { CountryLogo } from '@opencrvs/components/icons'
import {
  ERROR_CODE_FIELD_MISSING,
  ERROR_CODE_FORBIDDEN_CREDENTIALS,
  ERROR_CODE_INVALID_CREDENTIALS,
  ERROR_CODE_OFFICE_INACTIVE,
  ERROR_CODE_PHONE_NUMBER_VALIDATE,
  ERROR_CODE_RATE_LIMIT
} from '@login/utils/authUtils'
import { IAuthenticationData } from '@login/utils/authApi'
import * as actions from '@login/login/actions'
import { resetSubmissionError } from '@login/login/actions'
import { usePersistentCountryLogo } from '@login/common/LoginBackgroundWrapper'
import { Container, FormWrapper, LogoContainer } from '@login/views/Common'
import { Link, useNavigate } from 'react-router-dom'
import { FORGOTTEN_ITEM, STEP_TWO } from '@login/navigation/routes'
import { useSearchQuery } from '@login/i18n/utils'

const userNameField = stepOneFields.username
const passwordField = stepOneFields.password

const getErrorMessage = (intl: IntlShape, errorCode: number) => {
  switch (errorCode) {
    case ERROR_CODE_FIELD_MISSING:
      return intl.formatMessage(messages.fieldMissing)
    case ERROR_CODE_INVALID_CREDENTIALS:
      return intl.formatMessage(messages.submissionError)
    case ERROR_CODE_FORBIDDEN_CREDENTIALS:
      return intl.formatMessage(messages.forbiddenCredentialError)
    case ERROR_CODE_OFFICE_INACTIVE:
      return intl.formatMessage(messages.officeInactiveError)
    case ERROR_CODE_PHONE_NUMBER_VALIDATE:
      return intl.formatMessage(messages.phoneNumberFormat)
    case ERROR_CODE_RATE_LIMIT:
      return intl.formatMessage(messages.tooManyLoginAttemptError)
    default:
      return intl.formatMessage(messages.somethingWentWrong)
  }
}

const UserNameInput = () => {
  const intl = useIntl()

  return (
    <Field name={userNameField.name}>
      {({ meta, input, ...otherProps }) => (
        <InputField
          {...userNameField}
          {...otherProps}
          touched={Boolean(meta.touched)}
          label={intl.formatMessage(userNameField.label)}
          optionalLabel={intl.formatMessage(messages.optionalLabel)}
          hideAsterisk
        >
          <TextInput
            {...userNameField}
            {...input}
            touched={Boolean(meta.touched)}
            error={Boolean(meta.error)}
            type="text"
          />
        </InputField>
      )}
    </Field>
  )
}

const Password = () => {
  const intl = useIntl()

  return (
    <Field name={passwordField.name}>
      {({ meta, input, ...otherProps }) => (
        <InputField
          {...passwordField}
          {...otherProps}
          touched={Boolean(meta.touched)}
          label={intl.formatMessage(passwordField.label)}
          optionalLabel={intl.formatMessage(messages.optionalLabel)}
          hideAsterisk
        >
          <PasswordInput
            {...passwordField}
            {...input}
            touched={Boolean(meta.touched)}
            error={Boolean(meta.error)}
          />
        </InputField>
      )}
    </Field>
  )
}

const FORM_NAME = 'STEP_ONE'

export function StepOneContainer() {
  const submitting = useSelector(getsubmitting)
  const errorCode = useSelector(getErrorCode)
  const submissionError = useSelector(getSubmissionError)
  const intl = useIntl()
  const isOffline: boolean = navigator.onLine ? false : true

  const navigate = useNavigate()

  const toStepTwo = () => navigate(STEP_TWO)

  const dispatch = useDispatch()

  // The client adds `reason=password-changed` when it logs the user out after
  // a password change, and `reason=office-inactive` when the auth service
  // refuses to refresh the session because the office of the user is inactive.
  const logoutReason = useSearchQuery('reason')
  const [showPasswordChanged, setShowPasswordChanged] = React.useState(
    logoutReason === 'password-changed'
  )
  const [showOfficeInactive, setShowOfficeInactive] = React.useState(
    logoutReason === 'office-inactive'
  )

  const logo = usePersistentCountryLogo()
  const appName = useSelector(selectApplicationName)

  React.useEffect(() => {
    if (appName) document.title = appName
  }, [appName])
  return (
    <Container id="login-step-one-box">
      <Box id="Box">
        <LogoContainer>
          <CountryLogo size="small" src={logo} />
        </LogoContainer>
        <Form
          onSubmit={(values: IAuthenticationData) =>
            dispatch(actions.authenticate(values, toStepTwo))
          }
        >
          {({ handleSubmit }) => (
            <FormWrapper id={FORM_NAME} onSubmit={handleSubmit}>
              <Stack direction="column" alignItems="stretch" gap={24}>
                <Text element="h1" variant="h2" align="center">
                  {intl.formatMessage(messages.stepOneLoginText)}
                </Text>

                <Field name={userNameField.name} component={UserNameInput} />

                <Field name={passwordField.name} component={Password} />
                <Stack direction="column" gap={16}>
                  <Button
                    id="login-mobile-submit"
                    type="primary"
                    size="large"
                    fullWidth
                    loading={submitting}
                  >
                    {intl.formatMessage(messages.submit)}
                  </Button>
                  <Link
                    to={FORGOTTEN_ITEM}
                    id="login-forgot-password"
                    style={{
                      textDecoration: 'none',
                      display: 'flex',
                      justifyContent: 'center'
                    }}
                  >
                    <Button size="small" type="tertiary">
                      {intl.formatMessage(messages.forgotPassword)}
                    </Button>
                  </Link>
                </Stack>
              </Stack>
            </FormWrapper>
          )}
        </Form>
      </Box>

      {submissionError && errorCode ? (
        <Toast type="error" onClose={() => dispatch(resetSubmissionError())}>
          {getErrorMessage(intl, errorCode)}
        </Toast>
      ) : isOffline ? (
        <Toast type="error">{intl.formatMessage(messages.networkError)}</Toast>
      ) : showOfficeInactive ? (
        <Toast
          id="office-inactive-toast"
          type="error"
          onClose={() => setShowOfficeInactive(false)}
        >
          {intl.formatMessage(messages.officeInactiveError)}
        </Toast>
      ) : (
        showPasswordChanged && (
          <Toast
            id="password-changed-toast"
            type="success"
            onClose={() => setShowPasswordChanged(false)}
          >
            {intl.formatMessage(messages.passwordChanged)}
          </Toast>
        )
      )}
    </Container>
  )
}
