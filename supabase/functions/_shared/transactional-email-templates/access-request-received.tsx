import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Text, Hr,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Poetics Pods'

interface Props {
  fullName?: string
  requestedOrgName?: string
}

const AccessRequestReceivedEmail = ({ fullName, requestedOrgName }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>We received your request to access {SITE_NAME}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>Thanks{fullName ? `, ${fullName}` : ''} — we got your request</Heading>
        <Text style={text}>
          Your request to access {SITE_NAME}
          {requestedOrgName ? ` for ${requestedOrgName}` : ''} has been received.
        </Text>
        <Text style={text}>
          Our team will review it shortly. You'll receive another email as soon as
          we have an update.
        </Text>
        <Hr style={hr} />
        <Text style={footer}>— The {SITE_NAME} Team</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: AccessRequestReceivedEmail,
  subject: `We received your access request to ${SITE_NAME}`,
  displayName: 'Access request received',
  previewData: {
    fullName: 'Jane Doe',
    requestedOrgName: 'Acme VR',
  },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 28px' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#000000', margin: '0 0 20px' }
const text = { fontSize: '14px', color: '#555555', lineHeight: '1.6', margin: '0 0 16px' }
const hr = { borderColor: '#e5e5e5', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999999', margin: '0 0 8px' }
