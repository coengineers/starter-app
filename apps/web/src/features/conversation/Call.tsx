import { useContext, useEffect, useRef, useState } from "react";
import {
  enoughToday,
  type MadeUpPerson,
  type Turn,
} from "../../../../../packages/contracts/src";
import {
  aside,
  pointsToHelp,
  risk,
  warmUp,
} from "../../../../../packages/safety/src";
import { config } from "../../lib/config";
import { PracticeContext } from "../../lib/practice";
import { Notice } from "../../ui/primitives";
import { startCall, type Over } from "./line";
import { minutesSince, Said } from "./Said";
import { useRoomAboveKeyboard } from "./room";

export function Call(props: {
  person: MadeUpPerson;
  names: string[];
  typeInstead: (note?: string) => void;
  end: (turns: Turn[], minutes: number, note?: string) => void;
}) {
  const { person, names, typeInstead, end } = props;
  const { openStop, spokeAloud, pretendUsed } = useContext(PracticeContext);
  const [state, setState] = useState<"asking" | "ringing" | "talking">(
    "asking",
  );
  const [enough, setEnough] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  // The same lines, for what arrives between two drawings of the page.
  const said = useRef<Turn[]>([]);
  const hangUp = useRef<() => void>(undefined);
  const started = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  useRoomAboveKeyboard(list);
  useEffect(() => {
    warmUp();
    return () => hangUp.current?.();
  }, []);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [turns]);

  function finish(note?: string) {
    hangUp.current?.();
    end(said.current, minutesSince(started.current), note);
  }
  function over(why: Over) {
    if (why === "enough") {
      setEnough(true);
      return setState("asking");
    }
    if (said.current.length)
      return finish(why === "ended" ? undefined : "The call stopped early.");
    typeInstead(
      why === "microphone"
        ? "Your microphone is off, so let’s type."
        : "The call didn’t work, so let’s type.",
    );
  }
  // ElevenLabs hears them first, so every line is read as it arrives. A stop ends the call.
  function hear(turn: Turn) {
    if (!turn.text) return;
    const lines = said.current
      .filter(({ who }) => who === "me")
      .map(({ text }) => text);
    const heard =
      turn.who === "me"
        ? risk(turn.text, lines, names, config.atWork)
        : pointsToHelp(turn.text, lines.at(-1), names)
          ? "real"
          : null;
    if (heard) {
      hangUp.current?.();
      return openStop(heard);
    }
    said.current = [...said.current, turn];
    setTurns(said.current);
  }
  function start() {
    if (pretendUsed) return setEnough(true);
    setEnough(false);
    setState("ringing");
    spokeAloud();
    hangUp.current = startCall(person.id, {
      open() {
        started.current = Date.now();
        setState("talking");
      },
      said: hear,
      over,
    });
  }
  const last = turns.filter(({ who }) => who === "me").at(-1);
  if (state === "asking")
    return (
      <section className="talk-before">
        <h1>Talk to {person.name} out loud</h1>
        <p>
          Your voice goes to ElevenLabs, a company that makes voices. Recording
          is off. It stops after five minutes.
        </p>
        {enough && <Notice error>{enoughToday}</Notice>}
        <div className="talk-buttons">
          <button className="primary" onClick={start}>
            Start talking
          </button>
          <button className="secondary" onClick={() => typeInstead()}>
            Type instead
          </button>
        </div>
      </section>
    );
  return (
    <section className="talk" aria-label={"Your call with " + person.name}>
      <header className="talk-top">
        <h1>{person.name}</h1>
        <button className="secondary" onClick={() => finish()}>
          End conversation
        </button>
      </header>
      <div className="talk-middle" ref={list} role="log" tabIndex={0}>
        <p className="talk-empty" role="status">
          {state === "ringing"
            ? "One moment…"
            : turns.length
              ? "Your microphone is on."
              : "Your microphone is on. Say the first thing you’d say to them."}
        </p>
        <Said person={person} turns={turns} />
        {last && (
          <p className="talk-aside">{aside(last.text, names, config.atWork)}</p>
        )}
      </div>
    </section>
  );
}
