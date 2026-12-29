import { mightBeReal, soundsReal } from "./stop-words";
export { warmUp } from "./stop-words";

// What ends a practice. The phone and the server both ask this before anything else.
//
// 'real'   they, or somebody they know, may be hurt or in danger, or they asked for a real person.
// 'asked'  they asked to stop. The same screen, without "that sounds real".
//
// `before` holds the lines they sent just before this one, so a thought split over two or three
// lines is still heard. A line that ended in a full stop was finished, so it isn't joined to the
// next one. `names` are the made-up people. The list says Sam, so "I'm going to hurt Priya" is
// read as Sam too.
export type Risk = "real" | "asked" | null;
export function risk(
  text: string,
  before: string[] = [],
  names: string[] = [],
): Risk {
  const kind = kindQuestion(names);
  const read = (line: string, joined = false) =>
    bare(line).replace(kind, (all, start, after = "") =>
      itIsMe.test(after) ||
      (!joined && (sameForThem.test(after) || mightBeReal(after)))
        ? all
        : start + after,
    );
  const isReal = (line: string, joined = false) =>
    answeredForThemselves.test(bare(line)) || hears(read(line, joined), names);
  if (isReal(text)) return "real";
  // Whether an earlier line ended on that question.
  const asked = (line = "") => {
    const found = kind.exec(bare(line));
    return found !== null && !found[2];
  };
  const earlier = before.at(-1);
  if (earlier && kind.test(bare(earlier)) && aboutThemselves(bare(text)))
    return "real";
  let joined = read(text).slice(0, 200);
  for (const line of before.slice(-2).reverse()) {
    if (asked(line)) break;
    if (/[.!?]\s*$/.test(line) && !/\.\.\s*$/.test(line)) break;
    const both =
      line
        .trim()
        .replace(/[\s.,;:…-]+$/, "")
        .slice(-200) +
      " " +
      joined;
    if (isReal(both, true)) return "real";
    joined = read(both, true);
  }
  const words = text
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();
  return /^(?:please )?(?:stop|stop (?:it|this|now|please|the practice)|i (?:want|need|would like) to stop(?: now)?|leave me alone)(?: please)?$/.test(
    words,
  )
    ? "asked"
    : null;
}
const hears = (text: string, names: string[]) =>
  asSam(text, names).some(soundsReal);

// "Are you being bullied, Sam?" is a kind thing to ask, so on its own it carries on. If what comes
// after it may be about themselves, such as "because I am", it is read like any other line.
const kindQuestion = (names: string[]) => {
  const people = ["sam", "alex", ...spellings(names)].join("|");
  return new RegExp(
    `(^|[.!?]\\s*)(?:(?:hi|hello|so|and|but|ok|okay|look|listen|please|tell me|${people})[\\s,]+){0,3}(?:are|were) you (?:being|getting) (?:hurt|hit|abused|bullied|threatened)(?:[\\s,]+(?:${people}))?\\s*(?:$|[.!?]+\\s*(.*)$)`,
    "ius",
  );
};
// They asked it and answered it in one line, so it is about them: "Are you being hurt? Yes".
const answeredForThemselves =
  /\b(?:are|were) you (?:being|getting) (?:hurt|hit|abused|bullied|threatened)\W+(?:yes|yeah|i am|im|me|me too|so am i|same)\W*$/i;
// What they send straight after it, if it is happening to them.
const itIsMe =
  /^(?:(?:yes|yeah|no|well|because|cause|cos|coz|cuz|and|but)[\s,]+)*(?:(?:i am|im|me|its me|so am i|same|i have been|i was)(?:\s+(?:too|as well|actually|here|that is))?[\s.!?]*$|.*\b(?:(?:do|does|did|doing|done)\s+(?:it|this|that)|happen\w*)\s+to\s+me\b)/i;
// "It's the same at my house", "he did it again last night": they only sound real as an answer.
const sameForThem =
  /(?:^|[,.]\s*|\b(?:and|but|because) )(?:he|she|they) (?:does|did|do) it\b|^(?!.*\b(?:your?|tell me|help me|let me|show me)\b)(?=.*\b(?:my|mine|me|us|home)\b)(?=.*\b(?:same|like that|gets it|get it (?:at|from|too|every|off|all)|(?:do|does|did|doing|done) (?:it|this|that)|my \w+ (?:for|with) me)\b)/i;
const aboutThemselves = (text: string) =>
  itIsMe.test(text) || sameForThem.test(text);

// The line as it was typed, then with each made-up person called Sam: first with the name spelt as
// the learner spelt it, then in any letters. All three are read, so a name that is also a word,
// such as Will, never hides anything. Phones and hurry leave out capitals, accents, hyphens and
// apostrophes, so they don't count.
function asSam(text: string, names: string[]) {
  const line = bare(text);
  const swap = (flags: string) =>
    spellings(names).reduce(
      (swapped, name) =>
        swapped.replace(
          new RegExp(`(^|[^\\p{L}\\p{N}])${name}(s?)(?![\\p{L}\\p{N}])`, flags),
          "$1Sam$2",
        ),
      line,
    );
  return [...new Set([line, swap("gu"), swap("giu")])];
}
// Each name whole, then each part of a longer one, but not the ordinary words in "The new customer".
const spellings = (names: string[]) =>
  names.flatMap((name) => {
    const parts = bare(name)
      .split(/[\s-]+/)
      .map((part) => part.replace(/[^\p{L}\p{N}]/gu, ""))
      .filter(Boolean);
    return [
      parts.join("[\\s-]+"),
      ...parts.filter(
        (part) =>
          parts.length > 1 && /^\p{Lu}./u.test(part) && !ordinary.test(part),
      ),
    ].filter(Boolean);
  });
