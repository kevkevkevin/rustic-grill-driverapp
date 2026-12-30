/** Both browser permissions must succeed before starting an online GPS session. */
export async function prepareDriverOnline(input: {
  notificationsEnabled: boolean;
  enableNotifications: () => Promise<boolean>;
  startLocation: () => Promise<boolean>;
  onStage?: (stage: "notifications" | "location") => void;
}) {
  if (!input.notificationsEnabled) {
    input.onStage?.("notifications");
    if (!(await input.enableNotifications())) return false;
  }
  input.onStage?.("location");
  return input.startLocation();
}
