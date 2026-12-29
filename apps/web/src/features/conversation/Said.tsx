import type { MadeUpPerson, Turn } from "../../../../../packages/contracts/src";
export function Said({
  person,
  turns,
}: {
  person: MadeUpPerson;
  turns: Turn[];
}) {
  return (
    <ol className="talk-lines">
      {turns.map(({ who, text }, i) => (
        <li key={i} className={who === "me" ? "mine" : "theirs"}>
          <small>{who === "me" ? "You" : person.name}</small>
          {text}
        </li>
      ))}
    </ol>
  );
}
// Whole minutes, from one to the four hours the count can hold.
export const minutesSince = (start: number) =>
  Math.min(240, Math.max(1, Math.round((Date.now() - start) / 60000)));
