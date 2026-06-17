import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Text, Button, Hr,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Poetics Pods'

interface Props {
  fullName?: string
  organizationName?: string
  inviteUrl?: string
}

const AccessRequestApprovedEmail = ({ fullName, organizationName, inviteUrl }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your access to {organizationName || SITE_NAME} has been approved</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>
          {fullName ? `${fullName}, you're in!` : "You're in!"}
        </Heading>
        <Text style={text}>
          Your request to access {SITE_NAME} has been approved
          {organizationName ? ` for ${organizationName}` : ''}.
        </Text>
        <Text style={text}>
          Use the link below to finish setting up your account. The link is single-use
          and expires in 14 days.
        </Text>
        {inviteUrl && (
          <Button style={button} href={inviteUrl}>
            Accept invitation
          </Button>
        )}
        <Hr style={hr} />
        <Text style={footer}>
          If you weren't expecting this, you can safely ignore this email.
        </Text>
        <Text style={footer}>— The {SITE_NAME} Team</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: AccessRequestApprovedEmail,
  subject: (data: Record<string, any>) =>
    `Your access to ${data.organizationName || SITE_NAME} is approved`,
  displayName: 'Access request approved',
  previewData: {
    fullName: 'Jane Doe',
    organizationName: 'Acme VR',
    inviteUrl: 'https://pods.poeticsvr.com/invite/example-token',
  },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 28px' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#000000', margin: '0 0 20px' }
const text = { fontSize: '14px', color: '#555555', lineHeight: '1.6', margin: '0 0 16px' }
const button = {
  backgroundColor: '#C4A265',
  color: '#ffffff',
  borderRadius: '8px',
  padding: '12px 24px',
  fontSize: '14px',
  fontWeight: '600' as const,
  textDecoration: 'none',
  display: 'inline-block' as const,
  margin: '8px 0 24px',
}
const hr = { borderColor: '#e5e5e5', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999999', margin: '0 0 8px' }
