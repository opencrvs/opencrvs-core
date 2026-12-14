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
import {
  ActionStatus,
  ActionType,
  EventStatus,
  InherentFlags,
  defineWorkqueues,
  event,
  user
} from '@opencrvs/toolkit/events'
import { Event } from '@countryconfig/events/utils/types'
import { PlaceOfBirth } from '@countryconfig/events/birth/forms/pages/child'

// Example of a column that is used in the workqueue config

const DATE_OF_EVENT_COLUMN = {
  label: {
    id: 'workqueues.dateOfEvent',
    defaultMessage: 'Date of Event',
    description: 'Label for workqueue column: dateOfEvent'
  },
  value: event.field('dateOfEvent')
}

const createdInMyAdminArea = {
  createdAtLocation: {
    type: 'within',
    location: user('administrativeAreaId')
  }
} as const

const declaredInMyAdminArea = {
  ['legalStatuses.DECLARED.createdAtLocation']: {
    type: 'within',
    location: user('administrativeAreaId')
  }
} as const

const registeredInMyAdminArea = {
  ['legalStatuses.REGISTERED.createdAtLocation']: {
    type: 'within',
    location: user('administrativeAreaId')
  }
} as const

export const Workqueues = defineWorkqueues([
  {
    slug: 'assigned-to-you',
    icon: 'PushPin',
    name: {
      id: 'workqueues.assignedToYou.title',
      defaultMessage: 'Assigned to you',
      description: 'Title of assigned to you workqueue'
    },
    query: { assignedTo: { type: 'exact', term: user('id') } },
    action: { type: ActionType.READ }
  },
  {
    slug: 'recent',
    icon: 'Timer',
    name: {
      id: 'workqueues.recent.title',
      defaultMessage: 'Recent',
      description: 'Title of recent workqueue'
    },
    query: {
      updatedBy: { type: 'exact', term: user('id') },
      updatedAt: { type: 'timePeriod', term: 'last7Days' }
    },
    action: { type: ActionType.READ },
    emptyMessage: {
      id: 'workqueues.recent.emptyMessage',
      defaultMessage: 'No recent records',
      description: 'Empty message for recent workqueue'
    }
  },
  {
    slug: 'requires-completion',
    icon: 'FileDotted',
    name: {
      id: 'workqueues.notifications.title',
      defaultMessage: 'Notifications',
      description: 'Title of notifications workqueue'
    },
    query: {
      flags: {
        noneOf: [InherentFlags.REJECTED, 'attestation-required']
      },
      status: { type: 'exact', term: EventStatus.enum.NOTIFIED },
      updatedAtLocation: {
        type: 'within',
        location: user('administrativeAreaId')
      }
    },
    action: { type: ActionType.READ },
    emptyMessage: {
      id: 'workqueues.notifications.emptyMessage',
      defaultMessage: 'No notifications',
      description: 'Empty message for notifications workqueue'
    }
  },
  {
    slug: 'pending-validation',
    icon: 'Stamp',
    name: {
      id: 'workqueues.pendingValidation.title',
      defaultMessage: 'Pending validation',
      description: 'Title of pending validation workqueue'
    },
    query: {
      ...declaredInMyAdminArea,
      status: { type: 'exact', term: EventStatus.enum.DECLARED },
      flags: {
        noneOf: [
          InherentFlags.REJECTED,
          'validated',
          InherentFlags.POTENTIAL_DUPLICATE
        ]
      }
    },
    action: { type: ActionType.READ }
  },

  {
    slug: 'potential-duplicate',
    icon: 'Files',
    name: {
      id: 'workqueues.potentialDuplicate.title',
      defaultMessage: 'Potential duplicate',
      description: 'Title of potential duplicate workqueue'
    },
    query: {
      ...declaredInMyAdminArea,
      status: {
        type: 'anyOf',
        terms: [EventStatus.enum.NOTIFIED, EventStatus.enum.DECLARED]
      },
      flags: { anyOf: [InherentFlags.POTENTIAL_DUPLICATE] }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'pending-updates',
    icon: 'FileX',
    name: {
      id: 'workqueues.pendingUpdates.title',
      defaultMessage: 'Pending updates',
      description: 'Title of pending updates workqueue'
    },
    query: {
      ...createdInMyAdminArea,
      status: {
        type: 'anyOf',
        terms: [EventStatus.enum.NOTIFIED, EventStatus.enum.DECLARED]
      },
      flags: { anyOf: [InherentFlags.REJECTED] }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'pending-attestation',
    icon: 'Handshake',
    name: {
      id: 'workqueues.pendingAttestation.title',
      defaultMessage: 'Pending attestation',
      description: 'Title of pending attestation workqueue'
    },
    query: {
      ...createdInMyAdminArea,
      status: {
        type: 'anyOf',
        terms: [EventStatus.enum.NOTIFIED, EventStatus.enum.DECLARED]
      },
      flags: { anyOf: ['attestation-required'] }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'pending-approval',
    icon: 'Stamp',
    name: {
      id: 'workqueues.requiresApproval.title',
      defaultMessage: 'Pending approval',
      description: 'Title of Pending approval workqueue'
    },
    query: {
      ...declaredInMyAdminArea,
      status: { type: 'exact', term: EventStatus.enum.DECLARED },
      flags: {
        allOf: ['validated', 'approval-required-for-late-registration'],
        noneOf: [InherentFlags.POTENTIAL_DUPLICATE]
      }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'pending-registration',
    icon: 'PenNib',
    name: {
      id: 'workqueues.pendingRegistration.title',
      defaultMessage: 'Pending registration',
      description: 'Title of pending registration workqueue'
    },
    query: {
      ...declaredInMyAdminArea,
      status: { type: 'exact', term: EventStatus.enum.DECLARED },
      flags: {
        anyOf: ['validated'],
        noneOf: [
          'approval-required-for-late-registration',
          InherentFlags.POTENTIAL_DUPLICATE
        ]
      }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'registration-registrar-general',
    icon: 'PenNib',
    name: {
      id: 'workqueues.pendingRegistration.title',
      defaultMessage: 'Pending registration',
      description: 'Title of pending registration workqueue'
    },
    query: {
      status: { type: 'exact', term: EventStatus.enum.DECLARED },
      flags: { noneOf: [InherentFlags.POTENTIAL_DUPLICATE] },
      'legalStatuses.DECLARED.createdByRole': {
        type: 'anyOf',
        terms: ['EMBASSY_OFFICIAL']
      }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'escalated',
    icon: 'FileArrowUp',
    name: {
      id: 'workqueues.escalated.title',
      defaultMessage: 'Escalated',
      description: 'Title of escalated workqueue'
    },
    query: {
      ...createdInMyAdminArea,
      status: {
        type: 'noneOf',
        terms: [EventStatus.enum.REVOKED, EventStatus.enum.ARCHIVED]
      },
      flags: {
        anyOf: [
          'escalated-to-registrar-general',
          'escalated-to-provincial-registrar'
        ]
      }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'pending-feedback-registrar-general',
    icon: 'ChatText',
    name: {
      id: 'workqueues.pendingFeedback.title',
      defaultMessage: 'Pending feedback',
      description: 'Title of pending feedback workqueue'
    },
    query: {
      status: {
        type: 'noneOf',
        terms: [EventStatus.enum.REVOKED, EventStatus.enum.ARCHIVED]
      },
      flags: { anyOf: ['escalated-to-registrar-general'] }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'pending-feedback-provincinal-registrar',
    icon: 'ChatText',
    name: {
      id: 'workqueues.pendingFeedback.title',
      defaultMessage: 'Pending feedback',
      description: 'Title of pending feedback workqueue'
    },
    query: {
      status: {
        type: 'noneOf',
        terms: [EventStatus.enum.REVOKED, EventStatus.enum.ARCHIVED]
      },
      flags: { anyOf: ['escalated-to-provincial-registrar'] }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'in-external-validation',
    icon: 'FileText',
    name: {
      id: 'workqueues.inExternalValidation.title',
      defaultMessage: 'Pending external validation',
      description: 'Title of pending external validation workqueue'
    },
    query: {
      flags: {
        anyOf: [
          `${ActionType.REGISTER}:${ActionStatus.Requested}`.toLowerCase()
        ]
      },
      updatedAtLocation: {
        type: 'within',
        location: user('administrativeAreaId')
      }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'pending-certification',
    icon: 'Printer',
    name: {
      id: 'workqueues.pendingCertification.title',
      defaultMessage: 'Pending certification',
      description: 'Title of pending certification workqueue'
    },
    query: {
      ...registeredInMyAdminArea,
      // Records revoked with the custom action are still REGISTERED, so the 'revoked' flag filter stays
      status: { type: 'exact', term: EventStatus.enum.REGISTERED },
      flags: {
        anyOf: ['pending-first-certificate-issuance'],
        noneOf: ['revoked', InherentFlags.CORRECTION_REQUESTED]
      }
    },
    action: { type: ActionType.PRINT_CERTIFICATE },
    emptyMessage: {
      id: 'workqueues.pendingCertification.emptyMessage',
      defaultMessage: 'No pending certification records',
      description: 'Empty message for pending certification workqueue'
    }
  },
  {
    slug: 'pending-issuance',
    icon: 'Handshake',
    name: {
      id: 'workqueues.pendingIssuance.title',
      defaultMessage: 'Pending issuance',
      description: 'Title of pending issuance workqueue'
    },
    query: {
      ...registeredInMyAdminArea,
      // Records revoked with the custom action are still REGISTERED, so the 'revoked' flag filter stays
      status: { type: 'exact', term: EventStatus.enum.REGISTERED },
      flags: {
        anyOf: ['certified-copy-printed-in-advance-of-issuance'],
        noneOf: ['revoked', InherentFlags.CORRECTION_REQUESTED]
      }
    },
    action: { type: ActionType.READ },
    emptyMessage: {
      id: 'workqueues.pendingCertification.emptyMessage',
      defaultMessage: 'No pending certification records',
      description: 'Empty message for pending certification workqueue'
    }
  },
  {
    slug: 'correction-requested',
    icon: 'FilePlus',
    name: {
      id: 'workqueues.correctionRequested.title',
      defaultMessage: 'Pending corrections',
      description: 'Title of correction requested workqueue'
    },
    query: {
      ...registeredInMyAdminArea,
      // Records revoked with the custom action are still REGISTERED, so the 'revoked' flag filter stays
      status: { type: 'exact', term: EventStatus.enum.REGISTERED },
      flags: {
        anyOf: [InherentFlags.CORRECTION_REQUESTED],
        noneOf: ['revoked']
      }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'revoked',
    icon: 'FileX',
    name: {
      id: 'workqueues.revoked.title',
      defaultMessage: 'Revoked',
      description: 'Title of revoked workqueue'
    },
    query: {
      ...registeredInMyAdminArea,
      status: { type: 'exact', term: EventStatus.enum.REVOKED }
    },
    action: { type: ActionType.READ }
  },
  {
    slug: 'home-births',
    icon: 'FileText',
    name: {
      id: 'workqueues.homeBirths.title',
      defaultMessage: 'Home births',
      description: 'Title of the workqueue of births at a private home'
    },
    query: {
      ...declaredInMyAdminArea,
      eventType: Event.Birth,
      data: {
        'child.placeOfBirth': { type: 'exact', term: PlaceOfBirth.PRIVATE_HOME }
      }
    },
    action: { type: ActionType.READ }
  }
])
