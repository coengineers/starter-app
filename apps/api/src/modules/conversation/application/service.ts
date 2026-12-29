import { markOf } from "../domain/line";
import { instructions, tidy } from "../domain/person";
interface Turn {
  who: "me" | "them";
  text: string;
}
interface Person {
  id: string;
  name: string;
  brief: string;
}
interface Finished {
  personId: string;
  how: "typed" | "spoken";
  minutes: number;
}
// What the database holds: how many answers somebody has had today, their code, and the count.
// Never a word of what was typed or said.
export interface PracticeStore<Row> {
  takeAnswers(howMany: number): Promise<boolean>;
  // One answer for a new line, and none for the same line again.
  takeLine(mark: string): Promise<"taken" | "enough" | "tried">;
  code(): Promise<string>;
  finish(practice: Finished): Promise<void>;
  isOwner(): Promise<boolean>;
  rows(): Promise<Row[]>;
}
export interface Answering {
  ask(instructions: string, turns: Turn[]): Promise<string>;
  // True when the AI dropped the part to point to real help.
  pointsToHelp(answer: string): boolean;
  longest: number;
}
// A five-minute call is about as long as ten typed answers.
const answersInACall = 10;

export function conversationService<Row>(store: PracticeStore<Row>) {
  return {
    // Null means stop. One answer is taken before the AI is asked, so many requests sent at once
    // can't go past the limit.
    async reply(
      person: Person,
      practiceId: string,
      turns: Turn[],
      ai: Answering,
    ) {
      const mark = await markOf(practiceId, person.id, turns);
      const taken = await store.takeLine(mark);
      if (taken === "tried") throw new Error("TRIED_ENOUGH");
      if (taken !== "taken") throw new Error("ENOUGH_TODAY");
      const answer = await ai.ask(instructions(person), turns);
      if (ai.pointsToHelp(answer)) return null;
      const text = tidy(answer, person.name, ai.longest);
      if (!text) throw new Error("NO_ANSWER");
      return text;
    },
    // The link first, so a call that couldn't begin costs them nothing. They only get the link once
    // the answers are taken, and a link nobody uses is free.
    async call(openALine: () => Promise<string>) {
      const link = await openALine();
      if (!(await store.takeAnswers(answersInACall)))
        throw new Error("ENOUGH_TODAY");
      return link;
    },
    finish: (practice: Finished) => store.finish(practice),
    code: () => store.code(),
    async count() {
      if (!(await store.isOwner())) throw new Error("NOT_THE_OWNER");
      return store.rows();
    },
  };
}
