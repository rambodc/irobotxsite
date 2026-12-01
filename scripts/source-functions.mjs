import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** Cloud Functions exported from functions/index.js. Project-only functions are not included. */
export function sourceFunctionNames(source) {
  const names = new Set();
  const add = (chunk) => {
    for (const part of chunk.split(",")) {
      const piece = part.trim();
      if (!piece) continue;
      const name = piece.split(/\s+as\s+/).pop().trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
    }
  };
  for (const match of source.matchAll(/export const \{([^}]+)\}/g)) add(match[1]);
  for (const match of source.matchAll(/export \{([^}]+)\}/g)) add(match[1]);
  for (const match of source.matchAll(/export const ([A-Za-z_$][\w$]*)\s*=/g)) names.add(match[1]);
  return [...names].sort();
}

export function sourceFunctionTargets(source) {
  const names = sourceFunctionNames(source);
  if (!names.length) throw new Error("No Cloud Functions are exported from functions/index.js");
  return names.map((name) => `functions:${name}`).join(",");
}

/** A codebase-wide `functions` target would delete functions that exist only in the project. */
export function resolveFunctionTargets(spec, source) {
  if (spec == null || spec === "" || spec === "functions") return sourceFunctionTargets(source);
  const parts = spec.split(",").filter(Boolean);
  if (
    !parts.length ||
    parts.some((part) => part === "functions" || !/^functions:[A-Za-z_$][\w$]*$/.test(part))
  ) {
    throw new Error("Refusing a functions deploy that could delete project-only functions");
  }
  return parts.join(",");
}

const indexSource = () => readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const spec = process.argv[2] ?? "functions";
  process.stdout.write(`${resolveFunctionTargets(spec, indexSource())}\n`);
}
