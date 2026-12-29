"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, Volume2, VolumeX } from "lucide-react";
import type { Order } from "@/lib/types";
import "./branch-order-alerts.css";

// A short, non-musical alert: three identical electronic beeps.
function beep(context: AudioContext) {
  const start = context.currentTime;
  for (let i = 0; i < 3; i++) {
    const tone = context.createOscillator(),
      gain = context.createGain(),
      at = start + i * 0.27;
    tone.type = "sine";
    tone.frequency.value = 880;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.12, at + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    tone.connect(gain);
    gain.connect(context.destination);
    tone.onended = () => {
      tone.disconnect();
      gain.disconnect();
    };
    tone.start(at);
    tone.stop(at + 0.18);
  }
}
export function BranchOrderAlerts({
  orders,
  userId,
  onReview,
}: {
  orders: Order[];
  userId: string;
  onReview: () => void;
}) {
  const pending = orders.filter(
    (o) => o.customer_order && o.status === "draft" && !o.customer_confirmed_at,
  );
  const signature = pending
    .map((o) => o.id)
    .sort()
    .join(",");
  const context = useRef<AudioContext | null>(null),
    attempt = useRef(0);
  const [requested, setRequested] = useState(false),
    [ready, setReady] = useState(false),
    [message, setMessage] = useState("");
  const preference = `rustic-order-sound:${userId}`;
  useEffect(() => {
    try {
      setRequested(localStorage.getItem(preference) === "on");
    } catch {}
    return () => {
      attempt.current++;
      void context.current?.close().catch(() => {});
      context.current = null;
    };
  }, [preference]);
  const play = useCallback(
    (test = false) => {
      const audio = context.current;
      if (!audio || audio.state !== "running") {
        setReady(false);
        return;
      }
      if (!test)
        try {
          const key = `rustic-order-sound-last:${userId}`,
            now = Date.now(),
            elapsed = now - Number(localStorage.getItem(key) || 0);
          if (elapsed >= 0 && elapsed < 10000) return;
          localStorage.setItem(key, String(now));
        } catch {}
      beep(audio);
    },
    [userId],
  );
  useEffect(() => {
    if (!ready || !signature) return;
    play();
    const interval = setInterval(() => play(), 15000);
    return () => clearInterval(interval);
  }, [ready, signature, play]);
  const enable = async () => {
    const current = ++attempt.current;
    try {
      const audio = context.current ?? (context.current = new AudioContext());
      await audio.resume();
      if (current !== attempt.current) return;
      if (audio.state !== "running") throw new Error("Audio blocked");
      setRequested(true);
      setReady(true);
      try {
        localStorage.setItem(preference, "on");
      } catch {}
      setMessage(
        "Order sound is enabled. New orders repeat an alert until accepted or rejected.",
      );
      if (!pending.length) play(true);
    } catch {
      if (current === attempt.current)
        setMessage(
          "Sound could not start. Tap Enable order sound again and check this device's sound settings.",
        );
    }
  };
  const mute = () => {
    attempt.current++;
    setReady(false);
    setRequested(false);
    try {
      localStorage.setItem(preference, "off");
    } catch {}
    void context.current?.close().catch(() => {});
    context.current = null;
    setMessage(
      "Order sound is muted on this browser. Online orders still appear automatically.",
    );
  };
  return (
    <section
      className={`branch-order-alerts ${pending.length ? "has-orders" : ""}`}
      aria-label="Branch online orders"
    >
      <BellRing size={23} />
      <div className="branch-order-alert-copy">
        <strong aria-live="polite">
          {pending.length
            ? `${pending.length} new online ${pending.length === 1 ? "order needs" : "orders need"} review`
            : "Online orders arrive here automatically"}
        </strong>
        <p>
          {ready
            ? "Sound ready · keep this branch screen open for repeating alerts."
            : "Enable order sound on this browser. Phone alerts can also be enabled in My account."}
        </p>
        {message && <small role="status">{message}</small>}
      </div>
      <div className="branch-order-alert-actions">
        {pending.length > 0 && (
          <button className="btn primary" onClick={onReview}>
            Review new orders
          </button>
        )}
        {ready ? (
          <>
            <button className="btn" onClick={() => play(true)}>
              <Volume2 size={16} />
              Test sound
            </button>
            <button className="btn" onClick={mute}>
              <VolumeX size={16} />
              Mute
            </button>
          </>
        ) : (
          <button className="btn" onClick={() => void enable()}>
            <Volume2 size={16} />
            {requested ? "Resume order sound" : "Enable order sound"}
          </button>
        )}
      </div>
    </section>
  );
}
