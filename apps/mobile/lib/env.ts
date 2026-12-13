/**
 * Where the API lives. The default works on a laptop with the API on :4000 and
 * the Expo web target. A real phone needs the machine's LAN address, for
 * example `EXPO_PUBLIC_API_URL=http://192.168.1.20:4000/api/v1` in
 * `apps/mobile/.env`. `localhost` on an Android emulator means the emulator
 * itself, not the host.
 */
const configured = process.env.EXPO_PUBLIC_API_URL?.trim();

export const API_BASE_URL = (
  configured && configured.length > 0 ? configured : "http://localhost:4000/api/v1"
).replace(/\/+$/, "");
