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
import { buttonMessages } from '@client/i18n/messages'
import { integrationMessages } from '@client/i18n/messages/views/integrations'
import { messages as notificationMessages } from '@client/i18n/messages/views/notifications'
import { useOnlineStatus } from '@client/utils'
import { EMPTY_STRING } from '@client/utils/constants'
import { useUsers } from '@client/v2-events/hooks/useUsers'
import { getUsersFullName } from '@client/v2-events/utils'
import { z } from 'zod'
import {
  Alert,
  InputField,
  Link,
  List,
  Pill,
  Select,
  Spinner,
  Stack,
  TextInput,
  Toast,
  Dialog,
  ToggleMenu,
  Button,
  Content,
  Icon,
  Text,
  CopyButton
} from '@opencrvs/components'
import React, { useCallback, useState } from 'react'
import { FormattedMessage, useIntl } from 'react-intl'
import styled from 'styled-components'
import {
  useIntegrations,
  IntegrationItem,
  IntegrationDetails
} from './useIntegrations'

const PaddedAlert = styled(Alert)`
  margin-top: 16px;
`

const AlignedList = styled(List)`
  td,
  th {
    vertical-align: middle;
  }
`

const StyledSpinner = styled(Spinner)`
  margin: 10px 0;
`
const Field = styled.div`
  margin-top: 16px;
`

const ScopeList = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
`

const ScopeTag = styled.span`
  display: inline-block;
  padding: 2px 8px;
  border-radius: 12px;
  background-color: ${({ theme }) => theme.colors.grey100};
  color: ${({ theme }) => theme.colors.grey500};
  ${({ theme }) => theme.fonts.reg12};
