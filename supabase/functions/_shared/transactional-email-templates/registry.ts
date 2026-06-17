/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'

export interface TemplateEntry {
  component: React.ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  to?: string
  displayName?: string
  previewData?: Record<string, any>
}

import { template as teamInvite } from './team-invite.tsx'
import { template as accessRequestReceived } from './access-request-received.tsx'
import { template as accessRequestApproved } from './access-request-approved.tsx'
import { template as accessRequestRejected } from './access-request-rejected.tsx'
import { template as accessRequestNew } from './access-request-new.tsx'

export const TEMPLATES: Record<string, TemplateEntry> = {
  'team-invite': teamInvite,
  'access-request-received': accessRequestReceived,
  'access-request-approved': accessRequestApproved,
  'access-request-rejected': accessRequestRejected,
  'access-request-new': accessRequestNew,
}
