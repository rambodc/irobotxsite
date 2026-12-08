import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { isExplorerBlocked } from "../src/mini-apps/explorer/device.ts";
import { stagesInOrder } from "../src/mini-apps/explorer/stages/index.ts";
import { tileGroundMetres } from "../src/mini-apps/explorer/scene/map.ts";
import { INJECTOR_Y, LATERAL, PRODUCER_Y, sampleWell, wellPhase } from "../src/mini-apps/explorer/world.ts";

const fallback = JSON.parse(
  readFileSync(new URL("../src/mini-apps/explorer/fallback.json", import.meta.url), "utf8"),
);
const ids = ["land", "explore", "drill", "complete", "produce", "reclaim"];

test("explorer stages match placeholder copy and stay free of invented figures", () => {
  const stages = stagesInOrder();
  expect(stages.map((stage) => stage.id)).toEqual(ids);
  expect(Object.keys(fallback)).toEqual(ids);
  expect(/\d{2,}/.test(JSON.stringify(fallback))).toBe(false);
  for (const stage of stages) {
    const copy = fallback[stage.id];
    expect(copy.title.length).toBeGreaterThan(0);
    expect(copy.caption.length).toBeGreaterThan(0);
    expect(copy.steps.length).toBeGreaterThan(0);
    expect(copy.steps.length).toBeLessThanOrEqual(6);
    expect(new Set(stage.hotspots.map((hotspot) => hotspot.id))).toEqual(
      new Set(copy.hotspots.map((hotspot) => hotspot.id)),
    );
    expect(stage.camera.position).toHaveLength(3);
    expect(stage.camera.target).toHaveLength(3);
    expect(typeof stage.preferCutaway).toBe("boolean");
  }
  expect(fallback.produce.methods.steam).toBeTruthy();
  expect(fallback.produce.methods.electric).toBeTruthy();
});

test("desktop gate matches narrow and touch-only devices", () => {
  expect(isExplorerBlocked({ width: 390, coarse: true, hover: false })).toBe(true);
  expect(isExplorerBlocked({ width: 1366, coarse: true, hover: false })).toBe(true);
  expect(isExplorerBlocked({ width: 900, coarse: false, hover: true })).toBe(true);
  expect(isExplorerBlocked({ width: 1440, coarse: false, hover: true })).toBe(false);
  expect(isExplorerBlocked({ width: 1440, coarse: true, hover: true })).toBe(false);
});

test("the well pair stays stacked and the phase names follow the bit", () => {
  const producer = sampleWell("producer", 0, 20);
  const injector = sampleWell("injector", 0, 20);
  const last = 19 * 3;
  expect(injector[last + 1] - producer[last + 1]).toBe(5);
  expect(INJECTOR_Y - PRODUCER_Y).toBe(5);
  expect(producer[last]).toBeGreaterThan(800);
  expect(producer[last]).toBeLessThan(LATERAL + 400);
  expect(producer[last + 1]).toBeLessThan(-300);
  expect(tileGroundMetres()).toBeGreaterThan(70_000);
  expect(tileGroundMetres()).toBeLessThan(110_000);
  expect(wellPhase(0)).toBe("Ready to drill");
  expect(wellPhase(0.2)).toBe("Vertical section");
  expect(wellPhase(0.45)).toBe("Building the curve");
  expect(wellPhase(0.8)).toBe("Horizontal section");
  expect(wellPhase(1)).toBe("Pair drilled");
});
