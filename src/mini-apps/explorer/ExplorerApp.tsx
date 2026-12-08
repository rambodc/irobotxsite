import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { Link } from "../../App";
import { auth } from "../../firebaseClient";
import { hasWebGL, useReducedMotion } from "../../site/motion";
import { EXPLORER_ASK_PLACEHOLDER } from "./ask";
import { FALLBACK_CONTENT, loadExplorerContent } from "./content";
import { DesktopGate } from "./DesktopGate";
import { SATELLITE_POSE, ZOOM_POSE, placeOnMap } from "./scene/map";
import { useDesktopExplorer } from "./device";
import { loadExplorerState, saveExplorerState } from "./progress";
import { stageById, stagesInOrder } from "./stages";
import { toolsFor } from "./tools";
import { STAGE_IDS, type ExplorerContent, type ExplorerState, type StageId } from "./types";
import "./explorer.css";

const ExplorerScene = lazy(() => import("./scene/ExplorerScene"));

type Account = { uid: string; email: string | null };
type Panel = { title: string; body: string };

function readStageParam(): StageId | null {
  const value = new URLSearchParams(location.search).get("stage");
  if (value && (STAGE_IDS as readonly string[]).includes(value)) return value as StageId;
  return null;
}

function openingView(): "satellite" | "zoom" | "site" {
  const params = new URLSearchParams(location.search);
  if (params.get("stage")) return "site";
  if (params.get("view") === "zoom") return "zoom";
  return "satellite";
}

const OVERVIEW = {
  kicker: "Opening",
  title: "Athabasca, from above",
  flyingTitle: "Dropping in",
  caption:
    "Real satellite imagery of the Athabasca oil sands. Fort McMurray is to the northwest, Christina Lake near the middle. The pad we visit next is a sketch set in this region, not a real lease.",
  flyingCaption: "Leaving the regional view and dropping toward the sketched well pad.",
  steps: ["Look across the region", "Find Christina Lake", "Drop down to the well pad"],
};

function initialState(): ExplorerState {
  const stage = readStageParam() ?? "land";
  return {
    stage,
    paused: false,
    cutaway: stageById(stage).preferCutaway,
    method: "steam",
    year: 3,
    drill: 0,
    steer: 0,
    flowOn: false,
    notes: "",
  };
}

