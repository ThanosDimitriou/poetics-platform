import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SENDER_DOMAIN = "notify.poeticsvr.com";

function renderBookingEmail(data: {
  guest_name: string;
  experience: string;
  timeslot: string;
  event_date: string | null;
  event_name: string | null;
  booking_id: string;
  booking_code: string;
}): string {
  const { guest_name, experience, timeslot, event_date, event_name, booking_id, booking_code } = data;

  const formattedDate = event_date
    ? new Date(event_date + "T00:00:00").toLocaleDateString("en-US", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "TBD";

  const [startTime, endTime] = timeslot.split("-");
  const formatTime = (t: string) => {
    const [h, m] = t.split(":").map(Number);
    const ampm = h >= 12 ? "PM" : "AM";
    return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${ampm}`;
  };
  const timeRange = `${formatTime(startTime)} – ${formatTime(endTime)}`;

  // QR code containing the booking ID for check-in scanning
  const qrData = encodeURIComponent(`poetics-booking:${booking_id}`);
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${qrData}&bgcolor=ffffff&color=000000`;

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Booking Confirmation</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:'Helvetica Neue',Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background-color:#ffffff;border:2px solid #000000;">
          
          <!-- Header -->
          <tr>
            <td style="background-color:#000000;padding:28px 32px;text-align:center;">
              <img src="https://bvkjeemjklwufwiiobcq.supabase.co/storage/v1/object/public/email-assets/poetics-logo-white.png" alt="Poetics" width="140" style="display:inline-block;" />
              <p style="margin:12px 0 0;font-size:13px;color:#a1a1aa;font-family:'Helvetica Neue',Arial,sans-serif;">
                Booking Confirmed
              </p>
            </td>
          </tr>

          <!-- Greeting -->
          <tr>
            <td style="padding:28px 32px 0;">
              <p style="margin:0;font-size:16px;color:#000000;font-family:'Helvetica Neue',Arial,sans-serif;">
                Hi <strong>${guest_name}</strong>,
              </p>
              <p style="margin:12px 0 0;font-size:14px;color:#52525b;line-height:1.6;font-family:'Helvetica Neue',Arial,sans-serif;">
                Your experience has been booked. Here's your confirmation:
              </p>
            </td>
          </tr>

          <!-- Booking Details Card -->
          <tr>
            <td style="padding:20px 32px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#fafafa;border:1px solid #e4e4e7;border-radius:0;">
                ${event_name ? `
                <tr>
                  <td style="padding:16px 20px 0;">
                    <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#71717a;font-family:'Helvetica Neue',Arial,sans-serif;">Event</p>
                    <p style="margin:4px 0 0;font-size:15px;font-weight:600;color:#000000;font-family:'Helvetica Neue',Arial,sans-serif;">${event_name}</p>
                  </td>
                </tr>` : ""}
                <tr>
                  <td style="padding:16px 20px 0;">
                    <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#71717a;font-family:'Helvetica Neue',Arial,sans-serif;">Experience</p>
                    <p style="margin:4px 0 0;font-size:15px;font-weight:600;color:#000000;font-family:'Helvetica Neue',Arial,sans-serif;">${experience}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:16px 20px 0;">
                    <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#71717a;font-family:'Helvetica Neue',Arial,sans-serif;">Date</p>
                    <p style="margin:4px 0 0;font-size:15px;font-weight:600;color:#000000;font-family:'Helvetica Neue',Arial,sans-serif;">${formattedDate}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:16px 20px 20px;">
                    <p style="margin:0;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#71717a;font-family:'Helvetica Neue',Arial,sans-serif;">Time</p>
                    <p style="margin:4px 0 0;font-size:15px;font-weight:600;color:#000000;font-family:'Helvetica Neue',Arial,sans-serif;">${timeRange}</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Check-in Code -->
          <tr>
            <td style="padding:0 32px 8px;text-align:center;">
              <p style="margin:0 0 12px;font-size:12px;text-transform:uppercase;letter-spacing:1px;color:#71717a;font-family:'Helvetica Neue',Arial,sans-serif;">
                Your Check-in Code
              </p>
              <p style="margin:0;font-size:40px;font-weight:700;color:#000000;font-family:'Courier New',monospace;letter-spacing:8px;">
                ${booking_code}
              </p>
              <p style="margin:16px 0 0;font-size:11px;text-transform:uppercase;letter-spacing:1px;color:#71717a;font-family:'Helvetica Neue',Arial,sans-serif;">
                Booking Reference
              </p>
              <p style="margin:4px 0 0;font-size:14px;font-weight:600;color:#000000;font-family:'Courier New',monospace;letter-spacing:0.5px;word-break:break-all;">
                ${booking_id}
              </p>
              <p style="margin:12px 0 0;font-size:12px;color:#a1a1aa;font-family:'Helvetica Neue',Arial,sans-serif;">
                Show this 6-digit code at check-in
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="padding:20px 32px 28px;border-top:1px solid #e4e4e7;text-align:center;">
              <p style="margin:0;font-size:12px;color:#a1a1aa;line-height:1.5;font-family:'Helvetica Neue',Arial,sans-serif;">
                If you have questions, please reach out to our team on-site.
              </p>
              <p style="margin:12px 0 0;font-size:11px;color:#d4d4d8;font-family:'Helvetica Neue',Arial,sans-serif;">
                © Poetics VR
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Restrict to service-role callers only
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace("Bearer ", "");
    if (token !== Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { guest_name, guest_email, experience, timeslot, event_date, event_name, booking_id, booking_code } = await req.json();

    if (!guest_email || !guest_name || !timeslot || !booking_id || !booking_code) {
      return new Response(JSON.stringify({ error: "Missing required fields" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Check suppression list
    const { data: suppressed } = await supabase
      .from("suppressed_emails")
      .select("id")
      .eq("email", guest_email.toLowerCase())
      .maybeSingle();

    if (suppressed) {
      console.warn("Email suppressed", { email: guest_email });
      await supabase.from("email_send_log").insert({
        message_id: `booking-confirm-${booking_id}`,
        template_name: "booking-confirmation",
        recipient_email: guest_email.toLowerCase(),
        status: "suppressed",
      });
      return new Response(JSON.stringify({ success: true, suppressed: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const html = renderBookingEmail({
      guest_name,
      experience: experience || "Experience",
      timeslot,
      event_date,
      event_name,
      booking_id,
      booking_code,
    });

    const messageId = `booking-confirm-${booking_id}`;
    const recipientEmail = guest_email.toLowerCase();

    // Get or create unsubscribe token for this email address
    const { data: existingToken } = await supabase
      .from("email_unsubscribe_tokens")
      .select("token")
      .eq("email", recipientEmail)
      .maybeSingle();

    let unsubscribeToken: string;
    if (existingToken) {
      unsubscribeToken = existingToken.token;
    } else {
      unsubscribeToken = crypto.randomUUID();
      await supabase.from("email_unsubscribe_tokens").insert({
        email: recipientEmail,
        token: unsubscribeToken,
      });
    }

    // Log as pending
    await supabase.from("email_send_log").insert({
      message_id: messageId,
      template_name: "booking-confirmation",
      recipient_email: recipientEmail,
      status: "pending",
    });

    // Enqueue to transactional queue
    const { error: enqueueError } = await supabase.rpc("enqueue_email", {
      queue_name: "transactional_emails",
      payload: {
        to: recipientEmail,
        from: `Poetics <bookings@${SENDER_DOMAIN}>`,
        sender_domain: SENDER_DOMAIN,
        subject: `Booking Confirmed – ${event_name || experience || "Your Experience"}`,
        html,
        text: `Hi ${guest_name}, your booking is confirmed! Experience: ${experience}, Date: ${event_date || "TBD"}, Time: ${timeslot}. Your 6-digit check-in code is ${booking_code}. Booking reference: ${booking_id}.`,
        purpose: "transactional",
        label: "booking-confirmation",
        message_id: messageId,
        idempotency_key: messageId,
        unsubscribe_token: unsubscribeToken,
        queued_at: new Date().toISOString(),
      },
    });

    if (enqueueError) {
      console.error("Failed to enqueue email", enqueueError);
      return new Response(JSON.stringify({ error: "Failed to queue email" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("send-booking-confirmation error", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