`

const SystemRole = z.enum(['HEALTH', 'RECORD_SEARCH'])

/** Map raw scope strings to human-readable labels */
function scopeToLabel(scope: string): string {
  return scope
}

interface ToggleActivationState {
  integration: IntegrationItem | null
}

interface RevealKeysState {
  visible: boolean
  integration: IntegrationItem | null
  details: IntegrationDetails | null
  loading: boolean
}

interface DeleteConfirmState {
  integration: IntegrationItem | null
}

interface RefreshSecretState {
  integration: IntegrationItem | null
}

export function SystemList() {
  const intl = useIntl()
  const [showModal, setShowModal] = React.useState(false)
  const [newClientName, setNewClientName] = useState(EMPTY_STRING)
  const [newSystemType, setNewSystemType] = useState<string>(
    SystemRole.enum.HEALTH
  )

  const [toggleActivation, setToggleActivation] =
    useState<ToggleActivationState>({ integration: null })

  const [revealKeys, setRevealKeys] = useState<RevealKeysState>({
    visible: false,
    integration: null,
    details: null,
    loading: false
  })

  const [deleteConfirm, setDeleteConfirm] = useState<DeleteConfirmState>({
    integration: null
  })

  const [refreshSecretConfirm, setRefreshSecretConfirm] =
    useState<RefreshSecretState>({ integration: null })

  const [clientDetails, setClientDetails] = useState<IntegrationItem | null>(
    null
  )

  const [toastMessage, setToastMessage] = useState<{
    message: string
    type: 'success' | 'error'
  } | null>(null)

  const toggleModal = useCallback(() => {
    setShowModal((prev) => !prev)
  }, [])

  const {
    integrations,
    isLoading,
    createIntegration,
    createResult,
    isCreating,
    createError,
    resetCreate,
    deactivateIntegration,
    isDeactivating,
    activateIntegration,
    isActivating,
    deleteIntegration,
    isDeleting,
    getIntegration,
    refreshSecret,
    refreshSecretData,
    isRefreshingSecret,
    resetRefreshSecret
  } = useIntegrations()

  const { getUsers } = useUsers()
  const users = getUsers.getAllCached()
  const isOnline = useOnlineStatus()

  const isClientNameUsed = integrations.some(
    ({ name }) =>
      name.trim().toLowerCase() === newClientName.trim().toLowerCase()
  )

  const onChangeClientName = (event: React.ChangeEvent<HTMLInputElement>) => {
    setNewClientName(String(event.target.value))
  }

  const clearNewSystemDraft = () => {
    setNewClientName(EMPTY_STRING)
    setNewSystemType(SystemRole.enum.HEALTH)
  }

  const handleRegisterSystem = () => {
    const type = newSystemType
    if (type !== 'HEALTH' && type !== 'RECORD_SEARCH') {
      return
    }
    createIntegration({ name: newClientName, type })
  }

  const handleToggleActivation = async () => {
    const integration = toggleActivation.integration
    if (!integration) return
    try {
      if (integration.status === 'active') {
        await deactivateIntegration(integration.id)
        setToastMessage({
          message: intl.formatMessage(
            integrationMessages.deactivateClientStatus
          ),
          type: 'success'
        })
      } else {
        await activateIntegration(integration.id)
        setToastMessage({
          message: intl.formatMessage(integrationMessages.activateClientStatus),
          type: 'success'
        })
      }
    } catch {
      setToastMessage({
        message: intl.formatMessage(integrationMessages.error),
        type: 'error'
      })
    }
    setToggleActivation({ integration: null })
  }

  const handleDelete = async () => {
    const integration = deleteConfirm.integration
    if (!integration) return
    try {
      await deleteIntegration(integration.id)
      setToastMessage({
        message: intl.formatMessage(integrationMessages.deleteSystemMsg),
        type: 'success'
      })
    } catch {
      setToastMessage({
        message: intl.formatMessage(integrationMessages.error),
        type: 'error'
      })
    }
    setDeleteConfirm({ integration: null })
  }

  const handleRevealKeys = async (integration: IntegrationItem) => {
    setRevealKeys({
      visible: true,
      integration,
      details: null,
      loading: true
    })
    try {
      const details = await getIntegration(integration.id)
      setRevealKeys({
        visible: true,
        integration,
        details: details as IntegrationDetails,
        loading: false
      })
    } catch {
      setRevealKeys({
        visible: true,
        integration,
        details: null,
        loading: false
      })
    }
  }

  const handleRefreshSecret = async () => {
    const integration = refreshSecretConfirm.integration
    if (!integration) return
    try {
      await refreshSecret(integration.id)
    } catch {
      setToastMessage({
        message: intl.formatMessage(integrationMessages.error),
        type: 'error'
      })
      setRefreshSecretConfirm({ integration: null })
    }
  }

  const closeRefreshSecret = () => {
    setRefreshSecretConfirm({ integration: null })
    resetRefreshSecret()
  }

  const closeRevealKeys = () => {
    setRevealKeys({
      visible: false,
      integration: null,
      details: null,
      loading: false
    })
    resetRefreshSecret()
  }

  const getMenuItems = (integration: IntegrationItem) => {
    const menuItems: { handler: () => void; label: string }[] = [
      {
        handler: () => setClientDetails(integration),
        label: intl.formatMessage(integrationMessages.clientDetails)
      },
      {
        handler: () => handleRevealKeys(integration),
        label: intl.formatMessage(integrationMessages.revealKeys)
      }
    ]

    // The server rejects these actions for an integration that the country
    // configuration manages, so the menu does not show them
    if (integration.source === 'config') {
      return menuItems
    }

    menuItems.push(
      {
        handler: () => setRefreshSecretConfirm({ integration }),
        label: intl.formatMessage(integrationMessages.refreshSecret)
      },
      {
        handler: () => setToggleActivation({ integration }),
        label:
          integration.status === 'active'
            ? intl.formatMessage(integrationMessages.deactivate)
            : intl.formatMessage(integrationMessages.activate)
      },
      {
        handler: () => setDeleteConfirm({ integration }),
        label: intl.formatMessage(integrationMessages.delete)
      }
    )
    return menuItems
  }

  return (
    <>
      <Content
        title={intl.formatMessage(integrationMessages.pageTitle)}
        topActionButtons={[
          <Button
            key="create-client-button"
            type="secondary"
            id="createClientButton"
            onClick={() => setShowModal(true)}
          >
            <Icon name="Plus" />
            {intl.formatMessage(integrationMessages.createClient)}
          </Button>
        ]}
      >
        {intl.formatMessage(integrationMessages.pageIntroduction)}

        {isLoading && <Spinner id="system-list-spinner" size={24} />}

        <AlignedList>
          {integrations.map((integration: IntegrationItem) => {
            const user = users.find((user) => user.id === integration.createdBy)
            return (
              <List.Item
                key={integration.id}
                actions={
                  <>
                    {integration.status === 'active' ? (
                      <Pill
                        label={intl.formatMessage(integrationMessages.active)}
                        type="active"
                      />
                    ) : (
                      <Pill
                        label={intl.formatMessage(integrationMessages.inactive)}
                        type="inactive"
                      />
                    )}

                    <ToggleMenu
                      id={`toggleMenu-${integration.id}`}
                      menuItems={getMenuItems(integration)}
                      toggleButton={
                        <Icon
                          name="DotsThreeVertical"
                          color="primary"
                          size="large"
                        />
                      }
                    />
                  </>
                }
                label={integration.name}
                value={
                  <Text variant="reg14" element="p" color="grey500">
                    {user
                      ? intl.formatMessage(integrationMessages.createdOnBy, {
                          date: intl.formatDate(
                            new Date(integration.createdAt),
                            {
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric'
                            }
                          ),
                          user: getUsersFullName(user.name)
                        })
                      : intl.formatMessage(integrationMessages.createdOn, {
                          date: intl.formatDate(
                            new Date(integration.createdAt),
                            {
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric'
                            }
                          )
                        })}
                    {integration.source === 'config' && (
                      <>
                        <br />
                        {intl.formatMessage(
                          integrationMessages.managedByCountryConfig
                        )}
                      </>
                    )}
                  </Text>
                }
              />
            )
          })}
        </AlignedList>
      </Content>

      {/* Client Details Modal */}
      {clientDetails && (
        <Dialog
          title={intl.formatMessage(integrationMessages.clientDetails)}
          variant="large"
          width={512}
          onClose={() => setClientDetails(null)}
          actions={[
            <Button
              type="tertiary"
              key="close"
              id="closeClientDetails"
              onClick={() => setClientDetails(null)}
            >
              {intl.formatMessage(buttonMessages.cancel)}
            </Button>
          ]}
        >
          <Stack direction="column" alignItems="stretch" gap={16}>
            <Stack direction="column" alignItems="stretch" gap={4}>
              <Text variant="bold16" element="span">
                {intl.formatMessage(integrationMessages.clientName)}
              </Text>
              <Text variant="reg16" element="span">
                {clientDetails.name}
              </Text>
            </Stack>
            <Stack direction="column" alignItems="stretch" gap={8}>
              <Text variant="bold16" element="span">
                {intl.formatMessage(integrationMessages.scopes)}
              </Text>
              <ScopeList>
                {clientDetails.scopes.map((scope) => (
                  <ScopeTag key={scope}>{scopeToLabel(scope)}</ScopeTag>
                ))}
              </ScopeList>
            </Stack>
          </Stack>
        </Dialog>
      )}

      {/* Toggle Activation Modal */}
      {toggleActivation.integration && (
        <Dialog
          title={
            toggleActivation.integration.status === 'active'
              ? intl.formatMessage(integrationMessages.deactivateClient)
              : intl.formatMessage(integrationMessages.activateClient)
          }
          subtitle={toggleActivation.integration.name}
          actions={[
            <Button
              type="tertiary"
              id="cancel"
              key="cancel"
              onClick={() => setToggleActivation({ integration: null })}
            >
              {intl.formatMessage(buttonMessages.cancel)}
            </Button>,
            <Button
              type="primary"
              key="confirm"
              id="confirm"
              loading={isDeactivating || isActivating}
              onClick={handleToggleActivation}
            >
              {intl.formatMessage(buttonMessages.confirm)}
            </Button>
          ]}
          onClose={() => setToggleActivation({ integration: null })}
        >
          {toggleActivation.integration.status === 'active'
            ? intl.formatMessage(integrationMessages.deactivateClientText)
            : intl.formatMessage(integrationMessages.activateClientText)}
        </Dialog>
      )}

      {/* Delete Confirmation Modal */}
      {deleteConfirm.integration && (
        <Dialog
          title={intl.formatMessage(integrationMessages.delete)}
          subtitle={deleteConfirm.integration.name}
          actions={[
            <Button
              type="tertiary"
              id="cancelDelete"
              key="cancelDelete"
              onClick={() => setDeleteConfirm({ integration: null })}
            >
              {intl.formatMessage(buttonMessages.cancel)}
            </Button>,
            <Button
              type="primary"
              key="confirmDelete"
              id="confirmDelete"
              loading={isDeleting}
              onClick={handleDelete}
            >
              {intl.formatMessage(integrationMessages.delete)}
            </Button>
          ]}
          onClose={() => setDeleteConfirm({ integration: null })}
        >
          <FormattedMessage {...integrationMessages.deleteSystemText} />
        </Dialog>
      )}

      {refreshSecretConfirm.integration && (
        <Dialog
          variant="large"
          width={512}
          title={intl.formatMessage(integrationMessages.refreshSecret)}
          subtitle={refreshSecretConfirm.integration.name}
          actions={
            refreshSecretData
              ? []
              : [
                  <Button
                    type="tertiary"
                    id="cancelRefreshSecret"
                    key="cancelRefreshSecret"
                    onClick={closeRefreshSecret}
                  >
                    {intl.formatMessage(buttonMessages.cancel)}
                  </Button>,
                  <Button
                    type="primary"
                    id="confirmRefreshSecret"
                    key="confirmRefreshSecret"
                    loading={isRefreshingSecret}
                    onClick={handleRefreshSecret}
                  >
                    {intl.formatMessage(integrationMessages.refreshSecret)}
                  </Button>
                ]
          }
          onClose={closeRefreshSecret}
        >
          {refreshSecretData ? (
            <Stack direction="column" alignItems="stretch" gap={16}>
              <Text variant="reg16" element="p">
                {intl.formatMessage(
                  integrationMessages.refreshSecretSuccessText
                )}
              </Text>
              <Stack direction="column" alignItems="stretch" gap={8}>
                <Text variant="bold16" element="span">
                  {intl.formatMessage(integrationMessages.clientSecret)}
                </Text>
                <Stack justifyContent="space-between" alignItems="center">
                  <Text
                    variant="reg16"
                    element="span"
                    id="refreshedClientSecret"
                  >
                    {refreshSecretData.clientSecret}
                  </Text>
                  <CopyButton
                    copiedLabel={intl.formatMessage(buttonMessages.copied)}
                    copyLabel={intl.formatMessage(buttonMessages.copy)}
                    data={refreshSecretData.clientSecret}
                  />
                </Stack>
              </Stack>
            </Stack>
          ) : (
            <Stack direction="column" alignItems="stretch" gap={16}>
              <Text variant="reg16" element="p">
                {intl.formatMessage(integrationMessages.refreshSecretText)}
              </Text>
              <Alert type="error" customIcon={<Icon name="WarningCircle" />}>
                {intl.formatMessage(integrationMessages.refreshSecretWarning)}
              </Alert>
            </Stack>
          )}
        </Dialog>
      )}

      {/* Reveal Keys Modal */}
      <Dialog
        actions={[
          <Link key="cancel-link" onClick={closeRevealKeys}>
            {intl.formatMessage(buttonMessages.cancel)}
          </Link>
        ]}
        variant="large"
        width={512}
        isOpen={revealKeys.visible}
        onClose={closeRevealKeys}
        title={intl.formatMessage(integrationMessages.revealKeys)}
        subtitle={revealKeys.integration?.name ?? ''}
      >
        <Text variant="reg16" element="p" id="revealKeyId">
          {intl.formatMessage(integrationMessages.uniqueKeysDescription)}
        </Text>

        {revealKeys.loading ? (
          <Spinner id="revealKeysSpinner" size={24} />
        ) : (
          <Stack alignItems="stretch" direction="column" gap={16}>
            <Stack alignItems="stretch" direction="column" gap={8}>
              <Text variant="bold16" element="span">
                {intl.formatMessage(integrationMessages.clientId)}
              </Text>
              <Stack justifyContent="space-between" alignItems="center">
                <Text variant="reg16" element="span">
                  {revealKeys.integration?.id}
                </Text>
                <CopyButton
                  copiedLabel={intl.formatMessage(buttonMessages.copied)}
                  copyLabel={intl.formatMessage(buttonMessages.copy)}
                  data={revealKeys.integration?.id as string}
                />
              </Stack>
            </Stack>
            <Stack direction="column" alignItems="stretch" gap={8}>
              <Text variant="bold16" element="span">
                {intl.formatMessage(integrationMessages.clientSecret)}
              </Text>
              <Text variant="reg16" element="p" color="grey500">
                {intl.formatMessage(integrationMessages.clientSecretHiddenNote)}
              </Text>
            </Stack>
            <Stack direction="column" alignItems="stretch" gap={8}>
              <Text variant="bold16" element="span">
                {intl.formatMessage(integrationMessages.shaSecret)}
              </Text>
              <Stack justifyContent="space-between" alignItems="center">
                <Text variant="reg16" element="span">
                  {revealKeys.details?.shaSecret ?? '—'}
                </Text>
                {revealKeys.details?.shaSecret && (
                  <CopyButton
                    copiedLabel={intl.formatMessage(buttonMessages.copied)}
                    copyLabel={intl.formatMessage(buttonMessages.copy)}
                    data={revealKeys.details.shaSecret}
                  />
                )}
              </Stack>
            </Stack>
          </Stack>
        )}
      </Dialog>

      {/* Create Client Modal */}
      <Dialog
        actions={
          createResult
            ? []
            : [
                <Link
                  key="cancel"
                  onClick={() => {
                    toggleModal()
                    clearNewSystemDraft()
                    resetCreate()
                  }}
                >
                  {intl.formatMessage(buttonMessages.cancel)}
                </Link>,
                <Button
                  key="submit-client-form"
                  id="submitClientForm"
                  disabled={
                    !isOnline ||
                    !newSystemType ||
                    newClientName === EMPTY_STRING ||
                    isClientNameUsed ||
                    isCreating
                  }
                  onClick={() => {
                    handleRegisterSystem()
                  }}
                  type="primary"
                >
                  {intl.formatMessage(buttonMessages.create)}
                </Button>
              ]
        }
        variant="large"
        width={512}
        isOpen={showModal}
        onClose={() => {
          toggleModal()
          clearNewSystemDraft()
          resetCreate()
        }}
        title={
          createResult
            ? newClientName
            : intl.formatMessage(integrationMessages.createClient)
        }
        id="createClientModal"
      >
        <Text variant="reg16" element="p" id="uniqueKeyId">
          {!createResult && !isCreating
            ? intl.formatMessage(integrationMessages.newIntegrationDescription)
            : intl.formatMessage(integrationMessages.uniqueKeysDescription)}
        </Text>

        {!createResult && !isCreating && (
          <>
            <Field>
              <InputField
                id="name_of_client"
                touched={isClientNameUsed}
                error={
                  isClientNameUsed
                    ? intl.formatMessage(integrationMessages.nameAlreadyUsed)
                    : undefined
                }
                required={true}
                label={intl.formatMessage(integrationMessages.name)}
              >
                <TextInput
                  id="client_name"
                  type="text"
                  value={newClientName}
                  onChange={onChangeClientName}
                  error={isClientNameUsed}
                />
              </InputField>
            </Field>

            <Field>
              <InputField
                id="select-input"
                touched={false}
                label={intl.formatMessage(integrationMessages.type)}
              >
                <Select
                  onChange={(val) => {
                    setNewSystemType(val)
                  }}
                  value={newSystemType}
                  options={[
                    {
                      label: intl.formatMessage(
                        integrationMessages.integrationType,
                        {
                          type: SystemRole.enum.HEALTH
                        }
                      ),
                      value: SystemRole.enum.HEALTH
                    },
                    {
                      label: intl.formatMessage(
                        integrationMessages.integrationType,
                        { type: SystemRole.enum.RECORD_SEARCH }
                      ),
                      value: SystemRole.enum.RECORD_SEARCH
                    }
                  ]}
                  id={'permissions-selectors'}
                />
              </InputField>
            </Field>

            {newSystemType === SystemRole.enum.HEALTH && (
              <PaddedAlert type="info">
                {intl.formatMessage(
                  integrationMessages.healthnotificationAlertDescription
                )}
                <Link
                  onClick={() => {
                    window.open('https://documentation.opencrvs.org/', '_blank')
                  }}
                  font="bold16"
                >
                  documentation.opencrvs.org
                </Link>
              </PaddedAlert>
            )}

            {newSystemType === SystemRole.enum.RECORD_SEARCH && (
              <PaddedAlert type="info">
                {intl.formatMessage(
                  integrationMessages.recordSearchDescription
                )}
                {'\n'}
                <Link
                  onClick={() => {
                    window.open('https://documentation.opencrvs.org/', '_blank')
                  }}
                  font="bold16"
                >
                  documentation.opencrvs.org
                </Link>
              </PaddedAlert>
            )}

            {!isOnline && (
              <PaddedAlert type="warning">
                {intl.formatMessage(
                  notificationMessages.userFormFailForOffline
                )}
              </PaddedAlert>
            )}
          </>
        )}

        {!createResult && isCreating && (
          <>
            <Text variant="bold16" element="span">
              {intl.formatMessage(integrationMessages.clientId)}
              <StyledSpinner size={24} id="Spinner" />
            </Text>
            <Text variant="bold16" element="span">
              {intl.formatMessage(integrationMessages.clientSecret)}
              <StyledSpinner size={24} id="Spinner" />
            </Text>
            <Text variant="bold16" element="span">
              {intl.formatMessage(integrationMessages.shaSecret)}
              <StyledSpinner size={24} id="Spinner" />
            </Text>
          </>
        )}

        {createResult && (
          <Stack alignItems="stretch" direction="column" gap={16}>
            <Stack alignItems="stretch" direction="column" gap={4}>
              <Text variant="bold16" element="span">
                {intl.formatMessage(integrationMessages.clientId)}
              </Text>
              <Stack justifyContent="space-between" alignItems="center">
                <Text variant="reg16" element="span">
                  {createResult.clientId}
                </Text>
                <CopyButton
                  copiedLabel={intl.formatMessage(buttonMessages.copied)}
                  copyLabel={intl.formatMessage(buttonMessages.copy)}
                  data={createResult.clientId}
                />
              </Stack>
            </Stack>
            <Stack alignItems="stretch" direction="column" gap={4}>
              <Text variant="bold16" element="span">
                {intl.formatMessage(integrationMessages.clientSecret)}
              </Text>
              <Stack justifyContent="space-between" alignItems="center">
                <Text variant="reg16" element="span">
                  {createResult.clientSecret}
                </Text>
                <CopyButton
                  copiedLabel={intl.formatMessage(buttonMessages.copied)}
                  copyLabel={intl.formatMessage(buttonMessages.copy)}
                  data={createResult.clientSecret}
                />
              </Stack>
            </Stack>
            <Stack alignItems="stretch" direction="column" gap={4}>
              <Text variant="bold16" element="span">
                {intl.formatMessage(integrationMessages.shaSecret)}
              </Text>
              <Stack justifyContent="space-between" alignItems="center">
                <Text variant="reg16" element="span">
                  {createResult.shaSecret}
                </Text>
                <CopyButton
                  copiedLabel={intl.formatMessage(buttonMessages.copied)}
                  copyLabel={intl.formatMessage(buttonMessages.copy)}
                  data={createResult.shaSecret}
                />
              </Stack>
            </Stack>
          </Stack>
        )}
      </Dialog>

      {createError && (
        <Toast
          type="error"
          id="createErrorToast"
          onClose={() => {
            resetCreate()
          }}
        >
          {intl.formatMessage(integrationMessages.error)}
        </Toast>
      )}

      {toastMessage && (
        <Toast
          type={toastMessage.type === 'success' ? 'success' : 'error'}
          id="actionToast"
          onClose={() => setToastMessage(null)}
        >
          {toastMessage.message}
        </Toast>
      )}
    </>
  )
}
