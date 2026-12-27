import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { InstalledMod } from "@t3tools/contracts/mods";
import { type ModDrag, overlayScale } from "@t3tools/shared/mods";
import { Link } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { GripIcon, Settings2Icon } from "lucide-react";
import { type PointerEvent, useRef, useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { ModFrame } from "./ModFrame";
import { useModCopy, useRunningMods } from "./useMods";

const LAYER_SLOTS = ["overlay", "background"] as const;
const DEFAULT_SIZE = 96;
const EDGE = 8;
/** Clears the message box, so a mod never starts on top of Send or an approval. */
const START_BOTTOM = 184;
const START_RIGHT = 24;
/** Mods that were never moved stand side by side. */
const START_GAP = 112;
const STEP = 24;

const Position = Schema.Struct({ right: Schema.Number, bottom: Schema.Number });

/** Mods that float over the app or only make sound. Under `hidden` they keep running unseen. */
export function ModLayer({
  environmentId,
  threadRef,
  hidden,
}: {
  readonly environmentId: EnvironmentId;
  /** Null while no started thread is open; mods then rest. */
  readonly threadRef: ScopedThreadRef | null;
  readonly hidden: boolean;
}) {
  const mods = useRunningMods(environmentId, LAYER_SLOTS);
  const overlays = mods.filter((mod) => mod.manifest.slot === "overlay");
  return mods.map((mod) =>
    mod.manifest.slot === "overlay" ? (
      <ModOverlay
        key={`${mod.manifest.id}:${mod.revision}`}
        mod={mod}
        environmentId={environmentId}
        threadRef={threadRef}
        hidden={hidden}
        startRight={START_RIGHT + overlays.indexOf(mod) * START_GAP}
      />
    ) : (
      <ModFrame
        key={`${mod.manifest.id}:${mod.revision}`}
        mod={mod}
        environmentId={environmentId}
        threadRef={threadRef}
      />
    ),
  );
}

function ModOverlay({
  mod,
  environmentId,
  threadRef,
  hidden,
  startRight,
}: {
  readonly mod: InstalledMod;
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef | null;
  readonly hidden: boolean;
  readonly startRight: number;
}) {
  const gt = useGT();
  const { name } = useModCopy()(mod);
  const { id, width: pageWidth = DEFAULT_SIZE, height: pageHeight = DEFAULT_SIZE } = mod.manifest;
  const scale = useClientSettings((settings) => overlayScale(settings.modSettings[id]));
  const width = pageWidth * scale;
  const height = pageHeight * scale;
  const [saved, save] = useLocalStorage(
    `t3code:mod-position:${id}`,
    { right: startRight, bottom: START_BOTTOM },
    Position,
  );
  const [dragged, setDragged] = useState<typeof Position.Type | null>(null);
  /** Set only while the handle is held; a page that is dragged itself already knows. */
  const [byHandle, setByHandle] = useState<ModDrag | null>(null);
  const grabbed = useRef<{ x: number; y: number; from: typeof Position.Type } | null>(null);
  const pulledFrom = useRef<typeof Position.Type | null>(null);
  const { right, bottom } = dragged ?? saved;

  const within = (next: typeof Position.Type) => ({
    right: Math.max(EDGE, Math.min(next.right, window.innerWidth - width - EDGE)),
    bottom: Math.max(EDGE, Math.min(next.bottom, window.innerHeight - height - EDGE)),
  });
  const offset = (from: typeof Position.Type, { dx, dy }: ModDrag) =>
    within({ right: from.right - dx, bottom: from.bottom - dy });
  const move = (event: PointerEvent) => {
    const start = grabbed.current;
    if (start === null) return;
    const drag = { dx: event.clientX - start.x, dy: event.clientY - start.y };
    setByHandle(drag);
    setDragged(offset(start.from, drag));
  };
  const drop = () => {
    grabbed.current = null;
    if (dragged !== null) save(dragged);
    setDragged(null);
    setByHandle(null);
  };
  const pull = ({ dx, dy }: ModDrag, done: boolean) => {
    const from = (pulledFrom.current ??= { right, bottom });
    // The page measures on the screen, which browser zoom does not scale.
    const zoom = window.outerWidth / window.innerWidth || 1;
    const next = offset(from, { dx: dx / zoom, dy: dy / zoom });
    if (done) {
      pulledFrom.current = null;
      save(next);
    }
    setDragged(done ? null : next);
  };

  return (
    <div
      className={cn("group/mod fixed z-20", hidden && "invisible")}
      style={{
        width,
        height,
        // A window made smaller must not leave the mod outside it.
        right: `clamp(${EDGE}px, ${right}px, calc(100vw - ${width + EDGE}px))`,
        bottom: `clamp(${EDGE}px, ${bottom}px, calc(100vh - ${height + EDGE}px))`,
      }}
      data-mod={id}
    >
      <div
        className="origin-top-left"
        style={{ width: pageWidth, height: pageHeight, transform: `scale(${scale})` }}
      >
        <ModFrame
          mod={mod}
          environmentId={environmentId}
          threadRef={threadRef}
          // The frame would take the pointer from a drag that crosses it.
          className={cn("size-full border-0 bg-transparent", byHandle && "pointer-events-none")}
          drag={byHandle}
          onMove={pull}
        />
      </div>
      <div className="absolute -top-4 -left-2 flex gap-1 opacity-0 focus-within:opacity-100 group-hover/mod:opacity-100 pointer-coarse:opacity-100">
        <Button
          type="button"
          size="icon-xs"
          variant="outline"
          className="cursor-grab touch-none active:cursor-grabbing"
          aria-label={gt`Move ${name}`}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            grabbed.current = { x: event.clientX, y: event.clientY, from: { right, bottom } };
          }}
          onPointerMove={move}
          onPointerUp={drop}
          onPointerCancel={drop}
          onKeyDown={(event) => {
            const dx = { ArrowLeft: STEP, ArrowRight: -STEP }[event.key] ?? 0;
            const dy = { ArrowUp: STEP, ArrowDown: -STEP }[event.key] ?? 0;
            if (dx === 0 && dy === 0) return;
            event.preventDefault();
            save(within({ right: right + dx, bottom: bottom + dy }));
          }}
        >
          <GripIcon />
        </Button>
        <Button
          size="icon-xs"
          variant="outline"
          aria-label={gt`Settings for ${name}`}
          render={<Link to="/settings/mods" hash={`mod-${id}`} />}
        >
          <Settings2Icon />
        </Button>
      </div>
    </div>
  );
}
