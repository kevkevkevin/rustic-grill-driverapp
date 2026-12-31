export type PhotoStage = "arrived" | "delivered";
export type CheckpointPhoto = {
  stage: PhotoStage;
  submitted_at: string;
  driver: string;
  photo: string;
};
export function isPhotoStage(stage: unknown): stage is PhotoStage {
  return stage === "arrived" || stage === "delivered";
}
export const maxPhotoBytes = 128 * 1024;
