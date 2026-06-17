/**
 * Validate booking request inputs. Returns an error message string or null if valid.
 */
export function validateBookingInputs(body: Record<string, unknown>): string | null {
  const { token, guest_name, guest_email, experience_id, timeslot, waitlist } = body;
  if (!token || typeof token !== "string" || (token as string).length > 100) return "Invalid token";
  if (!guest_name || typeof guest_name !== "string" || (guest_name as string).trim().length === 0 || (guest_name as string).length > 100) return "Invalid guest name";
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!guest_email || typeof guest_email !== "string" || !emailRegex.test(guest_email as string) || (guest_email as string).length > 255) return "Invalid email";
  if (!experience_id || typeof experience_id !== "string") return "Experience is required";
  if (!waitlist && (!timeslot || typeof timeslot !== "string" || !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(timeslot as string))) return "Invalid timeslot";
  return null;
}
