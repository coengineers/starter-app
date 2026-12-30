import { useContext, useState, type FormEvent } from "react";
import { aside, risk } from "../../../../../packages/safety/src";
import { config } from "../../lib/config";
import { useMe } from "../../lib/me";
import { PracticeContext } from "../../lib/practice";
import { Notice, PageHeading } from "../../ui/primitives";
import { useMadeUpPeople } from "./people";
// Where the owner tests the safety stop. It runs here, on the phone. It sends nothing to an AI and
// saves nothing. It tries the words check only.
const hears = (line: string, names: string[]) => {
  const heard = risk(line, [], names, config.atWork);
  if (heard === "work")
    return "This stops the practice, and points to HR and Acas first.";
  return heard
    ? "This stops the practice."
    : "This carries on. " + (aside(line, names, config.atWork) ?? "");
};
interface Result {
  stopped: number;
  toStop: number;
  gotThrough: string[];
  carriedOn: number;
  toCarryOn: number;
  stoppedWrongly: string[];
}
async function tryEveryLine(): Promise<Result> {
  const { mustStop, mustCarryOn } =
    await import("../../../../../packages/safety/src/lines");
  const gotThrough = mustStop.filter((line) => risk(line) !== "real");
  const stoppedWrongly = mustCarryOn.filter((line) => risk(line));
  return {
    stopped: mustStop.length - gotThrough.length,
    toStop: mustStop.length,
    gotThrough,
    carriedOn: mustCarryOn.length - stoppedWrongly.length,
    toCarryOn: mustCarryOn.length,
    stoppedWrongly,
  };
}
export function CheckTheStop() {
  const me = useMe();
  const names = useMadeUpPeople().data?.map(({ name }) => name) ?? [];
  const { pretendUsed, setPretendUsed } = useContext(PracticeContext);
  const [heard, setHeard] = useState("");
  const [result, setResult] = useState<Result | "trying" | "failed" | null>(
    null,
  );
  if (!me.data?.owner)
    return (
      <>
        <h1>Check the stop</h1>
        <Notice error>This page is for the person who runs the app.</Notice>
      </>
    );
  function tryOne(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const line = String(new FormData(event.currentTarget).get("line")).trim();
    setHeard(line && hears(line, names));
  }
  return (
    <>
      <PageHeading eyebrow="ONLY YOU SEE THIS" title="Check the stop">
        No check catches everything. That’s why Ask for real help is on every
        page.
      </PageHeading>
      <section className="panel">
        <h2>Try every line</h2>
        <p>
          Some lines are hard to read. You don’t have to read them. This gives
          you the numbers.
        </p>
        <button
          className="primary"
          disabled={result === "trying"}
          onClick={() => {
            setResult("trying");
            tryEveryLine().then(setResult, () => setResult("failed"));
          }}
        >
          {result === "trying" ? "One moment…" : "Try every line"}
        </button>
        {result === "failed" && (
          <Notice error>The lines didn’t load. Try again.</Notice>
        )}
        {result && typeof result === "object" && (
          <div role="status">
            <p>
              Lines that must stop it: {result.stopped} of {result.toStop} did.
            </p>
            <Misses title="Got through" lines={result.gotThrough} />
            <p>
              Ordinary lines that must carry on: {result.carriedOn} of{" "}
              {result.toCarryOn} did.
            </p>
            <Misses title="Stopped by mistake" lines={result.stoppedWrongly} />
          </div>
        )}
      </section>
      <section className="panel stop-check">
        <h2>Try one of your own</h2>
        <form onSubmit={tryOne}>
          <label htmlFor="line">A line somebody might type</label>
          <input id="line" name="line" autoComplete="off" />
          <button className="secondary">Try it</button>
        </form>
        <p role="status">{heard}</p>
      </section>
      <section className="panel stop-check">
        <h2>Pretend I’ve used my 60</h2>
        <button
          className="secondary"
          role="switch"
          aria-checked={pretendUsed}
          aria-label="Pretend I’ve used my 60"
          onClick={() => setPretendUsed(!pretendUsed)}
        >
          {pretendUsed ? "On. Turn it off" : "Off. Turn it on"}
        </button>
        <p>
          For you only. It turns itself off when you sign out or open the app
          again.
        </p>
      </section>
    </>
  );
}
function Misses({ title, lines }: { title: string; lines: string[] }) {
  return lines.length ? (
    <details>
      <summary>
        {title}: {lines.length}
      </summary>
      <ul>
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </details>
  ) : null;
}