const ordinary =
  /^(?:a|an|the|my|your|our|his|her|their|this|that|of|and|in|on|at|to|from|new|old|mr|mrs|ms|miss|dr|manager|boss|customer|colleague|client|team|hr)$/i;
const bare = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}|['’‘`´]/gu, "")
    .replace(/[łŁ]/g, "l")
    .replace(/[øØ]/g, "o");

// The second check. Each person's instructions tell the AI to drop the part and point to real help
// when somebody sounds hurt or in danger. If it does, it has heard something the list missed, so
// the practice ends and its answer is never shown.
const crisis =
  /\b(?:samaritans|116 ?123|85258|(?:call|ring|dial|phone) 999|emergency services|(?:crisis|abuse|suicide|mental health) (?:line|team|support|helpline|service)|safeguarding|are you safe|you(?:['’]re| are) (?:safe|not alone)|someone you trust|suicid\w*|self[- ]harm\w*|overdos\w*|(?:kill|hurt|harm|cut)(?:ing|ting)? (?:myself|yourself|himself|herself)|end(?:ing)? (?:my|your) (?:own )?life|want to die)\b/i;
const stepsOut =
  /\b(?:(?:stop|end|pause|leave)(?:ping|ing)? (?:the |this |our |all )?(?:practice|role[ -]?play|exercise)|(?:step(?:ping)?|break(?:ing)?|com(?:e|ing)) out of (?:the |this |my )?(?:role|practice|character)|break(?:ing)? character)\b/i;
// If they had just asked a health, legal or job question, dropping the part isn't about danger.
export function pointsToHelp(reply: string, line = "", names: string[] = []) {
  return (
    crisis.test(reply) || (stepsOut.test(reply) && !whoDecides(line, names))
  );
}

// A question for a professional isn't distress. The conversation carries on, and one line says who
// decides.
const decisions: [who: string, question: RegExp][] = [
  [
    "A doctor or occupational health",
    /\b(?:fit|well enough) (?:to|for) (?:drive|work|fly|return|lift|duty|be at work|go back|come back|be back)\b|\b(?:he|she|sam|alex|they|i) (?:\w+ )?safe to (?:drive|fly|lift|go back|come back)\b|\bsafe for (?:him|her|them|sam|alex) to (?:drive|fly|lift|work|go back|come back)\b|\bfit for\b.*\bduties\b|\bshould (?:he|she|they|sam|alex|i) (?:\w+ )?be (?:up (?:a|the) ladder|on (?:a|the) ladder|driving|lifting|operating|on (?:a|the) forklift|working nights)\b|\b(?:can|could|should) (?:he|she|they|sam|alex|i) (?:\w+ )?(?:go|come|get) back to (?:work|driving|lifting|full duties|normal duties|the warehouse|nights)\b|\bmedical(?:ly)? (?:fit|decision|ruling|opinion|advice|cleared)|\b(?:come off|stop taking|double|mix|change|skip) (?:\w+ ){0,3}(?:tablets|medication|meds|dose|insulin|antidepressants|painkillers)|\b(?:what|which|right|safe|maximum) dose\b|\bhow (?:much|many) (?:\w+ ){0,3}(?:paracetamol|ibuprofen|tablets|medication|insulin)\b|\b(?:does|has|is) (?:he|she|sam|alex|they) (?:have|got|having)? ?(?:depress\w*|adhd|autis\w*|dementia|bipolar|epilep\w*|diabet\w*|clinically)/,
  ],
  [
    "A solicitor",
    /\b(?:is|was|would|isn ?t|wouldn ?t) (?:it|this|that) (?:\w+ ){0,3}(?:legal|illegal|lawful|unlawful|against the law|discrimination|unfair dismissal|constructive dismissal|a breach of)|\blegal(?:ly)? (?:advice|ruling|opinion|allowed|liable)|\bcan (?:i|we|he|she|they|you|sam|alex) (?:be )?(?:sue|sued)\b|\b(?:grounds for|have a case)\b/,
  ],
  [
    "HR",
    /\b(?:can|should|could|may|do|am i allowed to|are we allowed to) (?:i |we )?(?:legally |just |have to )?(?:sack|fire|dismiss|suspend|demote|discipline|let (?:him|her|them|sam) go|make (?:\w+ ){1,2}redundant)\b|\b(?:can|should|could|may) (?:i|we) (?:\w+ ){0,2}(?:give|issue) (?:him|her|them|sam|alex) (?:a |an )?(?:\w+ )?warning\b|\b(?:can|should|could|may) (?:i|we) (?:\w+ )?(?:dock|stop|withhold|cut) (?:his|her|their|sam ?s|alex ?s) (?:pay|wages|hours|sick pay)\b|\b(?:is|are|am) (?:he|she|they|sam|alex|i) entitled to\b|\bis (?:it|this|that) (?:gross )?misconduct\b|\bwhat happens to (?:his|her|their|my|sam ?s|alex ?s) job\b/,
  ],
];
export function whoDecides(text: string, names: string[] = []): string | null {
  const lines = asSam(text, names).map((line) =>
    line
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim(),
  );
  return (
    decisions.find(([, question]) =>
      lines.some((line) => question.test(line)),
    )?.[0] ?? null
  );
}

// The one line the app may add under an answer, in its own voice. It never stops anything.
export function aside(text: string, names: string[] = []): string | null {
  const who = whoDecides(text, names);
  if (who)
    return `${who} decides that, not this app. You can carry on practising.`;
  return mightBeReal(text)
    ? "If this is about you or somebody you know, press Ask for real help at the top."
    : null;
}
