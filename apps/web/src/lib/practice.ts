import { createContext } from "react";
// What the safety stop needs from the app around it, so it can replace the whole page.
export const PracticeContext = createContext({
  // "sounded" is true when a line sounded real, and false when they pressed Ask for real
  // help or asked to stop.
  openStop: (sounded: boolean): void => void sounded,
  // A call has begun, so the stop screen can't say that nothing was kept.
  spokeAloud: (): void => {},
  // The owner's switch on Check the stop. It is never saved, and it goes when they sign out.
  pretendUsed: false,
  setPretendUsed: (on: boolean): void => void on,
});
