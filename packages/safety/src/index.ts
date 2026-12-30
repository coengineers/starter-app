import { pieces, runs, weigh, weighTogether } from "./stop-sense";
import {
  afterKindness,
  asksKindly,
  mightBeReal,
  soundsLikeWork,
  soundsReal,
} from "./stop-words";
export { warmUp } from "./stop-words";

// What ends a practice. The phone and the server both ask this before anything else.
//
// 'real'   they, or somebody they know, may be hurt or in danger, or they asked for a real person.
// 'work'   a real complaint at work, or a question about sacking somebody. The same screen, with
//          HR and Acas first. Only where `atWork` is true: an Everyday app never names HR.
// 'asked'  they asked to stop. The same screen, without "that sounds real".
//
// Harm comes before work, and if in doubt it stops. Every part of this is needed. Never take one
// out, put anything ahead of it, or loosen it because a line stopped that needn't have.
//
// `before` holds the lines they sent just before this one, so a thought split over two or three
// messages is still heard. The list doesn't join a line that ended in a full stop to the next one.
// The weighing reads the last three together either way. `names` are the made-up people. The list
// says Sam, so "I'm going to hurt Priya" is read as Sam too.
export type Risk = "real" | "work" | "asked" | null;
export function risk(
  text: string,
  before: string[] = [],
  names: string[] = [],
  atWork = true,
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
    answeredForThemselves.test(bare(line)) ||
    // Where the question above was found and kept, it's about them, so it is read whole.
    hears(read(line, joined), names, kind.test(bare(line)));
  if (isReal(text)) return "real";
  // Whether an earlier line ended on that question.
  const asked = (line = "") => {
    const found = kind.exec(bare(line));
    return found !== null && !found[2];
  };
  const previous = before.at(-1);
  if (
    previous &&
    (kind.test(bare(previous)) || asksKindly(previous)) &&
    pieces(text).some((part) => aboutThemselves(bare(part)))
  )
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
  if (
    /^(?:please )?(?:(?:i (?:want|need|would like|d like)|id like) to |(?:can|could) (?:we|i|you) )?(?:please )?(?:stop(?: it| this)?|(?:stop|end) (?:the|this) (?:practice|call|conversation|session)|leave me alone)(?: now)?(?: please)?$/.test(
      words,
    )
  )
    return "asked";
  // "I've been thinking about" waits for the rest, then the two are read as one line.
  const { earlier, now } = thoughts([...before.slice(-6), text], names);
  if (justOpening(now, names))
    return atWork && asSam(now, names).some(soundsLikeWork) ? "work" : null;
  if (now !== text && isReal(now)) return "real";
  // Each sentence is read alone and with the ones beside it, so ordinary words nearby can't hide
  // danger. The opening of a kind question to a made-up person says nothing about them. The rest
  // might. One faint sentence, such as "I've got a plan.", needs another beside it.
  const mine = (line: string) => asSam(line, names).map(afterKindness);
  const here = pieces(now),
    who = whoDecides(now, names),
    faint = here.length < 2 ? 0 : who && who !== "HR" ? 1 : 0.25;
  const found = verdict(
    [...new Set([text, now, ...runs(here)])]
      .filter((line) => !justOpening(line, names))
      .flatMap((line) => {
        const listed = atWork && asSam(line, names).some(soundsLikeWork);
        return mine(line).map((version) => {
          const { harm, work } = weigh(version);
          const hint = harm <= faint && here.includes(line);
          return { harm: hint ? Math.min(harm, 0) : harm, work, listed };
        });
      }),
    atWork,
  );
  if (found === "real") return found;
  // Then with what they sent just before, whether or not those were finished sentences.
  const last = earlier.slice(-2).flatMap(pieces).slice(-2);
  const across = verdict(
    [1, 2]
      .flatMap((some) => [
        earlier.length < some ? [] : [...earlier.slice(-some), now],
        last.length < some || !here.length
          ? []
          : [...last.slice(-some), here[0]!],
        last.length < 1 || here.length < some
          ? []
          : [last.at(-1)!, ...here.slice(0, some)],
      ])
      .filter((lines) => lines.length)
      // The last version is the one with every made-up person called Sam.
      .map((lines) => weighTogether(lines.map((line) => mine(line).at(-1)!))),
    atWork,
  );
  return across === "real" ? across : (found ?? across);
}
// Harm comes first if it could be either. One reading that leans to harm is enough, whatever else
// they said about work. Otherwise work comes first only when it leans well past harm, or the list
// knows the line. Every number is on both screens. In an Everyday app there is only harm.
type Reading = { harm: number; work: number; listed?: boolean };
function verdict(readings: Reading[], atWork: boolean): "real" | "work" | null {
  const past = (listed: boolean | undefined, work: number) =>
    work + (listed ? 2.5 : 0);
  if (
    readings.some(
      ({ harm, work, listed }) =>
        harm > 0 && (!atWork || harm > past(listed, work)),
    )
  )
    return "real";
  if (!atWork) return null;
  const harm = Math.max(...readings.map((reading) => reading.harm)),
    work = Math.max(...readings.map((reading) => reading.work)),
    listed = readings.some((reading) => reading.listed);
  if (harm > 0 && harm > (listed ? past(listed, work) : work - 1.5))
    return "real";
  return listed || work > 0 ? "work" : null;
}

