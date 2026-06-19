/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Section, Text } from 'npm:@react-email/components@0.0.22'
import { EmailLayout, CodeDisplay, tokens, base } from './_layout.tsx'
import type { TemplateEntry } from './registry.ts'

interface Props {
  code?: string
  requestedAt?: string
  ipAddress?: string
}

const MagicLinkEmail = ({ code, requestedAt, ipAddress }: Props) => (
  <EmailLayout preview="Your Poetics sign-in code">
    <Section style={base.body}>
      <Text style={base.h1}>Sign in to Poetics</Text>
      <Text style={base.text}>
        Use the code below to sign in. This code expires in 10 minutes and can only be used once.
      </Text>
      <CodeDisplay code={code || '••••••'} label="Verification code" />
      {requestedAt && (
        <Text style={{ ...base.text, fontSize: '12px', color: tokens.tertiary }}>
          Requested {requestedAt}{ipAddress ? ` from ${ipAddress}` : ''}. If this wasn't you, you can safely ignore this email.
        </Text>
      )}
    </Section>
  </EmailLayout>
)

export const template = {
  component: MagicLinkEmail,
  subject: 'Your Poetics sign-in code',
  displayName: 'Magic link / OTP sign-in',
  previewData: {
    code: '482917',
    requestedAt: 'Jun 18, 2026 at 2:30 PM',
    ipAddress: '192.168.1.1',
  },
} satisfies TemplateEntry
