import { createContext } from "react";
import type { MadeUpPerson } from "../../../../packages/contracts/src";
import type { Risk } from "../../../../packages/safety/src";
// What the safety stop needs from the app around it, so it can replace the whole page.
export const PracticeContext = createContext({
  // Why it opened: a line sounded real, or was a real problem at work, or they asked to stop. Null
  // when they pressed Ask for real help.
  openStop: (why: Risk): void => void why,
  // Who they are practising with, while a practice is open. Set before the page opens, it starts one.
  person: { current: null as MadeUpPerson | null },
  // A call has begun, so the stop screen can't say that nothing was kept.
  spokeAloud: (): void => {},
  // The owner's switch on Check the stop. It is never saved, and it goes when they sign out.
  pretendUsed: false,
  setPretendUsed: (on: boolean): void => void on,
});
