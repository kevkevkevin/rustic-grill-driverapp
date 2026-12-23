import {
  validTrackingFix,
  type DriverLocation,
  type TrackingCommand,
  type TrackingFix,
} from "./tracking";

export type SharingState = {
  status: "off" | "starting" | "waiting" | "sharing" | "stopping" | "error";
  error: string;
  location: DriverLocation | null;
};
type Transport = (
  input: TrackingCommand,
) => Promise<{ result: string | boolean | null }>;
export const emptySharing: SharingState = {
  status: "off",
  error: "",
  location: null,
};

// The browser watcher is injected so permission failures, queued fixes and stop
// races can be verified without accessing anyone's actual device location.
export class LocationPublisher {
  private version = 0;
  private session: string | null = null;
  private watcher: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: TrackingFix | null = null;
  private sending = false;
  private lastAttempt = -Infinity;
  private state = emptySharing;
  private disposed = false;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  constructor(
    private orderId: string,
    private driverId: string,
    private geo: Pick<Geolocation, "watchPosition" | "clearWatch"> &
      Partial<Pick<Geolocation, "getCurrentPosition">>,
    private send: Transport,
    private changed: (state: SharingState) => void,
    private now: () => number = Date.now,
  ) {}
  private update(state: SharingState) {
    this.state = state;
    if (!this.disposed) this.changed(state);
  }
  async start(initialFix?: TrackingFix) {
    if (this.session || ["starting", "stopping"].includes(this.state.status))
      return false;
    const version = ++this.version;
    this.update({ ...emptySharing, status: "starting" });
    try {
      const { result } = await this.send({
        action: "start",
        order_id: this.orderId,
        ...(initialFix ? { fix: initialFix } : {}),
      });
      if (typeof result !== "string")
        throw new Error("Location sharing could not start.");
      if (version !== this.version || this.disposed) {
        await this.send({
          action: "stop",
          order_id: this.orderId,
          session_id: result,
        });
        return false;
      }
      this.session = result;
      this.lastAttempt = -Infinity;
      this.update(
        initialFix
          ? {
              status: "sharing",
              error: "",
              location: {
                order_id: this.orderId,
                driver_id: this.driverId,
                ...initialFix,
                received_at: new Date(this.now()).toISOString(),
              },
            }
          : { ...emptySharing, status: "waiting" },
      );
      const success: PositionCallback = (position) => {
        if (version !== this.version) return;
        const fix = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          captured_at: new Date(position.timestamp).toISOString(),
        };
        if (!validTrackingFix(fix, this.now())) {
          this.update({
            ...this.state,
            error: "Waiting for a recent, accurate GPS position.",
          });
          return;
        }
        this.pending = fix;
        this.flush(version);
      };
      const failure: PositionErrorCallback = (error) => {
        if (version !== this.version) return;
        if (error.code === 1)
          void this.stop(
            "Location permission was blocked. Allow location in your browser settings, then try sharing again.",
          );
        else
          this.update({
            ...this.state,
            error:
              error.code === 3
                ? "GPS is taking longer than expected. Keep the app open; we’re still trying."
                : "GPS is unavailable. Check location services and keep the app open.",
          });
      };
      const options = {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 20000,
      };
      this.watcher = this.geo.watchPosition(success, failure, options);
      // Request fresh fixes even while stationary. Never relabel an old fix as
      // a new GPS reading simply to keep the staff marker looking live.
      let requesting = false;
      this.heartbeat = setInterval(() => {
        if (
          !this.geo.getCurrentPosition ||
          requesting ||
          version !== this.version
        )
          return;
        requesting = true;
        this.geo.getCurrentPosition(
          (p) => {
            requesting = false;
            success(p);
          },
          (e) => {
            requesting = false;
            failure(e);
          },
          options,
        );
      }, 15000);
      return true;
    } catch (e) {
      if (version === this.version) {
        const message =
          e instanceof Error ? e.message : "Location sharing could not start.";
        if (this.session) await this.stop(message);
        else this.update({ ...emptySharing, status: "error", error: message });
      }
      return false;
    }
  }
  private flush(version: number) {
    if (
      version !== this.version ||
      !this.session ||
      !this.pending ||
      this.sending ||
      this.disposed
    )
      return;
    if (!validTrackingFix(this.pending, this.now())) {
      this.pending = null;
      return;
    }
    const delay = 5000 - (this.now() - this.lastAttempt);
    if (delay > 0) {
      if (!this.timer)
        this.timer = setTimeout(() => {
          this.timer = null;
          this.flush(version);
        }, delay);
      return;
    }
    const fix = this.pending,
      session = this.session;
    this.pending = null;
    this.sending = true;
    this.lastAttempt = this.now();
    this.send({
      action: "report",
      order_id: this.orderId,
      session_id: session,
      fix,
    })
      .then(({ result }) => {
        if (version !== this.version) return;
        if (result === true)
          this.update({
            status: "sharing",
            error: "",
            location: {
              order_id: this.orderId,
              driver_id: this.driverId,
              ...fix,
              received_at: new Date(this.now()).toISOString(),
            },
          });
      })
      .catch(() => {
        if (version !== this.version) return;
        if (!this.pending) this.pending = fix;
        this.update({
          ...this.state,
          error:
            "GPS is available, but the update could not upload. We’ll retry while the app is open.",
        });
      })
      .finally(() => {
        this.sending = false;
        this.flush(this.version);
      });
  }
  async stop(error = "") {
    const version = ++this.version,
      session = this.session;
    this.session = null;
    this.pending = null;
    if (this.watcher !== null) this.geo.clearWatch(this.watcher);
    this.watcher = null;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    this.update({
      ...emptySharing,
      status: session ? "stopping" : error ? "error" : "off",
      error,
    });
    try {
      if (session)
        await this.send({
          action: "stop",
          order_id: this.orderId,
          session_id: session,
        });
      if (version === this.version)
        this.update({
          ...emptySharing,
          status: error ? "error" : "off",
          error,
        });
    } catch {
      if (version === this.version)
        this.update({
          ...emptySharing,
          status: "error",
          error:
            error ||
            "GPS sharing stopped on this device. The last shared point may remain visible until it expires.",
        });
    }
  }
  dispose() {
    this.disposed = true;
    void this.stop();
  }
}
