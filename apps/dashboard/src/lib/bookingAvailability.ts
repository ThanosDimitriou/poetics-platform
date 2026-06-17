type AvailabilityRow = {
  available: number;
};

export function clampAvailableSlots(available: number): number {
  return Math.max(0, available);
}

export function sumAvailableSlots(rows: AvailabilityRow[]): number {
  return Math.max(0, rows.reduce((sum, row) => sum + clampAvailableSlots(row.available), 0));
}
