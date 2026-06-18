import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface ResendWebhookPayload {
  type: string
  data: {
    to: string[]
    from: string
    subject?: string
    created_at?: string
    [key: string]: unknown
  }
}

function jsonResponse(data: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// Manually verify Svix/Resend webhook signature.
// Svix signature format: "v1,<base64(hmac-sha256(secret, svixId.timestamp.body))>"
async function verifySignature(secret: string, body: string, svixId: string, svixTimestamp: string, svixSignature: string): Promise<boolean> {
  // Import the secret as a CryptoKey
  const encoder = new TextEncoder()
  const keyData = encoder.encode(secret)
  const key = await crypto.subtle.importKey('raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])

  // The signed content is "{svix-id}.{timestamp}.{body}"
  const signedContent = encoder.encode(`${svixId}.${svixTimestamp}.${body}`)

  // Compute expected signature
  const expectedSigBytes = await crypto.subtle.sign('HMAC', key, signedContent)
  const expectedSig = btoa(String.fromCharCode(...new Uint8Array(expectedSigBytes)))

  // Compare signatures
  const expected = `v1,${expectedSig}`
  return expected === svixSignature
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  const webhookSecret = Deno.env.get('RESEND_WEBHOOK_SECRET')
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

  if (!webhookSecret || !supabaseUrl || !supabaseServiceKey) {
    console.error('Missing required environment variables (RESEND_WEBHOOK_SECRET)')
    return jsonResponse({ error: 'Server configuration error' }, 500)
  }

  const body = await req.text()

  const svixId = req.headers.get('svix-id')
  const svixTimestamp = req.headers.get('svix-timestamp')
  const svixSignature = req.headers.get('svix-signature')

  // Log headers for debugging (remove after confirmed working)
  const headerKeys: string[] = []
  req.headers.forEach((_val, key) => headerKeys.push(key))
  console.log('Webhook headers:', JSON.stringify(headerKeys))
  console.log('Svix:', JSON.stringify({ id: svixId, ts: svixTimestamp, sig: svixSignature?.slice(0, 30), bodyLen: body.length }))

  if (!svixId || !svixTimestamp || !svixSignature) {
    console.error('Missing Svix headers')
    return jsonResponse({ error: 'Missing signature headers' }, 401)
  }

  const valid = await verifySignature(webhookSecret, body, svixId, svixTimestamp, svixSignature)
  if (!valid) {
    console.error('Invalid signature')
    return jsonResponse({ error: 'Invalid signature' }, 401)
  }

  let payload: ResendWebhookPayload
  try {
    payload = JSON.parse(body) as ResendWebhookPayload
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400)
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey)

  // Only handle bounce and complaint events
  if (payload.type !== 'email.bounced' && payload.type !== 'email.complained') {
    return jsonResponse({ skipped: true, type: payload.type })
  }

  const reason = payload.type === 'email.bounced' ? 'bounce' : 'complaint'
  const status = payload.type === 'email.bounced' ? 'bounced' : 'complained'

  // Process each recipient in the event
  for (const recipient of payload.data.to) {
    const normalizedEmail = recipient.toLowerCase()

    // Upsert to suppressed_emails
    const { error: suppressError } = await supabase
      .from('suppressed_emails')
      .upsert(
        {
          email: normalizedEmail,
          reason,
          metadata: { source: 'resend_webhook', type: payload.type, from: payload.data.from },
        },
        { onConflict: 'email' },
      )

    if (suppressError) {
      console.error('Failed to upsert suppressed email', {
        error: suppressError,
        email_redacted: normalizedEmail[0] + '***@' + normalizedEmail.split('@')[1],
      })
      continue
    }

    // Log the event
    await supabase.from('email_send_log').insert({
      template_name: 'system',
      recipient_email: normalizedEmail,
      status,
      error_message: `Resend webhook: ${payload.type}`,
      metadata: payload.data as unknown as Record<string, unknown>,
    })

    console.log('Suppression processed', {
      email_redacted: normalizedEmail[0] + '***@' + normalizedEmail.split('@')[1],
      reason,
      type: payload.type,
    })
  }

  return jsonResponse({ success: true })
})
