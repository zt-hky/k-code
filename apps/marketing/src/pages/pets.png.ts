import type { APIRoute } from "astro";

import { petSheet } from "../lib/pets";

export const GET: APIRoute = async () => new Response(new Uint8Array(await petSheet()));
