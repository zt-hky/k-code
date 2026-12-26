import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { InstalledMod } from "@t3tools/contracts/mods";
import { decodeModMessage, type ModHostMessage, type ModRequest } from "@t3tools/shared/mods";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useLocale } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { useAssetUrlState } from "~/assets/assetUrls";
import { useComposerDraftStore } from "~/composerDraftStore";
import { getLocalStorageItem, setLocalStorageItem } from "~/hooks/useLocalStorage";
import { useTheme } from "~/hooks/useTheme";
import { useRightPanelStore } from "~/rightPanelStore";
import { useThreadTurnSubagents } from "~/state/entities";
import { useModCopy, useModState } from "./useMods";

const READY_TIMEOUT_MS = 8_000;
const MAX_STORAGE_LENGTH = 64 * 1024;
const ModStorage = Schema.Record(Schema.String, Schema.Json);

/** The page's origin is opaque, so there is no origin to name. */
const postTo = (frame: HTMLIFrameElement | null, message: ModHostMessage) =>
  frame?.contentWindow?.postMessage(message, "*");

/**
 * Runs one mod. Its page has an opaque origin and no network, so all it can do is answer this
 * component's messages; each request is checked against what the mod was allowed.
 */
export function ModFrame({
  mod,
  threadRef,
  className,
}: {
  readonly mod: InstalledMod;
  readonly threadRef: ScopedThreadRef;
  readonly className?: string;
}) {
  const { manifest, revision } = mod;
  const permissions = manifest.permissions ?? [];
  const frameRef = useRef<HTMLIFrameElement>(null);
  const loaded = useRef(false);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const asset = useAssetUrlState(threadRef.environmentId, {
    _tag: "mod",
    modId: manifest.id,
    revision,
  });
  const state = useModState(threadRef, permissions);
  const subagents = useThreadTurnSubagents(threadRef)?.subagents;
  const theme = { appearance: useTheme().resolvedTheme, locale: useLocale() };
  const { name } = useModCopy()(mod);

  /** Does what the page asked, or returns the code its promise rejects with. */
  const answer = (request: Exclude<ModRequest, { method: "ready" }>): string | undefined => {
    switch (request.method) {
      case "storage.set": {
        const key = `t3code:mod:${manifest.id}`;
        const next = { ...getLocalStorageItem(key, ModStorage), [request.key]: request.value };
        if (JSON.stringify(next).length > MAX_STORAGE_LENGTH) return "storage-full";
        setLocalStorageItem(key, next, ModStorage);
        return undefined;
      }
      case "composer.insert": {
        if (!permissions.includes("composer")) return "not-permitted";
        const store = useComposerDraftStore.getState();
        const prompt = store.getComposerDraft(threadRef)?.prompt ?? "";
        store.setPrompt(threadRef, prompt === "" ? request.text : `${prompt}\n${request.text}`);
        return undefined;
      }
      case "agent.open": {
        const threadId = subagents?.find((agent) => agent.id === request.agentId)?.childThreadId;
        if (!threadId) return "no-thread";
        useRightPanelStore.getState().openThread(threadRef, threadId);
        return undefined;
      }
    }
  };

  const receive = useEffectEvent((event: MessageEvent<unknown>) => {
    if (event.source === null || event.source !== frameRef.current?.contentWindow) return;
    const message = Option.getOrUndefined(decodeModMessage(event.data));
    if (message === undefined) return;
    const { id, request } = message;
    if (request.method === "ready") {
      setStatus("ready");
      const storage = getLocalStorageItem(`t3code:mod:${manifest.id}`, ModStorage) ?? {};
      postTo(frameRef.current, { kcode: 1, type: "init", state, theme, storage, permissions });
      return;
    }
    let error: string | undefined;
    try {
      error = answer(request);
    } catch {
      error = "failed";
    }
    postTo(frameRef.current, {
      kcode: 1,
      type: "reply",
      id,
      ...(error === undefined ? {} : { error }),
    });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- listens to the mod's page, which only speaks through window messages
  useEffect(() => {
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);

  // The state is derived again on every render; its text says whether the page needs it.
  const stateJson = JSON.stringify(state);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the mod's page, outside React, on the current state
  useEffect(() => {
    if (status === "ready")
      postTo(frameRef.current, { kcode: 1, type: "state", state: JSON.parse(stateJson) });
  }, [status, stateJson]);
  const { appearance, locale } = theme;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the mod's page, outside React, on the current theme
  useEffect(() => {
    if (status === "ready")
      postTo(frameRef.current, { kcode: 1, type: "theme", theme: { appearance, locale } });
  }, [status, appearance, locale]);

  const url = asset._tag === "Success" ? asset.url : null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a page that breaks says nothing, so only a timer can tell
  useEffect(() => {
    if (url === null || status !== "loading") return;
    const timer = setTimeout(() => setStatus("failed"), READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [url, status]);

  if (asset._tag === "Failure" || status === "failed") {
    return manifest.slot === "panel" ? (
      <p className="p-4 text-sm text-muted-foreground" role="status">
        <T>This mod did not start.</T>
      </p>
    ) : null;
  }
  return url === null ? null : (
    <iframe
      ref={frameRef}
      src={url}
      title={name}
      className={className}
      sandbox="allow-scripts"
      allow="autoplay"
      // A sandboxed page can still send itself elsewhere. That is not the mod any more: stop it.
      onLoad={() => {
        if (loaded.current) setStatus("failed");
        loaded.current = true;
      }}
      // An unmatched color scheme would paint an opaque page behind a transparent mod.
      style={{ colorScheme: appearance }}
      hidden={manifest.slot === "background"}
    />
  );
}
