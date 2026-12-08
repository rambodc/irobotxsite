/**
 * Future Grok assistant. Not wired up.
 *
 * The question box should later call a Firebase callable, for example
 * `askExplorer`, with `{ stage, question }`. That function lives in
 * `functions/` and is the only place that talks to the xAI Grok API.
 * The API key belongs in Secret Manager (or the function's secret binding)
 * and must never be shipped to the browser, written to Firestore, or logged.
 */
export type ExplorerQuestion = {
  stage: string;
  question: string;
};

export type ExplorerAnswer = {
  answer: string;
};

export const EXPLORER_ASK_PLACEHOLDER =
  "Coming soon. You’ll be able to ask about this well in plain language.";
