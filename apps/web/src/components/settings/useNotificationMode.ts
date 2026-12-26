import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import type { ClientSettings } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";
import { useState } from "react";

import { appAtomRegistry } from "../../rpc/atomRegistry";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import {
  hasDesktopNotifications,
  hasNotificationSound,
  unlockNotificationAudio,
} from "../../threadNotifications";
import { disableWebPush, enableWebPush, webPushSupport } from "../../webPush";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

/**
 * The thread notification setting for any row that edits it. `setMode` asks for permission first
 * and leaves the setting alone when it is refused, with the reason in `permissionMessage`.
 */
export function useNotificationMode() {
  const gt = useGT();
  const mode = useScopedSettings((settings) => settings.notificationMode);
  const updateSettings = useUpdateScopedSettings();
  const [permissionMessage, setPermissionMessage] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);

  const setMode = async (value: ClientSettings["notificationMode"]) => {
    setPermissionMessage(null);
    if (hasNotificationSound(value)) unlockNotificationAudio();
    if (hasDesktopNotifications(value)) {
      if (webPushSupport() === "ios-browser-tab") {
        setPermissionMessage(
          gt`On iPhone and iPad, add K-code to your Home Screen (Share → Add to Home Screen), open it from there, then turn notifications on.`,
        );
        return;
      }
      if (typeof Notification === "undefined" || !window.isSecureContext) {
        setPermissionMessage(
          gt`Notifications need a supported browser over HTTPS, or the desktop app. Sound only is still available.`,
        );
        return;
      }
      setRequesting(true);
      const permission = await settlePromise(() => Notification.requestPermission());
      setRequesting(false);
      if (permission._tag === "Failure") {
        setPermissionMessage(
          gt`Notifications are unavailable in this browser. Sound only is still available.`,
        );
        return;
      }
      if (permission.value !== "granted") {
        setPermissionMessage(
          gt`Allow notifications in your browser or system settings, then choose this option again. Sound only is still available.`,
        );
        return;
      }
      const primaryEnvironmentId = appAtomRegistry.get(primaryEnvironmentIdAtom);
      if (primaryEnvironmentId !== null && webPushSupport() === "supported") {
        setRequesting(true);
        const pushError = await enableWebPush(primaryEnvironmentId);
        setRequesting(false);
        if (pushError !== null) {
          setPermissionMessage(
            gt`Notifications work while K-code is open. Background notifications could not be enabled: ${{ error: pushError }}`,
          );
        }
      }
    } else {
      void disableWebPush(appAtomRegistry.get(primaryEnvironmentIdAtom));
    }
    updateSettings({ notificationMode: value });
  };

  return { mode, setMode, requesting, permissionMessage };
}
