/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Section, Text, Button } from 'npm:@react-email/components@0.0.22'
import { EmailLayout, DetailRow, tokens, base } from './_layout.tsx'
import type { TemplateEntry } from './registry.ts'

interface Props {
  fullName?: string
  email?: string
  requestedOrgName?: string
  message?: string
  reviewUrl?: string
}

const AccessRequestNewEmail = ({ fullName, email, requestedOrgName, message, reviewUrl }: Props) => (
  <EmailLayout preview={`New access request from ${fullName || email || 'someone'}`}>
    <Section style={base.body}>
      <Text style={base.h1}>New access request</Text>
      <Text style={base.text}>
        A new organization access request has been submitted and needs review.
      </Text>

      <Section style={{
        backgroundColor: tokens.cardRaised,
        border: `1px solid ${tokens.border}`,
        padding: '16px 20px',
        marginBottom: '20px',
      }}>
        {fullName && <DetailRow label="Name" value={fullName} />}
        {email && <DetailRow label="Email" value={email} />}
        {requestedOrgName && <DetailRow label="Organization" value={requestedOrgName} />}
      </Section>

      {message && (
        <Section style={{
          backgroundColor: tokens.cardRaised,
          border: `1px solid ${tokens.border}`,
          padding: '14px 18px',
          marginBottom: '16px',
        }}>
          <Text style={{ ...base.text, margin: 0, fontStyle: 'italic' }}>
            "{message}"
          </Text>
        </Section>
      )}

      {reviewUrl && (
        <Button style={base.button} href={reviewUrl}>
          Review request
        </Button>
      )}

      <Text style={{ ...base.text, fontSize: '12px', color: tokens.tertiary }}>
        You're receiving this because you're a platform administrator.
      </Text>
    </Section>
  </EmailLayout>
)

export const template = {
  component: AccessRequestNewEmail,
  subject: (data: Record<string, any>) =>
    `New access request from ${data.fullName || data.email || 'someone'}`,
  displayName: 'New access request (notification to platform owner)',
  previewData: {
    fullName: 'Jane Doe',
    email: 'jane@example.com',
    requestedOrgName: 'Acme VR',
    message: 'We are a VR arcade looking to manage our pods through Poetics.',
    reviewUrl: 'https://pods.poeticsvr.com/platform',
  },
} satisfies TemplateEntry
