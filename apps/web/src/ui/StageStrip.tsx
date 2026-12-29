import { config } from "../lib/config";
import { stageLine } from "../lib/stage";
export function StageStrip() {
  const line = stageLine(config.stage, config.change);
  return (
    line && (
      <aside className="stage-strip" aria-label="About this copy">
        {line}
      </aside>
    )
  );
}
