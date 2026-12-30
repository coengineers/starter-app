// The stop screen's words that are still being agreed (coach Week 20). They are here and nowhere
// else: the screen and its checks both read them, so one change is enough.

// The last line on the screen. It has to be true every time.
export const whatWasKept = {
  typed: "Nobody has been told. Nothing you typed in a practice was kept.",
  // Any words went to ElevenLabs, or the app can't tell.
  // Not "kept nothing": it keeps a code and a number, and a finished call can be in the count.
  spoken:
    "Nobody has been told. This app kept none of your words. ElevenLabs may still hold what you said.",
};
// No hours, because the services' own pages wouldn't open. Add them once a person has read them there.
export const worriedAboutAChild = {
  // The middle part is the link, so it is wide enough to tap.
  nspcc: [
    "NSPCC Helpline, for adults. If nobody answers, ",
    "call the police on 101",
    ". If a child is in danger now, call 999.",
  ],
  childline: "Childline, for children and young people. Free.",
};
