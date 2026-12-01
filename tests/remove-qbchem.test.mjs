import test from "node:test";
import assert from "node:assert/strict";
import {
  isQbChemChannel,
  isQbChemCollection,
  isQbChemFunction,
  isQbChemObject,
  isQbChemSecret,
} from "../scripts/remove-qbchem.mjs";

test("QB Chem cleanup only matches QB Chem names", () => {
  for (const name of ["qbChemItems", "qbChemRecipes", "qbChemRuns", "qbChemSyncLog", "qbChemOAuthStates", "qbChemConfig"]) {
    assert.equal(isQbChemCollection(name), true);
  }
  for (const name of ["users", "studioGenerations", "rateLimits", "contactSubmissions", "auditEvents"]) {
    assert.equal(isQbChemCollection(name), false);
  }
  assert.equal(isQbChemSecret("projects/irobotxsite/secrets/QBO_CLIENT_ID"), true);
  assert.equal(isQbChemSecret("projects/irobotxsite/secrets/QBO_CLIENT_SECRET"), true);
  assert.equal(isQbChemSecret("projects/irobotxsite/secrets/QBCHEM_TOKEN"), true);
  for (const name of ["RESEND_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "XRPL_MAINNET_TRADER_SEED"]) {
    assert.equal(isQbChemSecret(`projects/irobotxsite/secrets/${name}`), false);
  }
  assert.equal(isQbChemFunction("qbChemApi"), true);
  assert.equal(isQbChemFunction("qbChemOAuthCallback"), true);
  assert.equal(isQbChemFunction("generateStudioClip"), false);
  assert.equal(isQbChemChannel("qbchem-preview"), true);
  assert.equal(isQbChemChannel("live"), false);
  assert.equal(isQbChemChannel("review-aqnx0z79"), false);
  assert.equal(isQbChemObject("qbChem/items/a.png"), true);
  assert.equal(isQbChemObject("users/abc/studio/clip.mp3"), false);
});