export default function ExplorerApp() {
  const desktop = useDesktopExplorer();
  const reducedMotion = useReducedMotion();
  const [webgl] = useState(hasWebGL);
  const [content, setContent] = useState<ExplorerContent>(FALLBACK_CONTENT);
  const [state, setState] = useState<ExplorerState>(initialState);
  const [holding, setHolding] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [saveLabel, setSaveLabel] = useState("");
  const [ready, setReady] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const drillRef = useRef(0);
  const dirty = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const [opening] = useState(openingView);
  const [arrived, setArrived] = useState(opening === "site");
  const [flying, setFlying] = useState(false);
  const [snap, setSnap] = useState(0);
  const [mapReady, setMapReady] = useState(opening === "site");
  const onMapReady = useCallback(() => setMapReady(true), []);

  useEffect(() => {
    document.documentElement.classList.add("ex-lock");
    return () => document.documentElement.classList.remove("ex-lock");
  }, []);

  useEffect(() => {
    let live = true;
    loadExplorerContent()
      .then((next) => {
        if (live) setContent(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => onAuthStateChanged(auth, (user) => {
    setAccount(user ? { uid: user.uid, email: user.email } : null);
    if (!user) {
      setSaveLabel("");
      setHydrated(false);
    }
  }), []);

  useEffect(() => {
    if (!account) return;
    let cancel = false;
    loadExplorerState(account.uid)
      .then((saved) => {
        if (cancel || !saved || dirty.current) return;
        if (!new URLSearchParams(location.search).get("view")) {
          setArrived(true);
          setSnap((value) => value + 1);
        }
        const query = readStageParam();
        drillRef.current = saved.drill;
        setState((prev) => ({
          ...prev,
          ...saved,
          stage: query ?? saved.stage,
          cutaway: query ? stageById(query).preferCutaway : saved.cutaway,
        }));
      })
      .catch(() => {
        if (!cancel) setSaveLabel("Couldn’t load your saved place");
      })
      .finally(() => {
        if (!cancel) setHydrated(true);
      });
    return () => {
      cancel = true;
    };
  }, [account]);

  useEffect(() => {
    if (!account || !hydrated || !dirty.current) return;
    setSaveLabel("Saving…");
    const handle = window.setTimeout(() => {
      saveExplorerState(account.uid, state)
        .then(() => setSaveLabel("Place saved"))
        .catch(() => setSaveLabel("Couldn’t save"));
    }, 700);
    return () => window.clearTimeout(handle);
  }, [account, hydrated, state]);

  useEffect(() => {
    if (!holding) drillRef.current = state.drill;
  }, [holding, state.drill]);

  useEffect(() => {
    if (!holding) return;
    let frame = 0;
    const origin = drillRef.current;
    const started = performance.now();
    let lastUi = 0;
    const tick = (now: number) => {
      const drill = Math.min(1, origin + ((now - started) / 1000) * 0.25);
      drillRef.current = drill;
      if (now - lastUi >= 100 || drill >= 1) {
        lastUi = now;
        dirty.current = true;
        setState((prev) => (prev.drill === drill ? prev : { ...prev, drill }));
      }
      if (drill < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [holding]);

  const stages = useMemo(() => stagesInOrder(), []);
  const index = Math.max(0, stages.findIndex((item) => item.id === state.stage));
  const stage = stages[index];
  const copy = content[stage.id];

  const patch = useCallback((partial: Partial<ExplorerState>) => {
    dirty.current = true;
    if (typeof partial.drill === "number") drillRef.current = partial.drill;
    if (partial.stage) setHolding(false);
    setState((prev) => ({ ...prev, ...partial }));
  }, []);

  const go = useCallback((id: StageId) => {
    const next = stageById(id);
    const url = new URL(location.href);
    url.searchParams.set("stage", id);
    url.searchParams.delete("view");
    history.replaceState({}, "", `${url.pathname}${url.search}`);
    setPanel(null);
    setHolding(false);
    setArrived(true);
    setFlying(false);
    setSnap((value) => value + 1);
    patch({ stage: id, cutaway: next.preferCutaway });
  }, [patch]);

  const beginDescent = useCallback(() => {
    if (arrived || flying) return;
    setFlying(true);
    setPanel(null);
    if (reducedMotion) {
      setArrived(true);
      setSnap((value) => value + 1);
      return;
    }
    window.setTimeout(() => setArrived(true), 4800);
  }, [arrived, flying, reducedMotion]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (event.key === "ArrowRight" && !arrived) {
        event.preventDefault();
        beginDescent();
      } else if (event.key === "ArrowRight" && index < stages.length - 1) {
        event.preventDefault();
        go(stages[index + 1].id);
      } else if (event.key === "ArrowLeft" && index > 0) {
        event.preventDefault();
        go(stages[index - 1].id);
      } else if (event.key === "Escape") setPanel(null);
      else if (event.code === "Space" && state.stage === "drill") {
        event.preventDefault();
        setHolding(event.type === "keydown");
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    };
  }, [arrived, beginDescent, go, index, stages, state.stage]);

  const caption = !arrived
    ? flying
      ? OVERVIEW.flyingCaption
      : OVERVIEW.caption
    : stage.id === "produce"
      ? (copy.methods?.[state.method] ?? copy.caption)
      : copy.caption;
  const heading = !arrived ? (flying ? OVERVIEW.flyingTitle : OVERVIEW.title) : copy.title;
  const kicker = !arrived ? OVERVIEW.kicker : copy.kicker;
  const steps = !arrived ? OVERVIEW.steps : copy.steps;
  const pose = arrived ? stage.camera : opening === "zoom" && !flying ? ZOOM_POSE : flying ? stage.camera : SATELLITE_POSE;
  const hotspots = !arrived
    ? [
        { id: "fort-mcmurray", title: "Fort McMurray", position: placeOnMap(48, 78, 8) },
        { id: "christina-lake", title: "Christina Lake", position: placeOnMap(49, 80, 8) },
      ]
    : stage.hotspots
        .filter((anchor) => state.cutaway || !anchor.underground)
        .map((anchor) => ({
          id: anchor.id,
          position: anchor.position,
          title: copy.hotspots.find((item) => item.id === anchor.id)?.title ?? anchor.id,
        }));

  if (!desktop) return <DesktopGate content={content} />;

  return (
    <main
      className="ex-app"
      data-ready={ready || sceneFailed || !webgl ? "true" : "false"}
      data-map={mapReady ? "ready" : "loading"}
      data-view={arrived ? "site" : flying || opening === "zoom" ? "zoom" : "satellite"}
      data-stage={state.stage}
    >
      <div className="ex-stage">
        {webgl && !sceneFailed && (
          <SceneBoundary onError={() => setSceneFailed(true)}>
            <Suspense fallback={null}>
              <ExplorerScene
                stageId={state.stage}
                pose={pose}
                showMap={!arrived && opening !== "site"}
                revealSite={arrived || flying || opening === "zoom"}
                snap={snap}
                paused={state.paused}
                cutaway={state.cutaway}
                year={state.year}
                method={state.method}
                flowOn={state.flowOn}
                steer={state.steer}
                drillRef={drillRef}
                reducedMotion={reducedMotion}
                hotspots={hotspots}
                onHotspot={(id) => {
                  if (id === "fort-mcmurray") {
                    setPanel({
                      title: "Fort McMurray",
                      body: "The city in this part of the Athabasca oil sands. The picture is satellite imagery, not a surveyed map.",
                    });
                    return;
                  }
                  if (id === "christina-lake") {
                    setPanel({
                      title: "Christina Lake",
                      body: "An oil sands area in this region. The well pad we drop into is a sketch placed here, not a real lease.",
                    });
                    return;
                  }
                  const spot = copy.hotspots.find((item) => item.id === id);
                  if (spot) setPanel({ title: spot.title, body: spot.body });
                }}
                onReady={() => setReady(true)}
                onMapReady={onMapReady}
              />
            </Suspense>
          </SceneBoundary>
        )}
        {(!ready || sceneFailed || !webgl) && (
          <p className="ex-boot" role="status">
            {sceneFailed || !webgl
              ? "This browser couldn’t start the 3D view. The tour text still works."
              : "Raising the rig…"}
          </p>
        )}
      </div>

      <header className="ex-top">
        <Link to="/" className="ex-brand">
          <img src="/brand/ix-blue.svg" alt="" width={36} height={28} />
          iRobotX
        </Link>
        <p className="ex-title">Oil Sands Well Explorer</p>
        <div className="ex-account">
          {account ? (
            <>
              <span>{account.email ?? "Signed in"}</span>
              {saveLabel && <span className="ex-save">{saveLabel}</span>}
            </>
          ) : (
            <Link to="/signin?next=/explorer">Sign in to save your place</Link>
          )}
        </div>
      </header>

      <ol className="ex-progress">
        {stages.map((item, itemIndex) => (
          <li key={item.id}>
            <button
              type="button"
              aria-current={item.id === state.stage ? "step" : undefined}
              onClick={() => go(item.id)}
            >
              <span className="ex-num">0{itemIndex + 1}</span>
              <span className="ex-name">{content[item.id].title}</span>
            </button>
          </li>
        ))}
      </ol>

      <section className="ex-card" aria-live="polite">
        <p className="ex-kicker">{kicker}</p>
        <h1>{heading}</h1>
        <p>{caption}</p>
        <ol className="ex-steps">
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <div className="ex-tour">
          <button
            type="button"
            aria-label="Previous stage"
            disabled={index === 0 && (opening === "site" || !arrived)}
            onClick={() => {
              if (arrived && index === 0 && opening !== "site") {
                setArrived(false);
                setFlying(false);
                return;
              }
              const previous = stages[index - 1];
              if (previous) go(previous.id);
            }}
          >
            Back
          </button>
          <button
            type="button"
            aria-pressed={state.paused}
            onClick={() => patch({ paused: !state.paused })}
          >
            {state.paused ? "Resume tour" : "Pause tour"}
          </button>
          <button
            type="button"
            aria-label="Next stage"
            disabled={index === stages.length - 1}
            onClick={() => {
              if (!arrived) beginDescent();
              else {
                const next = stages[index + 1];
                if (next) go(next.id);
              }
            }}
          >
            Next
          </button>
        </div>
        {state.paused && <p className="ex-hint">Tour paused. Drag to look around, scroll to move closer.</p>}
        <button
          type="button"
          className="ex-text"
          onClick={() => setPanel({ title: copy.title, body: copy.detail })}
        >
          About this stage
        </button>
        <label className="ex-notes">
          Your notes
          <textarea
            value={state.notes}
            maxLength={2000}
            disabled={!account}
            placeholder={account ? "Notes stay with your account" : "Sign in to keep notes"}
            onChange={(event) => patch({ notes: event.target.value.slice(0, 2000) })}
          />
        </label>
      </section>

      <div className="ex-side">
        <div className="ex-tools" aria-label="Stage tools">
          {toolsFor(stage.tools).map(({ id, Component: Tool }) => (
            <Tool key={id} state={state} holding={holding} setHolding={setHolding} patch={patch} />
          ))}
        </div>
        {panel ? (
          <aside className="ex-info" role="region" aria-label="Details">
            <h2>{panel.title}</h2>
            <p>{panel.body}</p>
            <button type="button" onClick={() => setPanel(null)}>
              Close
            </button>
          </aside>
        ) : (
          <aside className="ex-ask" role="region" aria-label="Ask about this well">
            <h2>Ask about this well</h2>
            <p>{EXPLORER_ASK_PLACEHOLDER}</p>
            <label>
              Question
              <input disabled placeholder="Coming soon" />
            </label>
          </aside>
        )}
      </div>
      <p className="ex-scale">
        Imagery © Esri, Maxar, Earthstar Geographics. Sky and materials: Poly Haven CC0. The pad is a sketch, not to scale.
      </p>
    </main>
  );
}

class SceneBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
