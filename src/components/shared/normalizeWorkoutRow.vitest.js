import { describe, it, expect, vi } from "vitest";

vi.mock("../../lib/supabase", () => ({ supabase: {} }));
import { normalizeWorkoutRow } from "./appShared";

describe("normalizeWorkoutRow", () => {
  it("campos manuales vacíos quedan en null (no 0 km)", () => {
    const r = normalizeWorkoutRow({ id: 1, scheduled_date: "2026-12-15", type: "interval", manual_distance_km: null, manual_duration_min: undefined, manual_avg_hr: "", manual_calories: 0 });
    expect(r.manual_distance_km).toBeNull();
    expect(r.manual_duration_min).toBeNull();
    expect(r.manual_avg_hr).toBeNull();
    expect(r.manual_calories).toBeNull();
  });
  it("conserva valores reales", () => {
    const r = normalizeWorkoutRow({ id: 1, scheduled_date: "2026-12-15", manual_distance_km: "8.4", manual_avg_hr: 151.6 });
    expect(r.manual_distance_km).toBe(8.4);
    expect(r.manual_avg_hr).toBe(152);
  });
});
