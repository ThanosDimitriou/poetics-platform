/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Section, Text, Button } from 'npm:@react-email/components@0.0.22'
import { EmailLayout, tokens, base } from './_layout.tsx'
import type { TemplateEntry } from './registry.ts'

interface Props {
  displayName?: string
  organizationName?: string
  role?: string
  dashboardUrl?: string
}

const WelcomeEmail = ({ displayName, organizationName, role, dashboardUrl }: Props) => (
  <EmailLayout preview={`Welcome to Poetics${organizationName ? ` — ${organizationName}` : ''}`}>
    <Section style={base.body}>
      <Text style={base.h1}>
        {displayName ? `Welcome, ${displayName}` : 'Welcome to Poetics'}
      </Text>
      <Text style={base.text}>
        Your account is ready. You've been added{organizationName ? ` to ${organizationName}` : ''}
        {role ? ` as ${role}` : ''}.
      </Text>
      <Text style={base.text}>
        From the dashboard you can manage VR experiences, monitor pods, handle bookings, and more.
      </Text>
      {dashboardUrl && (
        <Button style={base.button} href={dashboardUrl}>
          Open dashboard
        </Button>
      )}
      <Text style={{ ...base.text, fontSize: '12px', color: tokens.tertiary }}>
        If you have any questions, reach out to your organization admin or contact us at hello@poeticsvr.com.
      </Text>
    </Section>
  </EmailLayout>
)

export const template = {
  component: WelcomeEmail,
  subject: (data: Record<string, any>) =>
    `Welcome to Poetics${data.organizationName ? ` — ${data.organizationName}` : ''}`,
  displayName: 'Welcome / account created',
  previewData: {
    displayName: 'Alex',
    organizationName: 'Acme VR',
    role: 'Station Manager',
    dashboardUrl: 'https://pods.poeticsvr.com/app',
  },
} satisfies TemplateEntry
