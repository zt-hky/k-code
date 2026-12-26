import type { BuiltInLayoutId, LayoutShape } from "@t3tools/client-runtime/layouts";
import type { Layout } from "@t3tools/contracts/settings";
import { msg, useMessages } from "gt-react";

const BUILT_IN_LAYOUT_NAMES: Record<BuiltInLayoutId, string> = {
  focus: msg("Focus"),
  review: msg("Review"),
  cockpit: msg("Cockpit"),
};

export function useLayoutName(): (layout: LayoutShape | Layout) => string {
  const m = useMessages();
  return (layout) =>
    "name" in layout ? layout.name : m(BUILT_IN_LAYOUT_NAMES[layout.id as BuiltInLayoutId]);
}
