"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing, Volume2, VolumeX } from "lucide-react";
import type { Order } from "@/lib/types";
import "./branch-order-alerts.css";

const alertUrl = "/audio/rustic-new-order.mp3";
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
    attempt = useRef(0),
    clip = useRef<AudioBuffer | null>(null),
    playing = useRef<AudioBufferSourceNode | null>(null),
    hadPending = useRef(false);
  const [requested, setRequested] = useState(false),
    [ready, setReady] = useState(false),
    [loading, setLoading] = useState(false),
    [message, setMessage] = useState("");
  const preference = `rustic-order-sound:${userId}`;
  const stop = useCallback(() => {
    const source = playing.current;
    playing.current = null;
    if (source) {
      source.stop();
      source.disconnect();
    }
  }, []);
  useEffect(() => {
    setReady(false);
    setLoading(false);
    try {
      setRequested(localStorage.getItem(preference) === "on");
    } catch {}
    return () => {
      attempt.current++;
      stop();
      void context.current?.close().catch(() => {});
      context.current = null;
    };
  }, [preference, stop]);
  const play = useCallback(
    (test = false) => {
      const audio = context.current;
      const buffer = clip.current;
      if (!audio || audio.state !== "running" || !buffer) {
        setReady(false);
        return;
      }
      // Let a reminder finish before another starts. Testing restarts the clip.
      if (test) stop();
      else if (playing.current) return;
      if (!test)
        try {
          const key = `rustic-order-sound-last:${userId}`,
            now = Date.now(),
            elapsed = now - Number(localStorage.getItem(key) || 0);
          if (elapsed >= 0 && elapsed < Math.max(10000, buffer.duration * 1000))
            return;
          localStorage.setItem(key, String(now));
        } catch {}
      const source = audio.createBufferSource();
      source.buffer = buffer;
      source.connect(audio.destination);
      source.onended = () => {
        if (playing.current === source) playing.current = null;
        source.disconnect();
      };
      playing.current = source;
      source.start();
    },
    [userId, stop],
  );
  useEffect(() => {
    if (hadPending.current && !signature) stop();
    hadPending.current = !!signature;
  }, [signature, stop]);
  useEffect(() => {
    if (!ready || !signature) return;
    play();
    const interval = setInterval(() => play(), 15000);
    return () => clearInterval(interval);
  }, [ready, signature, play]);
  const enable = async () => {
    const current = ++attempt.current;
    setLoading(true);
    try {
      const audio = context.current ?? (context.current = new AudioContext());
      // Unlock audio directly from the user's tap before fetching the MP3.
      await audio.resume();
      if (current !== attempt.current) return;
      if (audio.state !== "running") throw new Error("Audio blocked");
      if (!clip.current) {
        const response = await fetch(alertUrl, {
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw new Error("Alert file unavailable");
        const buffer = await audio.decodeAudioData(
          await response.arrayBuffer(),
        );
        if (current !== attempt.current || context.current !== audio) return;
        clip.current = buffer;
      }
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
      if (current === attempt.current) {
        setReady(false);
        setMessage(
          "The Rustic alert could not load or start. Tap Enable order sound to retry and check this device's sound settings.",
        );
      }
    } finally {
      if (current === attempt.current) setLoading(false);
    }
  };
  const mute = () => {
    attempt.current++;
    setReady(false);
    setLoading(false);
    setRequested(false);
    try {
      localStorage.setItem(preference, "off");
    } catch {}
    stop();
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
          <button
            className="btn"
            disabled={loading}
            onClick={() => void enable()}
          >
            <Volume2 size={16} />
            {loading
              ? "Loading alert…"
              : requested
                ? "Resume order sound"
                : "Enable order sound"}
          </button>
        )}
      </div>
    </section>
  );
}
