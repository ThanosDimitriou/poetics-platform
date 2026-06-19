/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Section, Text } from 'npm:@react-email/components@0.0.22'
import { EmailLayout, tokens, base } from './_layout.tsx'
import type { TemplateEntry } from './registry.ts'

interface Props {
  fullName?: string
  requestedOrgName?: string
}

const AccessRequestReceivedEmail = ({ fullName, requestedOrgName }: Props) => (
  <EmailLayout preview="We've received your access request">
    <Section style={base.body}>
      <Text style={base.h1}>
        {fullName ? `Thanks, ${fullName.split(' ')[0]}` : 'Request received'}
      </Text>
      <Text style={base.text}>
        We've received your request to access Poetics
        {requestedOrgName ? ` for ${requestedOrgName}` : ''}. Our team will review it and get back to you, usually within 1–2 business days.
      </Text>
      <Text style={base.text}>
        You'll receive another email once your request has been reviewed. No further action is needed from you right now.
      </Text>
      <Text style={{ ...base.text, fontSize: '12px', color: tokens.tertiary }}>
        If you didn't submit this request, you can safely ignore this email.
      </Text>
    </Section>
  </EmailLayout>
)

export const template = {
  component: AccessRequestReceivedEmail,
  subject: 'We received your access request',
  displayName: 'Access request received (confirmation to requester)',
  previewData: {
    fullName: 'Jane Doe',
    requestedOrgName: 'Acme VR',
  },
} satisfies TemplateEntry
