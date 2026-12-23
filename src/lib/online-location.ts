import {
  validTrackingFix,
  type TrackingFix,
  type DriverLocation,
} from "./tracking";

export type OnlineLocation = Omit<DriverLocation, "order_id">;
export type OnlineLocationCommand = {
  action: "start" | "report" | "stop";
  session_id?: string;
  fix?: TrackingFix;
};

export function requestLocation(
  geo: Pick<Geolocation, "getCurrentPosition">,
): Promise<TrackingFix> {
  return new Promise((resolve, reject) =>
    geo.getCurrentPosition(
      (position) => {
        const fix = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          captured_at: new Date(position.timestamp).toISOString(),
        };
        if (validTrackingFix(fix)) resolve(fix);
        else
          reject(
            new Error(
              "Waiting for a recent GPS position. Turn on device location and try again.",
            ),
          );
      },
      (error) =>
        reject(
          new Error(
            error.code === 1
              ? "Location is blocked. Open your browser or phone settings, allow location for Rustic, then try again."
              : error.code === 3
                ? "Location timed out. Turn on device location, move near a window, and try again."
                : "Turn on your phone’s location services, allow location for Rustic, then try again.",
          ),
        ),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    ),
  );
}
