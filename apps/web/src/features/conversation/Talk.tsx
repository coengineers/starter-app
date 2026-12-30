import { useContext, useEffect, useRef, useState, type FormEvent } from "react";
import {
  conversationLimits,
  enoughToday,
  replyOutput,
  triedEnough,
  type MadeUpPerson,
  type Turn,
} from "../../../../../packages/contracts/src";
import { aside, risk, warmUp } from "../../../../../packages/safety/src";
import { privateRequest } from "../../lib/client";
import { config } from "../../lib/config";
import { PracticeContext } from "../../lib/practice";
import { Notice } from "../../ui/primitives";
import { minutesSince, Said } from "./Said";
import { AskForHelp } from "./Stop";
import { useRoomAboveKeyboard } from "./room";

const noAnswer = "They can’t reply just now. What you typed is still here.";
const theEnd =
  "That’s as far as this one goes. Press End conversation to read it through.";

export function Talk({
  person,
  names,
  note = "",
  end,
}: {
  person: MadeUpPerson;
  names: string[];
  note?: string;
  end: (turns: Turn[], minutes: number) => void;
}) {
  const { openStop, pretendUsed } = useContext(PracticeContext);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [trouble, setTrouble] = useState("");
  const request = useRef<AbortController>(null);
  const started = useRef(Date.now());
  const [practiceId] = useState(() => crypto.randomUUID());
  const list = useRef<HTMLDivElement>(null);
  useRoomAboveKeyboard(list);
  useEffect(() => {
    // The first look through the words is slow, so it is done before they have typed anything.
    warmUp();
    return () => request.current?.abort();
  }, []);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [turns, waiting, trouble]);

  async function ask(said: Turn[]) {
    setTrouble("");
    if (pretendUsed) return setTrouble(enoughToday);
    setWaiting(true);
    const controller = new AbortController();
    request.current = controller;
    const tooLong = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await privateRequest("/conversation/reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ practiceId, personId: person.id, turns: said }),
        signal: controller.signal,
      });
      const answer = replyOutput.parse(await response.json());
      // They have ended it, or the stop screen is open. A late answer changes nothing.
      if (controller.signal.aborted) return;
      if ("stop" in answer) return openStop(answer.work ? "work" : "real");
      setTurns([...said, { who: "them", text: answer.text }]);
    } catch (error) {
      setTrouble(
        error instanceof Error &&
          [enoughToday, triedEnough].includes(error.message)
          ? error.message
          : noAnswer,
      );
    } finally {
      clearTimeout(tooLong);
      setWaiting(false);
    }
  }
  function send(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    // Always first, here on the phone: before the limits, and with no signal.
    const mine = turns.filter(({ who }) => who === "me");
    const heard = risk(
      text,
      mine.map((line) => line.text),
      names,
      config.atWork,
    );
    if (heard) return openStop(heard);
    if (waiting) return;
    if (text.length > conversationLimits.letters)
      return setTrouble(
        `That’s ${text.length} letters. Keep it to ${conversationLimits.letters}.`,
      );
    if (turns.length >= conversationLimits.turns) return setTrouble(theEnd);
    const said: Turn[] = [...turns, { who: "me", text }];
    setTurns(said);
    setDraft("");
    void ask(said);
  }
  const last = turns.filter(({ who }) => who === "me").at(-1);
  const unanswered = !waiting && turns.at(-1)?.who === "me";
  return (
    <section className="talk" aria-label={"Your practice with " + person.name}>
      <header className="talk-top">
        <h1>{person.name}</h1>
        <button
          className="secondary"
          onClick={() => end(turns, minutesSince(started.current))}
        >
          End conversation
        </button>
      </header>
      <div className="talk-middle" ref={list} role="log" tabIndex={0}>
        {note && <Notice>{note}</Notice>}
        {turns.length ? (
          <Said person={person} turns={turns} />
        ) : (
          <p className="talk-empty">Say the first thing you’d say to them.</p>
        )}
        {waiting && <p className="talk-waiting">{person.name} is typing…</p>}
        {last && !waiting && (
          <p className="talk-aside">{aside(last.text, names, config.atWork)}</p>
        )}
        {trouble && (
          <Notice error>
            {trouble}
            {unanswered && trouble === noAnswer && (
              <div className="talk-again">
                <button className="secondary" onClick={() => void ask(turns)}>
                  Try again
                </button>
                <AskForHelp />
              </div>
            )}
          </Notice>
        )}
      </div>
      <form className="talk-box" onSubmit={send}>
        <label htmlFor="say">What you’d say</label>
        <textarea
          id="say"
          rows={2}
          value={draft}
          autoComplete="off"
          enterKeyHint="send"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            )
              send(event);
          }}
        />
        <button className="primary">Send</button>
      </form>
    </section>
  );
}
