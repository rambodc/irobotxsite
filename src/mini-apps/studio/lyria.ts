import { httpsCallable } from "firebase/functions";
import { getBytes, getStorage, ref } from "firebase/storage";
import { functions, verifyBrowser } from "../../firebaseClient";

export { isOwnedStudioPath, isLyriaStoragePath, isStemStoragePath } from "./model";

export interface StudioClipRequest {
  prompt: string;
  vocals: boolean;
  lyrics: string;
  bpm: number;
  key: string | null;
}

export interface StudioClipResult {
  assetId: string;
  storagePath: string;
  contentType: string;
  audioBase64: string;
  loopBpm: number;
}

export function clipTitle(prompt: string): string {
  const clean = prompt.replace(/\s+/g, " ").trim();
  return clean.length > 48 ? `${clean.slice(0, 47)}…` : clean || "Generated clip";
}

export function decodeBase64(value: string): ArrayBuffer {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

export function studioErrorMessage(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : "";
  if (code.includes("resource-exhausted"))
    return message || "You've used today's 50 music generations. The limit resets at midnight UTC.";
  if (code.includes("failed-precondition"))
    return message || "That prompt was blocked by the music safety filter. Try a different description.";
  if (code.includes("invalid-argument")) return message || "Write a short description of the clip you want.";
  if (code.includes("unauthenticated")) return "Sign in again to generate a clip.";
  if (code.includes("permission-denied")) return "Your account does not have access to generate clips.";
  if (code.startsWith("appCheck/"))
    return "Browser verification could not complete. Reload this page and try again.";
  return "The music service didn't respond. Try again in a moment.";
}

export async function requestStudioClip(input: StudioClipRequest): Promise<StudioClipResult> {
  await verifyBrowser();
  const call = httpsCallable<StudioClipRequest, StudioClipResult>(functions, "generateStudioClip");
  return (await call(input)).data;
}

export async function downloadStudioAudio(path: string): Promise<ArrayBuffer> {
  const bytes = await getBytes(ref(getStorage(), path), 12_000_000);
  return bytes.slice(0);
}
