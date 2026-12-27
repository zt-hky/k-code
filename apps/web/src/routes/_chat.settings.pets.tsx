import { createFileRoute } from "@tanstack/react-router";
import { PetsSettingsPanel } from "../components/settings/PetsSettingsPanel";

export const Route = createFileRoute("/_chat/settings/pets")({ component: PetsSettingsPanel });