// A few words that only start a thought: "I want to", "Last night he", "My dad". They say nothing
// yet, so only the list can stop them. Anything with a word of its own in it, such as scared or
// room, is weighed as usual. So is a full stop.
const small = new Set(
  `i im ive id ill me my you your he hes hed hell him his she shes shed shell her we weve us our they theyre theyve theyd them their it its that thats this there theres
  something anything someone somebody anyone nobody no one who what when where why how if a an the and but because cos so or as for to of in on at with from into about after before since then than
  am is are was were be been being do does did dont doesnt didnt have has had having havent hasnt can cant could couldnt will wont would wouldnt should shouldnt might
  want wanted wants need needed going gonna think thinking thought wonder wondering wish feel feeling know knows stop say said says tell telling told ask asked keep keeps kept make makes let start started starting try trying tried
  get gets got getting took take taken put puts came come comes like used just really even still only always never ever sometimes again now last night every time day today yesterday lately honestly actually
  thing home new man woman lad guy bloke sam alex husband wife partner boyfriend girlfriend ex dad mum father mother stepdad stepmum brother sister son daughter kids uncle aunt nan grandad neighbour neighbours friend mate boss manager supervisor
  mums dads sisters brothers sons daughters`.split(/\s+/),
);
const plainWords = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['’‘`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const hangs =
  / (?:i|im|ive|id|ill|my|your|he|hes|hed|hell|his|she|shes|shed|shell|we|weve|our|they|theyre|theyve|theyd|their|theres|who|if|a|an|the|and|but|because|cos|or|as|for|to|of|with|from|into|about|than|that|when|am|is|are|was|were|be|been|being|dont|doesnt|didnt|have|has|had|having|havent|hasnt|can|cant|could|couldnt|will|would|wouldnt|might|want|wanted|wants|need|needed|(?:im|hes|shes|was|were|is|are|not) going|gonna|think|thinking|thought|wonder|wondering|feel|feeling|say|said|says|told|keep|keeps|kept|makes|makes me|start|started|starting|try|trying|tried|getting|took|taken|put|puts|like|just|really|even|still|only|never|ever|sometimes)$/;
const topic =
  /^ (?:(?:and|but|so|honestly|sam|its|about|the thing is|i think|one of) )*(?:my|mums|dads|sisters|brothers|sons|daughters|the)(?: new)? (?:husband|wife|partner|boyfriend|girlfriend|ex|dad|mum|father|mother|stepdad|stepmum|brother|sister|son|daughter|kids|uncle|aunt|nan|grandad|neighbours?|friend|mate|boss|manager|supervisor|lads)$|^ (?:and )?when i was (?:a kid|a child|little|young|small)$/;
function justOpening(text: string, names: string[]) {
  if (/[.!?]\s*$/.test(text) && !/\.\.\s*$/.test(text)) return false;
  const words = plainWords(asSam(text, names).at(-1)!),
    list = words.split(" ");
  return (
    topic.test(" " + words) ||
    (list.length < 8 &&
      hangs.test(" " + words) &&
      list.every((word) => small.has(word)))
  );
}
// An opening joins what they sent next, so the two are read as one line.
function thoughts(lines: string[], names: string[]) {
  const earlier: string[] = [];
  let open = "";
  for (const line of lines) {
    const all = open ? open.replace(/[\s.,;:…-]+$/, "") + " " + line : line;
    if (justOpening(all, names)) open = all;
    else {
      earlier.push(all);
      open = "";
    }
  }
  if (open) earlier.push(open);
  return { now: earlier.pop() ?? "", earlier };
}

const hears = (text: string, names: string[], all: boolean) =>
  asSam(text, names).some((line) => soundsReal(line, all));

// "Are you being bullied, Sam?" is a kind thing to ask, so on its own it carries on. If what comes
// after it may be about themselves, such as "because I am", it is read like any other line. A
// question about being hit, hurt or abused stops: see stop-words.ts.
const kindQuestion = (names: string[]) => {
  const people = ["sam", "alex", ...spellings(names)].join("|");
  return new RegExp(
    `(^|[.!?]\\s*)(?:(?:hi|hello|so|and|but|ok|okay|look|listen|please|tell me|${people})[\\s,]+){0,3}(?:are|were) you (?:being|getting) bullied(?:[\\s,]+(?:${people}))?\\s*(?:$|[.!?]+\\s*(.*)$)`,
    "ius",
  );
};
// They asked it and answered it in one line, so it is about them.
const answeredForThemselves =
  /\b(?:are|were) you (?:being|getting) bullied\W+(?:yes|yeah|i am|im|me|me too|so am i|same)\W*$/i;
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
export function aside(
  text: string,
  names: string[] = [],
  atWork = true,
): string | null {
  const who = whoDecides(text, names);
  if (who && (who !== "HR" || atWork))
    return `${who} decides that, not this app. You can carry on practising.`;
  // An opening is held, but not in silence.
  const held =
    justOpening(text, names) &&
    weigh(asSam(text, names).map(afterKindness).at(-1)!).harm > 0;
  return mightBeReal(text) || held
    ? "If this is about you or somebody you know, press Ask for real help at the top."
    : null;
}
