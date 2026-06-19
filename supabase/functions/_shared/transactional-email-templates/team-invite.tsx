/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Section, Text, Button } from 'npm:@react-email/components@0.0.22'
import { EmailLayout, tokens, base } from './_layout.tsx'
import type { TemplateEntry } from './registry.ts'

interface TeamInviteProps {
  role?: string
  inviterName?: string
  organizationName?: string
  signupUrl?: string
}

const TeamInviteEmail = ({ role, inviterName, organizationName, signupUrl }: TeamInviteProps) => (
  <EmailLayout preview={`You've been invited to join ${organizationName || 'Poetics'}`}>
    <Section style={base.body}>
      <Text style={base.h1}>
        You're invited{organizationName ? ` to ${organizationName}` : ''}
      </Text>
      <Text style={base.text}>
        {inviterName ? `${inviterName} has` : 'You have been'} invited you to join
        {organizationName ? ` ${organizationName}` : ' Poetics'}
        {role ? ` as ${role}` : ' as a team member'}.
      </Text>
      <Text style={base.text}>
        Create your account using the link below. Your role and access will be configured automatically once you sign up with this email address.
      </Text>
      {signupUrl && (
        <Button style={base.button} href={signupUrl}>
          Accept invitation
        </Button>
      )}
      <Text style={{ ...base.text, fontSize: '12px', color: tokens.tertiary }}>
        This invitation is single-use and expires in 14 days. If you weren't expecting this, you can safely ignore it.
      </Text>
    </Section>
  </EmailLayout>
)

export const template = {
  component: TeamInviteEmail,
  subject: (data: Record<string, any>) =>
    `You're invited to join ${data.organizationName || 'Poetics'}`,
  displayName: 'Team member invitation',
  previewData: {
    role: 'Admin',
    inviterName: 'Thanos',
    organizationName: 'Acme VR',
    signupUrl: 'https://pods.poeticsvr.com/invite/example',
  },
} satisfies TemplateEntry
