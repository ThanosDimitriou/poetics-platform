import type { Booking } from "./booking-backend.ts";

export function bookingNotifier(url: string, serviceKey: string) {
  return async (booking: Booking, email: string): Promise<void> => {
    const response = await fetch(`${url}/functions/v1/send-booking-confirmation`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
      body: JSON.stringify({ ...booking, guest_email: email }),
    });
    if (!response.ok) throw new Error("Confirmation failed");
  };
}
