import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { Button } from "../ui/button";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { ModFrame } from "./ModFrame";
import { useModCopy, useRunningMods } from "./useMods";

const PANEL_SLOTS = ["panel"] as const;

/** The mods that open beside the chat, one at a time; only the shown one runs. */
export function ModsPanel({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const copy = useModCopy();
  const mods = useRunningMods(threadRef.environmentId, PANEL_SLOTS);
  const [shownId, setShownId] = useLocalStorage("t3code:mod-panel", "agent-stage", Schema.String);
  const shown = mods.find((mod) => mod.manifest.id === shownId) ?? mods[0];
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-3 py-2">
        {mods.length > 1 && shown ? (
          <ToggleGroup
            aria-label={gt`Mod`}
            value={[shown.manifest.id]}
            onValueChange={([next]) => {
              if (next) setShownId(next);
            }}
          >
            {mods.map((mod) => (
              <Toggle key={mod.manifest.id} value={mod.manifest.id}>
                {copy(mod).name}
              </Toggle>
            ))}
          </ToggleGroup>
        ) : null}
        <Button size="xs" variant="ghost" className="ml-auto" render={<Link to="/settings/mods" />}>
          <T>Manage mods</T>
        </Button>
      </div>
      {shown ? (
        <ModFrame
          key={`${shown.manifest.id}:${shown.revision}`}
          mod={shown}
          environmentId={threadRef.environmentId}
          threadRef={threadRef}
          className="min-h-0 w-full flex-1 border-0"
        />
      ) : (
        <p className="p-4 text-sm text-muted-foreground">
          <T>No mod with a panel is on.</T>
        </p>
      )}
    </div>
  );
}
