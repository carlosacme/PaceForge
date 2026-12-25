/** Para el mapa: la carrera sin programar con la forma que espera WorkoutRouteMap. */
export function unplannedAsWorkout(u) {
  return {
    id: `u-${u.id}`,
    unplanned_id: u.id,
    athlete_id: u.athlete_id,
    scheduled_date: u.activity_date,
    title: u.name || "Carrera sin programar",
    intervals_activity_id: u.activity_id,
    actual_distance_km: u.distance_km != null ? Number(u.distance_km) : null,
    actual_duration_min: u.duration_min,
    actual_avg_pace_s: u.avg_pace_s,
    actual_avg_hr: u.avg_hr,
    actual_max_hr: u.max_hr,
    actual_elevation_m: u.elevation_m,
  };
}
