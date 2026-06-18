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
  venueName?: string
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

const BookingReminderEmail = ({ guestName, experience, eventName, eventDate, timeslot, bookingCode, venueName }: Props) => (
  <EmailLayout preview={`Reminder: your VR experience${eventDate ? ` on ${formatDate(eventDate).split(',')[0]}` : ''}`}>
    <Section style={base.body}>
      <Text style={base.h1}>
        {guestName ? `See you soon, ${guestName.split(' ')[0]}` : 'Your experience is coming up'}
      </Text>
      <Text style={base.text}>
        This is a reminder about your upcoming VR experience.
      </Text>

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
        {venueName && <DetailRow label="Venue" value={venueName} />}
      </Section>

      {bookingCode && <CodeDisplay code={bookingCode} label="Check-in code" />}

      <Text style={base.text}>
        Please arrive 5–10 minutes before your slot. Late arrivals may result in a shorter experience or forfeited slot.
      </Text>
      <Text style={{ ...base.text, fontSize: '12px', color: tokens.tertiary }}>
        Need to cancel or reschedule? Contact the venue directly.
      </Text>
    </Section>
  </EmailLayout>
)

export const template = {
  component: BookingReminderEmail,
  subject: (data: Record<string, any>) => {
    const dateStr = data.eventDate
      ? ` — ${new Date(data.eventDate + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`
      : ''
    return `Reminder: Your VR experience${dateStr}`
  },
  displayName: 'Booking reminder',
  previewData: {
    guestName: 'Alex Rivera',
    experience: 'Horizon VR',
    eventName: 'Friday Night VR',
    eventDate: '2026-06-20',
    timeslot: '18:00-18:30',
    bookingCode: 'A7K2M9',
    venueName: 'Downtown VR Lounge',
  },
} satisfies TemplateEntry
