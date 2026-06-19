/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Section, Text, Button } from 'npm:@react-email/components@0.0.22'
import { EmailLayout, tokens, base } from './_layout.tsx'
import type { TemplateEntry } from './registry.ts'

interface Props {
  resetUrl?: string
  requestedAt?: string
}

const PasswordResetEmail = ({ resetUrl, requestedAt }: Props) => (
  <EmailLayout preview="Reset your Poetics password">
    <Section style={base.body}>
      <Text style={base.h1}>Reset your password</Text>
      <Text style={base.text}>
        Someone requested a password reset for your Poetics account. Click the button below to choose a new password.
      </Text>
      {resetUrl && (
        <Button style={base.button} href={resetUrl}>
          Reset password
        </Button>
      )}
      <Text style={base.text}>
        This link expires in 1 hour. If you didn't request this, you can safely ignore this email — your password won't change.
      </Text>
      {requestedAt && (
        <Text style={{ ...base.text, fontSize: '12px', color: tokens.tertiary }}>
          Requested {requestedAt}
        </Text>
      )}
    </Section>
  </EmailLayout>
)

export const template = {
  component: PasswordResetEmail,
  subject: 'Reset your Poetics password',
  displayName: 'Password reset',
  previewData: {
    resetUrl: 'https://pods.poeticsvr.com/reset-password?token=example',
    requestedAt: 'Jun 18, 2026 at 2:30 PM',
  },
} satisfies TemplateEntry
