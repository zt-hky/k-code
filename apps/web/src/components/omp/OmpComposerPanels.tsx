import { useAtomValue } from "@effect/atom-react";
import { lazy, Suspense } from "react";

import { ompPanelAtom, setOmpPanelOpen } from "./ompPanelState";
import type { OmpPanelProps } from "./ompPanelTypes";

const OmpPanelHost = lazy(() =>
  import("./OmpPanelHost").then((module) => ({ default: module.OmpPanelHost })),
);

/** The one place a composer's Oh My Pi popups are mounted. */
export function OmpComposerPanels({
  composerKey,
  target,
  ...props
}: Omit<OmpPanelProps, "open" | "onOpenChange" | "target"> & {
  readonly composerKey: string;
  /** Null while the composer's model is not served by Oh My Pi. */
  readonly target: OmpPanelProps["target"] | null;
}) {
  const state = useAtomValue(ompPanelAtom);
  if (target === null || state === null || state.composerKey !== composerKey) return null;
  return (
    <Suspense fallback={null}>
      <OmpPanelHost
        {...props}
        target={target}
        panel={state.panel}
        open={state.open}
        onOpenChange={setOmpPanelOpen}
      />
    </Suspense>
  );
}
