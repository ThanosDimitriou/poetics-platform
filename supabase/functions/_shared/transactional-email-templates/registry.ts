/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'

export interface TemplateEntry {
  component: React.ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  to?: string
  displayName?: string
  previewData?: Record<string, any>
}

// ── Auth ────────────────────────────────────────────────────
import { template as magicLink } from './magic-link.tsx'
import { template as passwordReset } from './password-reset.tsx'
import { template as welcome } from './welcome.tsx'

// ── Booking ─────────────────────────────────────────────────
import { template as bookingConfirmation } from './booking-confirmation.tsx'
import { template as bookingReminder } from './booking-reminder.tsx'
import { template as bookingCancelled } from './booking-cancelled.tsx'

// ── Team & Access ───────────────────────────────────────────
import { template as teamInvite } from './team-invite.tsx'
import { template as accessRequestReceived } from './access-request-received.tsx'
import { template as accessRequestApproved } from './access-request-approved.tsx'
import { template as accessRequestRejected } from './access-request-rejected.tsx'
import { template as accessRequestNew } from './access-request-new.tsx'

export const TEMPLATES: Record<string, TemplateEntry> = {
  // Auth
  'magic-link': magicLink,
  'password-reset': passwordReset,
  'welcome': welcome,

  // Booking
  'booking-confirmation': bookingConfirmation,
  'booking-reminder': bookingReminder,
  'booking-cancelled': bookingCancelled,

  // Team & Access
  'team-invite': teamInvite,
  'access-request-received': accessRequestReceived,
  'access-request-approved': accessRequestApproved,
  'access-request-rejected': accessRequestRejected,
  'access-request-new': accessRequestNew,
}
