import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { InstalledMod } from "@t3tools/contracts/mods";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { GripIcon } from "lucide-react";
import { type PointerEvent, useRef, useState } from "react";

import { useLocalStorage } from "~/hooks/useLocalStorage";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { ModFrame } from "./ModFrame";
import { useModCopy, useRunningMods } from "./useMods";

const LAYER_SLOTS = ["overlay", "background"] as const;
const DEFAULT_SIZE = 96;
const EDGE = 8;
/** Clears the message box, so a mod never starts on top of Send or an approval. */
const START_BOTTOM = 184;
const STEP = 24;

const Position = Schema.Struct({ right: Schema.Number, bottom: Schema.Number });

/** Mods that float over the app or only make sound. Under `hidden` they keep running unseen. */
export function ModLayer({
  threadRef,
  hidden,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly hidden: boolean;
}) {
  const mods = useRunningMods(threadRef.environmentId, LAYER_SLOTS);
  return mods.map((mod) =>
    mod.manifest.slot === "overlay" ? (
      <ModOverlay
        key={`${mod.manifest.id}:${mod.revision}`}
        mod={mod}
        threadRef={threadRef}
        hidden={hidden}
      />
    ) : (
      <ModFrame key={`${mod.manifest.id}:${mod.revision}`} mod={mod} threadRef={threadRef} />
    ),
  );
}

function ModOverlay({
  mod,
  threadRef,
  hidden,
}: {
  readonly mod: InstalledMod;
  readonly threadRef: ScopedThreadRef;
  readonly hidden: boolean;
}) {
  const gt = useGT();
  const { name } = useModCopy()(mod);
  const { id, width = DEFAULT_SIZE, height = DEFAULT_SIZE } = mod.manifest;
  const [saved, save] = useLocalStorage(
    `t3code:mod-position:${id}`,
    { right: 24, bottom: START_BOTTOM },
    Position,
  );
  const [dragged, setDragged] = useState<typeof Position.Type | null>(null);
  const grabbed = useRef<{ x: number; y: number; from: typeof Position.Type } | null>(null);
  const { right, bottom } = dragged ?? saved;

  const within = (next: typeof Position.Type) => ({
    right: Math.max(EDGE, Math.min(next.right, window.innerWidth - width - EDGE)),
    bottom: Math.max(EDGE, Math.min(next.bottom, window.innerHeight - height - EDGE)),
  });
  const move = (event: PointerEvent) => {
    const start = grabbed.current;
    if (start === null) return;
    setDragged(
      within({
        right: start.from.right - (event.clientX - start.x),
        bottom: start.from.bottom - (event.clientY - start.y),
      }),
    );
  };
  const drop = () => {
    grabbed.current = null;
    if (dragged !== null) save(dragged);
    setDragged(null);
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
      <ModFrame
        mod={mod}
        threadRef={threadRef}
        // The frame would take the pointer from a drag that crosses it.
        className={cn("size-full border-0 bg-transparent", dragged && "pointer-events-none")}
      />
      <div className="absolute -top-2 -left-2 opacity-0 focus-within:opacity-100 group-hover/mod:opacity-100 pointer-coarse:opacity-100">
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
      </div>
    </div>
  );
}
