/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Text, Button, Hr,
  Section, Img, Link,
} from 'npm:@react-email/components@0.0.22'

// ── Poetics Design System (dark-first) ──────────────────────
// Tokens from docs/poetics-design-system.md, inlined for email client compat.

const tokens = {
  // Surfaces
  background: '#09090C',
  card: '#0E0E12',
  cardRaised: '#141418',
  // Text
  foreground: '#F0F0EE',
  mutedForeground: 'rgba(240, 240, 238, 0.65)',
  tertiary: 'rgba(240, 240, 238, 0.28)',
  // Accent
  accent: '#6EA8FE',
  accentForeground: '#09090C',
  // Semantic
  destructive: '#E5484D',
  warning: '#F0B34B',
  success: '#4CAF50',
  // Borders
  border: 'rgba(255, 255, 255, 0.07)',
  borderEmphasis: 'rgba(255, 255, 255, 0.11)',
} as const

const fontFamily = "'Figtree', 'Helvetica Neue', Arial, sans-serif"

// Base styles shared across all Poetics emails
export const base = {
  main: {
    backgroundColor: tokens.background,
    fontFamily,
    WebkitFontSmoothing: 'antialiased' as const,
    padding: '48px 16px',
  },
  card: {
    maxWidth: '480px',
    margin: '0 auto',
    backgroundColor: tokens.card,
    border: `1px solid ${tokens.border}`,
  },
  logoRow: {
    padding: '32px 32px 0',
    textAlign: 'center' as const,
  },
  logo: {
    width: '140px',
    height: 'auto',
    margin: '0 auto',
  },
  body: {
    padding: '28px 32px 0',
  },
  h1: {
    fontSize: '24px',
    fontWeight: '500' as const,
    letterSpacing: '-0.02em',
    lineHeight: '1.15',
    color: tokens.foreground,
    margin: '0 0 18px',
  },
  text: {
    fontSize: '14px',
    fontWeight: '300' as const,
    color: tokens.mutedForeground,
    lineHeight: '1.6',
    margin: '0 0 14px',
  },
  button: {
    backgroundColor: tokens.accent,
    color: tokens.accentForeground,
    borderRadius: '12px',
    padding: '12px 28px',
    fontSize: '13px',
    fontWeight: '500' as const,
    textDecoration: 'none',
    display: 'inline-block' as const,
    margin: '8px 0 20px',
  },
  hr: {
    borderColor: tokens.border,
    margin: '24px 0',
  },
  footer: {
    padding: '0 32px 28px',
  },
  footerText: {
    fontSize: '11px',
    color: tokens.tertiary,
    lineHeight: '1.6',
    margin: '0 0 6px',
  },
  codeBlock: {
    backgroundColor: tokens.cardRaised,
    border: `1px solid ${tokens.border}`,
    borderRadius: '8px',
    padding: '16px 20px',
    margin: '8px 0 20px',
    textAlign: 'center' as const,
  },
  code: {
    fontFamily: "'SF Mono', 'Fira Code', monospace",
    fontSize: '24px',
    fontWeight: '500' as const,
    letterSpacing: '0.15em',
    color: tokens.foreground,
    margin: 0,
  },
  codeLabel: {
    fontFamily,
    fontSize: '10px',
    fontWeight: '500' as const,
    textTransform: 'uppercase' as const,
    letterSpacing: '0.12em',
    color: tokens.tertiary,
    margin: '0 0 8px',
  },
}

// ── Reusable layout wrapper ─────────────────────────────────
interface EmailLayoutProps {
  preview: string
  children: React.ReactNode
}

export function EmailLayout({ preview, children }: EmailLayoutProps) {
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={base.main}>
        <Section style={base.card}>
          {/* Logo */}
          <Section style={base.logoRow}>
            <Img
              src="https://bvkjeemjklwufwiiobcq.supabase.co/storage/v1/object/public/email-assets/poetics-logo-white.png"
              alt="Poetics"
              width="120"
              height="auto"
              style={base.logo}
            />
          </Section>
          {children}
          {/* Footer */}
          <Section style={base.footer}>
            <Hr style={base.hr} />
            <Text style={base.footerText}>
              Poetics — It's all about the experience.
            </Text>
            <Text style={base.footerText}>
              <Link href="{{unsubscribe_url}}" style={{ color: tokens.tertiary, textDecoration: 'underline' }}>
                Unsubscribe
              </Link>
              {' · '}
              <Link href="https://pods.poeticsvr.com" style={{ color: tokens.tertiary, textDecoration: 'underline' }}>
                Poetics Pods
              </Link>
            </Text>
          </Section>
        </Section>
      </Body>
    </Html>
  )
}

// ── Reusable blocks ─────────────────────────────────────────

export function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <Text style={{ ...base.text, margin: '0 0 4px' }}>
      <span style={{ color: tokens.tertiary, fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.1em', display: 'block', marginBottom: '2px' }}>
        {label}
      </span>
      <span style={{ color: tokens.foreground, fontWeight: '500' as const }}>
        {value}
      </span>
    </Text>
  )
}

export function CodeDisplay({ code, label }: { code: string; label?: string }) {
  return (
    <Section style={base.codeBlock}>
      {label && <Text style={base.codeLabel}>{label}</Text>}
      <Text style={base.code}>{code}</Text>
    </Section>
  )
}

export { tokens }
