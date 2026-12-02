import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classify,
  functionTargets,
  MAINNET_FUNCTIONS,
  wantsDemucs,
} from "../scripts/change-scope.mjs";
import {
  resolveFunctionTargets,
  sourceFunctionNames,
} from "../scripts/source-functions.mjs";
import { readFileSync } from "node:fs";
test("deployment selects only affected services, including deleted files", () => {
  assert.deepEqual(classify(["src/App.tsx", "public/images/hero.avif"]), {
    hosting: true,
    functions: false,
    rules: false,
  });
  assert.deepEqual(classify(["functions/src/index.ts"]), {
    hosting: false,
    functions: true,
    rules: false,
  });
  assert.deepEqual(classify(["firestore.rules"]), {
    hosting: false,
    functions: false,
    rules: true,
  });
  assert.deepEqual(classify(["storage.rules"]), {
    hosting: false,
    functions: false,
    rules: true,
  });
  assert.deepEqual(classify(["src/api.ts", "functions/package-lock.json"]), {
    hosting: true,
    functions: true,
    rules: false,
  });
  assert.deepEqual(classify(["firebase.json"]), {
    hosting: true,
    functions: true,
    rules: true,
  });
  assert.deepEqual(
    classify(["README.md", ".github/workflows/production.yml"]),
    { hosting: false, functions: false, rules: false },
  );
});
test("authorization and workflow changes receive relevant PR validation without extra deployments", () => {
  assert.deepEqual(classify(["functions/src/index.ts"], true), {
    hosting: false,
    functions: true,
    rules: true,
  });
  assert.deepEqual(classify(["tests/site.spec.ts"], true), {
    hosting: true,
    functions: false,
    rules: false,
  });
  assert.deepEqual(classify([".github/workflows/production.yml"], true), {
    hosting: true,
    functions: true,
    rules: true,
  });
});
test("test-only backend edits do not redeploy production", () => {
  assert.deepEqual(classify(["functions/test/trading.test.js"]), {
    hosting: false,
    functions: false,
    rules: false,
  });
});

test("Mainnet-only changes target only Mainnet exports", () => {
  assert.equal(
    functionTargets(
      ["functions/mainnet/worker.js", "functions/index.js"],
      true,
    ),
    [...MAINNET_FUNCTIONS]
      .sort()
      .map((n) => "functions:" + n)
      .join(","),
  );
  const all = functionTargets(["functions/policy.js"]);
  assert.ok(all.includes("functions:generateStudioClip"));
  assert.ok(all.includes("functions:getProfile"));
  assert.ok(all.includes("functions:mainnetAnalyst"));
  assert.equal(all.includes("functions:qbChemApi"), false);
  assert.equal(all.includes("functions:qbChemOAuthCallback"), false);
  assert.notEqual(all, "functions");
});

test("worker and analyst edits deploy their own worker; shared model reaches both consumers", () => {
  assert.equal(
    functionTargets(["functions/mainnet/worker.js"]),
    "functions:mainnetWorker",
  );
  assert.equal(
    functionTargets(["functions/mainnet/analyst.js"]),
    "functions:mainnetAnalyst",
  );
  assert.equal(
    functionTargets(["functions/demo-config.js"]),
    "functions:mainnetAnalyst",
  );
  assert.equal(
    functionTargets(["functions/studio/lyria.js"]),
    "functions:generateStudioClip,functions:splitStudioClip",
  );
});

test("Demucs image changes are a separate deploy from the functions", () => {
  assert.equal(wantsDemucs(["services/demucs/Dockerfile", "src/App.tsx"]), true);
  assert.equal(wantsDemucs(["functions/studio/split.js"]), false);
  assert.equal(wantsDemucs(["README.md"]), false);
});

test("a full functions deploy names source exports and leaves project-only functions alone", () => {
  const source = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");
  const names = sourceFunctionNames(source);
  assert.ok(names.includes("generateStudioClip"));
  assert.equal(names.includes("qbChemApi"), false);
  assert.equal(names.includes("qbChemOAuthCallback"), false);
  const resolved = resolveFunctionTargets("functions", source);
  assert.equal(resolved.includes(",functions,"), false);
  assert.notEqual(resolved, "functions");
  assert.equal(resolveFunctionTargets("functions:getProfile", source), "functions:getProfile");
  assert.throws(() => resolveFunctionTargets("functions,functions:getProfile", source));
});
