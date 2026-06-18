import { Webhook } from 'npm:standardwebhooks@1'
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

  // Verify Svix webhook signature
  const body = await req.text()
  const wh = new Webhook(webhookSecret)

  let payload: ResendWebhookPayload
  try {
    const svixId = req.headers.get('svix-id') ?? undefined
    const svixTimestamp = req.headers.get('svix-timestamp') ?? undefined
    const svixSignature = req.headers.get('svix-signature') ?? undefined

    if (!svixId || !svixTimestamp || !svixSignature) {
      console.error('Missing Svix headers')
      return jsonResponse({ error: 'Missing signature headers' }, 401)
    }

    payload = wh.verify(body, {
      'svix-id': svixId,
      'svix-timestamp': svixTimestamp,
      'svix-signature': svixSignature,
    }) as unknown as ResendWebhookPayload
  } catch (error) {
    console.error('Webhook signature verification failed', error)
    return jsonResponse({ error: 'Invalid signature' }, 401)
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
