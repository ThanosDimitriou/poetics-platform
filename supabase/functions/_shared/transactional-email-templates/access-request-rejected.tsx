import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Text, Hr,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Poetics Pods'

interface Props {
  fullName?: string
  reviewNotes?: string
}

const AccessRequestRejectedEmail = ({ fullName, reviewNotes }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Update on your {SITE_NAME} access request</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>
          {fullName ? `Hi ${fullName},` : 'Hi,'}
        </Heading>
        <Text style={text}>
          Thanks for your interest in {SITE_NAME}. After reviewing your request,
          we're unable to grant access at this time.
        </Text>
        {reviewNotes && (
          <Text style={text}>
            <strong>Note from our team:</strong><br />
            {reviewNotes}
          </Text>
        )}
        <Text style={text}>
          If you believe this was a mistake or your situation changes, feel free to
          reach out and we'll take another look.
        </Text>
        <Hr style={hr} />
        <Text style={footer}>— The {SITE_NAME} Team</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: AccessRequestRejectedEmail,
  subject: `Update on your ${SITE_NAME} access request`,
  displayName: 'Access request rejected',
  previewData: {
    fullName: 'Jane Doe',
    reviewNotes: 'We are not onboarding new organizations this quarter.',
  },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "'Inter', Arial, sans-serif" }
const container = { padding: '32px 28px' }
const h1 = { fontSize: '22px', fontWeight: '700' as const, color: '#000000', margin: '0 0 20px' }
const text = { fontSize: '14px', color: '#555555', lineHeight: '1.6', margin: '0 0 16px' }
const hr = { borderColor: '#e5e5e5', margin: '24px 0' }
const footer = { fontSize: '12px', color: '#999999', margin: '0 0 8px' }
