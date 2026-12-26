import { supabase } from "./supabase";

/**
 * La app del atleta guarda su zona (redondeada en el servidor a ~11 km) para
 * que su coach vea el clima donde entrena. Como mucho una vez al día.
 */
export function shareAthleteWeatherZone(weather, geo) {
  if (!weather || geo?.approximate || weather.lat == null || weather.lon == null) return;
  const day = new Date().toISOString().slice(0, 10);
  try {
    if (localStorage.getItem("raf_weather_zone_day") === day) return;
    localStorage.setItem("raf_weather_zone_day", day);
  } catch { /* sin almacenamiento: se guarda igual */ }
  supabase.rpc("set_my_weather_location", { p_lat: Number(weather.lat), p_lon: Number(weather.lon) }).then(() => {}, () => {});
}
