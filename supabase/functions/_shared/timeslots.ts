/**
 * Generate all timeslot strings for an event based on its start/end times and duration.
 */
export function generateTimeslots(startTime: string, endTime: string, duration: number) {
  const [startH, startM] = startTime.split(":").map(Number);
  const [endH, endM] = endTime.split(":").map(Number);
  const startMinutes = startH * 60 + startM;
  let endMinutes = endH * 60 + endM;
  if (endMinutes <= startMinutes) endMinutes += 24 * 60;

  const slots: string[] = [];
  for (let t = startMinutes; t + duration <= endMinutes; t += duration) {
    const sh = Math.floor((t % (24 * 60)) / 60).toString().padStart(2, "0");
    const sm = ((t % (24 * 60)) % 60).toString().padStart(2, "0");
    const et = t + duration;
    const eh = Math.floor((et % (24 * 60)) / 60).toString().padStart(2, "0");
    const em = ((et % (24 * 60)) % 60).toString().padStart(2, "0");
    slots.push(`${sh}:${sm}-${eh}:${em}`);
  }
  return { slots, startMinutes, endMinutes };
}
