import { useContext, useEffect, useState } from "react";
import type { MadeUpPerson, Turn } from "../../../../../packages/contracts/src";
import { brand } from "../../brand";
import { privateRequest } from "../../lib/client";
import { config } from "../../lib/config";
import { PracticeContext } from "../../lib/practice";
import { Notice, PageHeading } from "../../ui/primitives";
import { Call } from "./Call";
import { useMadeUpPeople } from "./people";
import { Said } from "./Said";
import { Talk } from "./Talk";

// What they type lives in this page and nowhere else. It goes when the page closes. Never put it in
// storage, an address, a log or an error.
type Scene =
  | { step: "choose" }
  | { step: "before"; person: MadeUpPerson }
  | { step: "typing"; person: MadeUpPerson; note?: string }
  | { step: "calling"; person: MadeUpPerson }
  | { step: "after"; person: MadeUpPerson; turns: Turn[]; note?: string };

export function Practise() {
  const { person: practisingWith } = useContext(PracticeContext);
  const [scene, setScene] = useState<Scene>(() =>
    practisingWith.current
      ? { step: "typing", person: practisingWith.current }
      : { step: "choose" },
  );
  const people = useMadeUpPeople();
  // Each step is a new page to a screen reader, and starts at its top.
  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById("main-content")?.focus();
  }, [scene.step]);
  useEffect(() => {
    practisingWith.current = scene.step === "choose" ? null : scene.person;
    return () => {
      practisingWith.current = null;
    };
  }, [scene, practisingWith]);
  if (scene.step === "choose")
    return (
      <>
        <PageHeading
          eyebrow={brand.practiseEyebrow}
          title={brand.practiseHeading}
        >
          {brand.practiseDescription}
        </PageHeading>
        {people.isPending ? (
          <p role="status">One moment…</p>
        ) : people.isError ? (
          <Notice error>
            We cannot load this page right now.{" "}
            <button
              className="text-button"
              onClick={() => void people.refetch()}
            >
              Try again
            </button>
          </Notice>
        ) : (
          <div className="talk-people">
            {people.data.map((person) => (
              <button
                key={person.id}
                className="talk-person"
                onClick={() => setScene({ step: "before", person })}
              >
                <strong>{person.name}</strong>
                <span>{person.role}</span>
              </button>
            ))}
          </div>
        )}
      </>
    );
  const { person } = scene;
  const names = people.data?.map(({ name }) => name) ?? [person.name];
  const type = (note?: string) => setScene({ step: "typing", person, note });
  const startAgain = () => setScene({ step: "choose" });
  // Counted once it has had an answer. If the count can't be reached, nothing holds them up.
  function end(
    turns: Turn[],
    how: "typed" | "spoken",
    minutes: number,
    note?: string,
  ) {
    if (!turns.length) return startAgain();
    setScene({ step: "after", person, turns, note });
    if (config.count && turns.some(({ who }) => who === "them"))
      void privateRequest("/conversation/finish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ personId: person.id, how, minutes }),
      }).catch(() => {});
  }
  switch (scene.step) {
    case "before":
      return (
        <section className="talk-before">
          <h1>{person.name}</h1>
          <p>{person.role}</p>
          <ul>
            {person.happened.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p>{config.count ? brand.practiseSeen : brand.practisePrivate}</p>
          <p>
            A computer plays {person.name}. It may not notice if something is
            real. If it is, press Ask for real help at the top.
          </p>
          <div className="talk-buttons">
            <button className="primary" onClick={() => type()}>
              Start
            </button>
            {config.voice && (
              <button
                className="secondary"
                onClick={() => setScene({ step: "calling", person })}
              >
                Talk out loud
              </button>
            )}
            <button className="text-button" onClick={startAgain}>
              Choose someone else
            </button>
          </div>
        </section>
      );
    case "typing":
      return (
        <Talk
          person={person}
          names={names}
          note={scene.note}
          end={(turns, minutes) => end(turns, "typed", minutes)}
        />
      );
    case "calling":
      return (
        <Call
          person={person}
          names={names}
          typeInstead={type}
          end={(turns, minutes, note) => end(turns, "spoken", minutes, note)}
        />
      );
    case "after":
      return (
        <After
          person={person}
          turns={scene.turns}
          note={scene.note}
          close={startAgain}
        />
      );
  }
}

function After({
  person,
  turns,
  note,
  close,
}: {
  person: MadeUpPerson;
  turns: Turn[];
  note?: string;
  close: () => void;
}) {
  const [copied, setCopied] = useState("");
  const name = (who: Turn["who"]) => (who === "me" ? "You" : person.name);
  const words = turns
    .map(({ who, text }) => name(who) + ": " + text)
    .join("\n\n");
  return (
    <section className="talk-after">
      <h1>What you both said</h1>
      {note && <Notice>{note}</Notice>}
      <p>Read it once, or copy it. It goes when you press Close.</p>
      <Said person={person} turns={turns} />
      <div className="talk-buttons">
        <button
          className="secondary"
          onClick={() =>
            void navigator.clipboard.writeText(words).then(
              () => setCopied("Copied."),
              () => setCopied("Press and hold the words to copy them."),
            )
          }
        >
          Copy
        </button>
        <button className="primary" onClick={close}>
          Close
        </button>
      </div>
      <p role="status">{copied}</p>
    </section>
  );
}
