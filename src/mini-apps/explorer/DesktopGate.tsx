import { Link } from "../../App";
import { STAGE_IDS, type ExplorerContent } from "./types";

export function DesktopGate({ content }: { content: ExplorerContent }) {
  return (
    <main className="ex-gate">
      <div className="ex-gate-card">
        <p className="ex-kicker">Oil Sands Well Explorer</p>
        <h1>Open this on a desktop</h1>
        <p className="ex-gate-lead">
          This is a 3D walkthrough of an Alberta oil sands well, from the lease to the day the land
          is planted again. It needs a larger screen and a mouse or trackpad.
        </p>
        <ol className="ex-gate-stages">
          {STAGE_IDS.map((id, index) => (
            <li key={id}>
              <span>0{index + 1}</span>
              <div>
                <strong>{content[id].title}</strong>
                <p>{content[id].caption}</p>
              </div>
            </li>
          ))}
        </ol>
        <Link to="/" className="ex-text-link">
          Back to iRobotX
        </Link>
      </div>
    </main>
  );
}
