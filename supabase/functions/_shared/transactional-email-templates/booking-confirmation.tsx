/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import { Section, Text } from 'npm:@react-email/components@0.0.22'
import { EmailLayout, DetailRow, CodeDisplay, tokens, base } from './_layout.tsx'
import type { TemplateEntry } from './registry.ts'

interface Props {
  guestName?: string
  experience?: string
  eventName?: string
  eventDate?: string
  timeslot?: string
  bookingCode?: string
  bookingId?: string
  podCount?: number
}

function formatDate(date: string): string {
  try {
    return new Date(date + 'T00:00:00').toLocaleDateString('en-US', {
      weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
    })
  } catch { return date }
}

function formatTimeslot(ts: string): string {
  const [start, end] = ts.split('-')
  const fmt = (t: string) => {
    if (!t) return ''
    const [h, m] = t.split(':').map(Number)
    const ampm = h >= 12 ? 'PM' : 'AM'
    return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ampm}`
  }
  return `${fmt(start)} – ${fmt(end)}`
}

const BookingConfirmationEmail = ({ guestName, experience, eventName, eventDate, timeslot, bookingCode, bookingId }: Props) => (
  <EmailLayout preview={`Booking confirmed${experience ? ` — ${experience}` : ''}`}>
    <Section style={base.body}>
      <Text style={base.h1}>
        {guestName ? `Confirmed, ${guestName.split(' ')[0]}` : 'Booking confirmed'}
      </Text>
      <Text style={base.text}>
        Your experience has been booked. Here are the details:
      </Text>

      {/* Details card */}
      <Section style={{
        backgroundColor: tokens.cardRaised,
        border: `1px solid ${tokens.border}`,
        padding: '16px 20px',
        marginBottom: '20px',
      }}>
        {eventName && <DetailRow label="Event" value={eventName} />}
        {experience && <DetailRow label="Experience" value={experience} />}
        {eventDate && <DetailRow label="Date" value={formatDate(eventDate)} />}
        {timeslot && <DetailRow label="Time" value={formatTimeslot(timeslot)} />}
        {typeof podCount === 'number' && podCount > 0 && (
          <DetailRow label="Pods" value={`${podCount} pod${podCount > 1 ? 's' : ''}`} />
        )}
      </Section>

      {bookingCode && (
        <CodeDisplay code={bookingCode} label="Check-in code" />
      )}

      {bookingId && (
        <Text style={{ ...base.text, fontSize: '11px', color: tokens.tertiary, wordBreak: 'break-all' }}>
          Reference: {bookingId}
        </Text>
      )}

      <Text style={{ ...base.text, marginTop: '16px' }}>
        Show the 6-digit check-in code at the venue. Arrive a few minutes early — late arrivals may forfeit their slot.
      </Text>
    </Section>
  </EmailLayout>
)

export const template = {
  component: BookingConfirmationEmail,
  subject: (data: Record<string, any>) =>
    `Booking confirmed${data.experience ? ` — ${data.experience}` : ''}`,
  displayName: 'Booking confirmation',
  previewData: {
    guestName: 'Alex Rivera',
    experience: 'Horizon VR',
    eventName: 'Friday Night VR',
    eventDate: '2026-06-20',
    timeslot: '18:00-18:30',
    bookingCode: 'A7K2M9',
    bookingId: 'bk_abc123def456',
    podCount: 2,
  },
} satisfies TemplateEntry
