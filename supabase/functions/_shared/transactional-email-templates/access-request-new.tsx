import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Text, Hr,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Poetics Pods'

interface Props {
  fullName?: string
  email?: string
  requestedOrgName?: string
  message?: string
  reviewUrl?: string
}

const AccessRequestNewEmail = ({ fullName, email, requestedOrgName, message, reviewUrl }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>New access request from {fullName || email || 'a visitor'}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>New access request</Heading>
        <Text style={text}>
          A new request to access {SITE_NAME} just came in.
        </Text>
        <Text style={detail}>
          <strong>Name:</strong> {fullName || '—'}<br />
          <strong>Email:</strong> {email || '—'}<br />
          <strong>Requested organization:</strong> {requestedOrgName || '—'}
        </Text>
        {message && (
          <Text style={text}>
            <strong>Message:</strong><br />
            {message}
          </Text>
        )}
        {reviewUrl && (
          <Text style={text}>
            Review this request in the platform dashboard:<br />
            <a href={reviewUrl} style={link}>{reviewUrl}</a>
          </Text>
        )}
        <Hr style={hr} />
        <Text style={footer}>— {SITE_NAME} platform notifications</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: AccessRequestNewEmail,
  subject: (data: Record<string, any>) =>
    `New access request: ${data.fullName || data.email || 'visitor'}`,
  displayName: 'New access request (platform)',
  previewData: {
    fullName: 'Jane Doe',
    email: 'jane@example.com',
    requestedOrgName: 'Acme VR',
    message: 'We run a VR arcade in Berlin and would like to try Poetics.',
    reviewUrl: 'https://pods.poeticsvr.com/platform',
  },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 28px' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#000000', margin: '0 0 20px' }
const text = { fontSize: '14px', color: '#555555', lineHeight: '1.6', margin: '0 0 16px' }
const detail = { fontSize: '14px', color: '#222222', lineHeight: '1.6', margin: '0 0 16px' }
const link = { color: '#C4A265', textDecoration: 'underline' }
const hr = { borderColor: '#e5e5e5', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999999', margin: '0 0 8px' }
