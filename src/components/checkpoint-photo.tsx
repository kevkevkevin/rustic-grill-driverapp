"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, RotateCcw } from "lucide-react";
import { apiRequest } from "@/lib/client-api";
import {
  maxPhotoBytes,
  type PhotoStage,
  type CheckpointPhoto,
} from "@/lib/checkpoint-photo";
import { riyadhDate } from "@/lib/types";
import "./checkpoint-photo.css";

function CameraDialog({
  stage,
  onPhoto,
  close,
}: {
  stage: PhotoStage;
  onPhoto: (jpeg: string) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    let disposed = false;
    let stream: MediaStream | undefined;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    const open = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia)
          throw new Error("Camera unavailable");
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
          },
        });
        if (disposed || !video.current) {
          stop();
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
      } catch {
        stop();
        if (!disposed)
          setError(
            "Allow camera access in your browser settings, then try again.",
          );
      }
    };
    void open();
    return () => {
      disposed = true;
      stop();
    };
  }, [attempt]);
  const take = () => {
    const source = video.current;
    if (!source?.videoWidth || !source.videoHeight || source.readyState < 2) {
      setError("The camera is not ready. Try again.");
      return;
    }
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      1000 / Math.max(source.videoWidth, source.videoHeight),
    );
    canvas.width = Math.max(1, Math.round(source.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(source.videoHeight * scale));
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.78, 0.62, 0.45, 0.3]) {
        const url = canvas.toDataURL("image/jpeg", quality);
        const raw = url.split(",")[1];
        if (
          url.startsWith("data:image/jpeg;base64,") &&
          raw &&
          raw.length <= 4 * Math.floor(maxPhotoBytes / 3)
        ) {
          onPhoto(raw);
          close();
          return;
        }
      }
    }
    setError("Couldn’t capture this photo. Try again.");
  };
  return (
    <dialog
      ref={dialog}
      className="checkpoint-camera"
      aria-labelledby="checkpoint-camera-title"
      onCancel={close}
    >
      <h2 id="checkpoint-camera-title">
        {stage === "arrived" ? "Restaurant arrival" : "Delivery handoff"}
      </h2>
      <p>
        {stage === "arrived"
          ? "Photograph the restaurant entrance or pickup counter."
          : "Photograph the order at the drop-off spot. Keep faces out of the frame."}
      </p>
      <video
        ref={video}
        muted
        playsInline
        autoPlay
        onPlaying={() => setReady(true)}
      />
      {error && <p role="alert">{error}</p>}
      <footer>
        <button
          type="button"
          className="driver-button secondary"
          onClick={close}
        >
          Cancel
        </button>
        {error ? (
          <button
            type="button"
            className="driver-button primary"
            onClick={() => {
              setError("");
              setReady(false);
              setAttempt((n) => n + 1);
            }}
          >
            <CameraOff size={18} />
            Retry camera
          </button>
        ) : (
          <button
            type="button"
            className="driver-button primary"
            disabled={!ready}
            onClick={take}
          >
            <Camera size={18} />
            Take photo
          </button>
        )}
      </footer>
    </dialog>
  );
}

export function CheckpointCapture({
  stage,
  photo,
  onPhoto,
  busy,
}: {
  stage: PhotoStage;
  photo: string;
  onPhoto: (jpeg: string) => void;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="checkpoint-capture">
      {photo ? (
        <img
          src={"data:image/jpeg;base64," + photo}
          alt="Checkpoint photo preview"
        />
      ) : (
        <Camera size={21} aria-hidden />
      )}
      <div>
        <strong>
          {stage === "arrived" ? "Restaurant photo" : "Drop-off photo"}
        </strong>
        <small>{photo ? "Ready to submit" : "Required for this step"}</small>
      </div>
      <button
        type="button"
        disabled={busy}
        className="driver-button secondary"
        onClick={() => setOpen(true)}
      >
        {photo ? (
          <>
            <RotateCcw size={16} />
            Retake
          </>
        ) : (
          "Open camera"
        )}
      </button>
      {open && (
        <CameraDialog
          stage={stage}
          close={() => setOpen(false)}
          onPhoto={onPhoto}
        />
      )}
    </div>
  );
}

export function CheckpointGallery({
  orderId,
  status,
}: {
  orderId: string;
  status: string;
}) {
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<CheckpointPhoto[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setPhotos(null);
    setError("");
    void apiRequest<CheckpointPhoto[]>(
      "/api/checkpoint-photos?order_id=" + encodeURIComponent(orderId),
    )
      .then((result) => {
        if (active) setPhotos(result);
      })
      .catch(() => {
        if (active) setError("Photos couldn’t load.");
      });
    return () => {
      active = false;
    };
  }, [open, orderId, status, attempt]);
  return (
    <details
      className="checkpoint-gallery"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        <Camera size={17} />
        Driver photos
      </summary>
      {open &&
        (error ? (
          <p role="alert">
            {error}{" "}
            <button type="button" onClick={() => setAttempt((n) => n + 1)}>
              Retry
            </button>
          </p>
        ) : photos === null ? (
          <p>Loading photos…</p>
        ) : photos.length === 0 ? (
          <p>No photos submitted for this order.</p>
        ) : (
          photos.map((p) => (
            <figure key={p.submitted_at + p.stage}>
              <figcaption>
                <strong>
                  {p.stage === "arrived"
                    ? "Restaurant arrival"
                    : "Delivery handoff"}
                </strong>
                <span>
                  {p.driver} ·{" "}
                  {riyadhDate(p.submitted_at, {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </figcaption>
              <img
                src={"data:image/jpeg;base64," + p.photo}
                alt={
                  p.stage === "arrived"
                    ? "Driver’s restaurant arrival photo"
                    : "Driver’s delivery handoff photo"
                }
              />
            </figure>
          ))
        ))}
    </details>
  );
}
