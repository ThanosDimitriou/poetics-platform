/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Section, Text } from 'npm:@react-email/components@0.0.22'
import { EmailLayout, tokens, base } from './_layout.tsx'
import type { TemplateEntry } from './registry.ts'

interface Props {
  fullName?: string
  reviewNotes?: string
}

const AccessRequestRejectedEmail = ({ fullName, reviewNotes }: Props) => (
  <EmailLayout preview="Update on your Poetics access request">
    <Section style={base.body}>
      <Text style={base.h1}>Access request update</Text>
      <Text style={base.text}>
        {fullName ? `Hi ${fullName.split(' ')[0]}, ` : ''}
        Your request to access Poetics couldn't be approved at this time.
      </Text>
      {reviewNotes && (
        <Section style={{
          backgroundColor: tokens.cardRaised,
          border: `1px solid ${tokens.border}`,
          padding: '14px 18px',
          marginBottom: '16px',
        }}>
          <Text style={{ ...base.text, margin: 0, fontStyle: 'italic' }}>
            "{reviewNotes}"
          </Text>
        </Section>
      )}
      <Text style={{ ...base.text, fontSize: '12px', color: tokens.tertiary }}>
        If you believe this was a mistake, contact the organization administrator or reply to this email.
      </Text>
    </Section>
  </EmailLayout>
)

export const template = {
  component: AccessRequestRejectedEmail,
  subject: 'Update on your Poetics access request',
  displayName: 'Access request rejected',
  previewData: {
    fullName: 'Jane Doe',
    reviewNotes: 'We are currently at capacity for station managers. Please try again next season.',
  },
} satisfies TemplateEntry
