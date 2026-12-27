import { useEffect, useId, useState } from "react";

import { runAgentEffectClock } from "~/lib/agentEffectClock";
import type { Scene } from "./petErrands";
import { lookStyle, type PetLook } from "./petLook";
import { type ItemName, ITEMS, SCENE_STYLES, SCENES } from "./petSceneArt";

/** A long command keeps its scene, but the scene stops moving. */
const REST_AFTER_MS = 15_000;

/** Next to the pet its things look like toys at their full size. Pixels need a little more room. */
export const propsScale = ({ pixel }: PetLook) => (pixel ? 0.74 : 0.62);

/** Its box in pixels, which its drawing fills. */
export const sceneSize = ({ name, unit }: Scene) => ({
  width: SCENES[name].width * unit,
  height: SCENES[name].height * unit,
});

/**
 * Redraws what it is used on in squares as large as those of a pixel pet: it takes the color at the
 * middle of each and spreads it. That works for an odd size only.
 */
function PixelFilter({ id, unit }: { readonly id: string; readonly unit: number }) {
  const size = 2 * Math.max(1, Math.round((4 * unit - 1) / 2)) + 1;
  const middle = (size - 1) / 2;
  return (
    <svg aria-hidden width="0" height="0" style={{ position: "absolute" }}>
      <filter id={id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
        <feFlood x={middle} y={middle} width="1" height="1" />
        <feComposite width={size} height={size} />
        <feTile result="middles" />
        <feComposite in="SourceGraphic" in2="middles" operator="in" />
        <feMorphology operator="dilate" radius={middle} />
      </filter>
    </svg>
  );
}

/** Where the pet works: the cabinet it searches, the globe it circles, the book it reads. */
export function PetScene(props: SceneProps) {
  return <MovingScene key={`${props.scene.name}:${props.scene.x}`} {...props} />;
}

interface SceneProps {
  readonly scene: Scene;
  readonly look: PetLook;
  /** Takes its own size instead of filling its box. */
  readonly sized?: boolean;
}

function MovingScene({ scene, look, sized = false }: SceneProps) {
  const { name, step, unit } = scene;
  const { width, height, art } = SCENES[name];
  const filter = useId();
  const [still, setStill] = useState(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only a timer can tell that the scene has played long enough
  useEffect(() => {
    const timer = setTimeout(() => setStill(true), REST_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div
      ref={(element) => {
        if (element) runAgentEffectClock(element.ownerDocument);
      }}
      aria-hidden
      data-pet-scene=""
      data-step={step}
      data-still={still || undefined}
      style={{
        ...lookStyle(look),
        ...(sized ? sceneSize(scene) : { width: "100%", height: "100%" }),
        pointerEvents: "none",
      }}
    >
      <style>{SCENE_STYLES}</style>
      {look.pixel ? <PixelFilter id={filter} unit={unit} /> : null}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        width="100%"
        height="100%"
        style={look.pixel ? { filter: `url(#${CSS.escape(filter)})` } : undefined}
        dangerouslySetInnerHTML={{ __html: art }}
      />
    </div>
  );
}

const SNACKS: Partial<Record<ItemName, true>> = {
  boba: true,
  coffee: true,
  icecream: true,
  donut: true,
};

/** What the pet holds: its lens, or what it brings back. */
export function PetItem({
  item,
  look,
  unit,
  fills = false,
}: {
  readonly item: ItemName;
  readonly look: PetLook;
  readonly unit: number;
  /** Fills its box instead of lying in the pet's hand. */
  readonly fills?: boolean;
}) {
  const filter = useId();
  return (
    <>
      {look.pixel ? <PixelFilter id={filter} unit={unit} /> : null}
      <svg
        aria-hidden
        data-pet-sips={SNACKS[item] ? "" : undefined}
        viewBox="0 0 46 48"
        style={{
          ...lookStyle(look),
          ...(fills
            ? { display: "block", width: "100%" }
            : { position: "absolute", right: 0, bottom: "2%", width: "36%" }),
          height: "auto",
          overflow: "visible",
          strokeLinejoin: "round",
          strokeLinecap: "round",
          pointerEvents: "none",
          filter: look.pixel ? `url(#${CSS.escape(filter)})` : undefined,
        }}
        dangerouslySetInnerHTML={{ __html: ITEMS[item] }}
      />
    </>
  );
}
