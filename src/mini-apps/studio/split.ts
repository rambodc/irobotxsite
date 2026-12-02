import { httpsCallable } from "firebase/functions";
import { functions, verifyBrowser } from "../../firebaseClient";
import { STEM_NAMES, type StemName } from "./model";

export interface StemFile {
  name: StemName;
  storagePath: string;
  contentType: string;
  duration: number;
}

export interface StemSplitResult {
  clipId: string;
  stems: StemFile[];
}

export function isStemName(value: string): value is StemName {
  return (STEM_NAMES as readonly string[]).includes(value);
}

export async function requestStemSplit(clipId: string): Promise<StemSplitResult> {
  await verifyBrowser();
  const call = httpsCallable<{ clipId: string }, StemSplitResult>(functions, "splitStudioClip", { timeout: 910000 });
  return (await call({ clipId })).data;
}

export function splitErrorMessage(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : "";
  if (code.includes("deadline-exceeded"))
    return message || "The split took too long and was stopped. Try again. A fresh start is slower, so a second try is usually quicker.";
  if (code.includes("resource-exhausted"))
    return message || "You've used today's 20 stem splits. The limit resets at midnight UTC.";
  if (code.includes("permission-denied")) return message || "Only clips generated with Lyria can be split.";
  if (code.includes("not-found")) return message || "That generated clip could not be found.";
  if (code.includes("invalid-argument")) return message || "Choose a generated clip to split.";
  if (code.includes("failed-precondition")) return message || "Stem splitting is not configured yet.";
  if (code.includes("unauthenticated")) return "Sign in again to split a clip.";
  if (code.startsWith("appCheck/")) return "Browser verification could not complete. Reload this page and try again.";
  return "Stem splitting didn't finish. Try again in a moment.";
}
