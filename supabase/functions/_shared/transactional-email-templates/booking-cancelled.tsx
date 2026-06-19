/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Section, Text } from 'npm:@react-email/components@0.0.22'
import { EmailLayout, tokens, base } from './_layout.tsx'
import type { TemplateEntry } from './registry.ts'

interface Props {
  guestName?: string
  experience?: string
  eventName?: string
  eventDate?: string
  timeslot?: string
  reason?: string
}

function formatDate(date: string): string {
  try {
    return new Date(date + 'T00:00:00').toLocaleDateString('en-US', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    })
  } catch { return date }
}

const BookingCancelledEmail = ({ guestName, experience, eventName, eventDate, timeslot, reason }: Props) => (
  <EmailLayout preview={`Booking cancelled${experience ? ` — ${experience}` : ''}`}>
    <Section style={base.body}>
      <Text style={base.h1}>Booking cancelled</Text>
      <Text style={base.text}>
        {guestName ? `Hi ${guestName.split(' ')[0]}, your` : 'Your'} booking has been cancelled.
      </Text>

      <Section style={{
        backgroundColor: tokens.cardRaised,
        border: `1px solid ${tokens.border}`,
        padding: '16px 20px',
        marginBottom: '20px',
      }}>
        {eventName && (
          <Text style={{ ...base.text, margin: '0 0 4px' }}>
            <span style={{ color: tokens.tertiary, fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Event</span><br />
            <span style={{ color: tokens.foreground, fontWeight: '500' as const }}>{eventName}</span>
          </Text>
        )}
        {experience && (
          <Text style={{ ...base.text, margin: '0 0 4px' }}>
            <span style={{ color: tokens.tertiary, fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Experience</span><br />
            <span style={{ color: tokens.foreground, fontWeight: '500' as const }}>{experience}</span>
          </Text>
        )}
        {eventDate && (
          <Text style={{ ...base.text, margin: '0 0 4px' }}>
            <span style={{ color: tokens.tertiary, fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Date</span><br />
            <span style={{ color: tokens.foreground, fontWeight: '500' as const }}>{formatDate(eventDate)}</span>
          </Text>
        )}
        {timeslot && (
          <Text style={{ ...base.text, margin: 0 }}>
            <span style={{ color: tokens.tertiary, fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Time</span><br />
            <span style={{ color: tokens.foreground, fontWeight: '500' as const }}>{timeslot}</span>
          </Text>
        )}
      </Section>

      {reason && (
        <Text style={base.text}>
          Reason: {reason}
        </Text>
      )}

      <Text style={{ ...base.text, fontSize: '12px', color: tokens.tertiary }}>
        If you have questions, contact the venue or reply to this email.
      </Text>
    </Section>
  </EmailLayout>
)

export const template = {
  component: BookingCancelledEmail,
  subject: (data: Record<string, any>) =>
    `Booking cancelled${data.experience ? ` — ${data.experience}` : ''}`,
  displayName: 'Booking cancelled',
  previewData: {
    guestName: 'Alex Rivera',
    experience: 'Horizon VR',
    eventName: 'Friday Night VR',
    eventDate: '2026-06-20',
    timeslot: '18:00-18:30',
    reason: 'Event capacity changed',
  },
} satisfies TemplateEntry
