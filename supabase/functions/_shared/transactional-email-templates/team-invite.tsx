import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Text, Button, Hr,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = "Poetics Pods"

interface TeamInviteProps {
  role?: string
  inviterName?: string
  organizationName?: string
  signupUrl?: string
}

const TeamInviteEmail = ({ role, inviterName, organizationName, signupUrl }: TeamInviteProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>You've been invited to join {organizationName || SITE_NAME}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>
          You're invited to {organizationName || SITE_NAME}
        </Heading>
        <Text style={text}>
          {inviterName ? `${inviterName} has` : 'You have been'} invited you to join
          {organizationName ? ` ${organizationName}` : ''} as
          {role ? ` ${role}` : ' a team member'}.
        </Text>
        <Text style={text}>
          Get started by creating your account using the link below. Your role and access
          will be configured automatically once you sign up with this email address.
        </Text>
        {signupUrl && (
          <Button style={button} href={signupUrl}>
            Create Your Account
          </Button>
        )}
        <Hr style={hr} />
        <Text style={footer}>
          If you weren't expecting this invitation, you can safely ignore this email.
        </Text>
        <Text style={footer}>— The {SITE_NAME} Team</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: TeamInviteEmail,
  subject: (data: Record<string, any>) =>
    `You're invited to join ${data.organizationName || SITE_NAME}`,
  displayName: 'Team member invitation',
  previewData: {
    role: 'Admin',
    inviterName: 'Thanos',
    organizationName: 'Poetics',
    signupUrl: 'https://pods.poeticsvr.com',
  },
} satisfies TemplateEntry

// Brand: Poetics — Gold #C4A265, Black, Inter font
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
