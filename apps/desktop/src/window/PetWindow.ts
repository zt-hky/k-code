import type { PetWindowLanding, PetWindowPlace, PetWindowPoint } from "@t3tools/contracts/ipc";
import { petBubbleSpot } from "@t3tools/shared/mods";
import * as Electron from "electron";

/** Distance from the screen's corner to a pet that was never moved. */
const START_MARGIN = 24;

/** Sees through where the page draws nothing, and holds nothing but the pet. */
export const PET_WINDOW_OPTIONS: Electron.BrowserWindowConstructorOptions = {
  alwaysOnTop: true,
  backgroundColor: "#00000000",
  // Close Window in the app menu must not take the pet away; its own menu does that.
  closable: false,
  frame: false,
  fullscreenable: false,
  hasShadow: false,
  maximizable: false,
  minimizable: false,
  resizable: false,
  roundedCorners: false,
  show: false,
  skipTaskbar: true,
  transparent: true,
};

export function showPetWindow(pet: Electron.BrowserWindow, platform: NodeJS.Platform): void {
  // The lowest level that is above the Dock and the Windows taskbar, where the pet may stand.
  pet.setAlwaysOnTop(true, "pop-up-menu");
  if (platform === "darwin") {
    pet.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      // Electron's temporary UIElement transformation would remove the app from the Dock.
      skipTransformProcessType: true,
    });
  }
  pet.showInactive();
}

/**
 * Puts the pet where the page asks, inside the nearest screen, its bubble beside it, and says where
 * they ended up. It may stand on the Dock or taskbar, but not hide under the menu bar.
 */
export function placePetWindow(
  pet: Electron.BrowserWindow,
  main: Electron.BrowserWindow,
  place: PetWindowPlace,
  bubble: Electron.BrowserWindow | undefined,
  platform: NodeJS.Platform,
): PetWindowLanding {
  // The pet's page zooms with the app, so its window has to as well.
  const zoom = main.webContents.getZoomFactor();
  const width = Math.round(place.width * zoom);
  const height = Math.round(place.height * zoom);
  const display = Electron.screen.getDisplayMatching(
    place.at ? { ...rounded(place.at), width, height } : main.getBounds(),
  );
  const { workArea } = display;
  const screen = belowMenuBar(display);
  const displays = Electron.screen.getAllDisplays();
  const around = {
    screens: displays.map(belowMenuBar),
    floors: displays.map(({ workArea: { x, y, width, height } }) => ({ x, y, width, height })),
    layout: petScreenLayout(displays),
  };
  if (place.fill) {
    // Linux window managers push so big a window off their panels.
    const covered = platform === "linux" ? workArea : screen;
    pet.setBounds(covered);
    return { at: { x: covered.x, y: covered.y }, screen: covered, ...around, bubble: null };
  }
  const at = rounded(
    place.at ?? {
      x: workArea.x + workArea.width - width - START_MARGIN,
      y: workArea.y + workArea.height - height - START_MARGIN,
    },
  );
  const x = Math.max(screen.x, Math.min(at.x, screen.x + screen.width - width));
  const y = Math.max(screen.y, Math.min(at.y, screen.y + screen.height - height));
  // The size goes along every time: Windows drifts it when only the position is set.
  pet.setBounds({ x, y, width, height });
  if (!bubble || !place.bubble) return { at: { x, y }, screen, ...around, bubble: null };
  const size = {
    width: Math.round(place.bubble.width * zoom),
    height: Math.round(place.bubble.height * zoom),
  };
  const spot = petBubbleSpot({ x, y, width, height }, screen, size);
  bubble.setBounds({ ...rounded(spot), ...size });
  return { at: { x, y }, screen, ...around, bubble: { below: spot.below, lean: spot.lean } };
}

/**
 * Which screens there are and where. Their ids are left out: they may change when a screen is
 * plugged in again.
 */
const petScreenLayout = (displays: ReadonlyArray<Electron.Display>): string =>
  displays
    .map(({ label, bounds: { x, y, width, height } }) => `${label} ${width}x${height} ${x},${y}`)
    .toSorted()
    .join("; ");

/** Tells when screens come, go or change, until the returned function is called. */
export function watchPetScreens(onChange: () => void): () => void {
  const { screen } = Electron;
  screen.on("display-added", onChange);
  screen.on("display-removed", onChange);
  screen.on("display-metrics-changed", onChange);
  return () => {
    screen.off("display-added", onChange);
    screen.off("display-removed", onChange);
    screen.off("display-metrics-changed", onChange);
  };
}

const belowMenuBar = ({ bounds, workArea }: Electron.Display) => ({
  x: bounds.x,
  y: workArea.y,
  width: bounds.width,
  height: bounds.y + bounds.height - workArea.y,
});

const rounded = ({ x, y }: PetWindowPoint): PetWindowPoint => ({
  x: Math.round(x),
  y: Math.round(y),
});
