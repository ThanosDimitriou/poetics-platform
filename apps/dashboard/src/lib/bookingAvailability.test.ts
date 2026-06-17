import { describe, expect, it } from "vitest";
import { clampAvailableSlots, sumAvailableSlots } from "./bookingAvailability";

describe("bookingAvailability", () => {
  it("clamps negative slot availability to zero", () => {
    expect(clampAvailableSlots(-3)).toBe(0);
    expect(clampAvailableSlots(2)).toBe(2);
  });

  it("sums only non-negative slot availability", () => {
    expect(
      sumAvailableSlots([
        { available: 1 },
        { available: 0 },
        { available: -4 },
        { available: 2 },
      ])
    ).toBe(3);
  });
});
