import type { PetWindowPlace, PetWindowPoint } from "@t3tools/contracts/ipc";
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
  pet.setAlwaysOnTop(true, platform === "darwin" ? "floating" : "normal");
  if (platform === "darwin") {
    pet.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      // Electron's temporary UIElement transformation would remove the app from the Dock.
      skipTransformProcessType: true,
    });
  }
  pet.showInactive();
}

/** Puts the pet where the page asks, inside the nearest screen, and says where it ended up. */
export function placePetWindow(
  pet: Electron.BrowserWindow,
  main: Electron.BrowserWindow,
  place: PetWindowPlace,
): PetWindowPoint {
  // The pet's page zooms with the app, so its window has to as well.
  const zoom = main.webContents.getZoomFactor();
  const width = Math.round(place.width * zoom);
  const height = Math.round(place.height * zoom);
  const { workArea } = Electron.screen.getDisplayMatching(
    place.at ? { ...rounded(place.at), width, height } : main.getBounds(),
  );
  const right = workArea.x + workArea.width - width;
  const bottom = workArea.y + workArea.height - height;
  const at = rounded(place.at ?? { x: right - START_MARGIN, y: bottom - START_MARGIN });
  const x = Math.max(workArea.x, Math.min(at.x, right));
  const y = Math.max(workArea.y, Math.min(at.y, bottom));
  // The size goes along every time: Windows drifts it when only the position is set.
  pet.setBounds({ x, y, width, height });
  return { x, y };
}

const rounded = ({ x, y }: PetWindowPoint): PetWindowPoint => ({
  x: Math.round(x),
  y: Math.round(y),
});
