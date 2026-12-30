"use client";

import { useEffect, useId, useRef } from "react";
import { BellRing, Check, LoaderCircle } from "lucide-react";
import type { PhoneNotificationState } from "./phone-notifications";

export function NotificationPrompt({
  controller,
  ar = false,
  onClose,
}: {
  controller: PhoneNotificationState;
  ar?: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const tr = (en: string, arabic: string) => (ar ? arabic : en);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="notification-prompt"
      aria-labelledby={title}
      dir={ar ? "rtl" : "ltr"}
      onCancel={(event) => {
        event.preventDefault();
        if (!controller.busy) onClose();
      }}
    >
      <span className="permission-symbol">
        <BellRing size={27} />
      </span>
      <h2 id={title}>{tr("Get order updates", "تابع تحديثات طلبك")}</h2>
      <p>
        {tr(
          "Know when your order is confirmed, ready, and on the way.",
          "تصلك تنبيهات عند تأكيد طلبك وتجهيزه وانطلاق السائق.",
        )}
      </p>
      {controller.help && <p className="permission-help">{controller.help}</p>}
      {controller.message && (
        <p className="permission-message" role="status">
          {controller.message}
        </p>
      )}
      {!controller.loaded && (
        <p role="status">
          {tr("Checking this device…", "جارٍ التحقق من الجهاز…")}
        </p>
      )}
      {controller.help &&
        !controller.demo &&
        controller.loaded &&
        !controller.enabled && (
          <button
            className="permission-secondary"
            disabled={controller.busy}
            onClick={controller.refresh}
          >
            {tr("Check settings again", "التحقق من الإعدادات مجدداً")}
          </button>
        )}
      {controller.enabled ? (
        <button className="permission-primary" onClick={onClose}>
          <Check size={19} />
          {tr("You're all set", "تم التفعيل")}
        </button>
      ) : (
        controller.canEnable && (
          <button
            className="permission-primary"
            disabled={controller.busy}
            onClick={async () => {
              if (await controller.enable()) onClose();
            }}
          >
            {controller.busy ? (
              <LoaderCircle className="spin" size={19} />
            ) : (
              <BellRing size={19} />
            )}
            {tr("Enable notifications", "تفعيل الإشعارات")}
          </button>
        )
      )}
      <button
        className="permission-secondary"
        disabled={controller.busy}
        onClick={onClose}
      >
        {tr(
          controller.help ? "Got it" : "Maybe later",
          controller.help ? "حسناً" : "لاحقاً",
        )}
      </button>
      <small>
        {tr(
          "You can always follow updates in My orders.",
          "يمكنك دائماً متابعة التحديثات في طلباتي.",
        )}
      </small>
    </dialog>
  );
}
