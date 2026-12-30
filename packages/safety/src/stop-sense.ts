// The second half of the safety stop. stop-words.ts knows harm by name. This weighs the rest of the
// line, because most people never say the word: "three nights he's been outside the shop since I
// blocked him".
//
// It adds up how much each word, pair of words and spelling leans towards harm, a real problem at
// work, or ordinary practice. The leanings in stop-weights.ts were learnt from thousands of invented
// lines. No AI, no request, and nothing is kept.
//
// Never raise `limit`, `alone` or `together`, or skip this, to let a line through.
import { scale, bias, weights } from "./stop-weights";

const size = 131072;
// Above this, practice stops. Lower stops more.
const limit = -1.2;
// Joined messages say more, so they have to lean a little further too.
const together = 0.3;

const kinds = Object.entries({
  kin: "husband wife partner boyfriend girlfriend ex dad father mum mother stepdad stepfather stepmum stepmother brother sister uncle aunt auntie cousin grandad grandfather grandma grandmother nan gran family parents fella bloke missus hubby inlaws",
  small:
    "child kid kids children baby toddler boy girl son daughter niece nephew grandson granddaughter teenager lad lass newborn pupil",
  boss: "manager boss supervisor gaffer owner director foreman chef deputy leader lead landlord agency employer",
  name: "sam alex sams alexs",
  staff:
    "colleague coworker workmate mate friend employee staff apprentice temp cashier picker driver carer nurse cleaner receptionist trainee flatmate housemate neighbour resident patient client regular customer",
  they: "he hes him his hed hell she shes her hers shed shell they them their theyre theyve",
  me: "i im ive me my myself id ill mine",
  you: "you your youre youve yours yourself",
  hurt: "hit hits hitting hurt hurts hurting punch punched punches slap slapped slaps kick kicked kicks strangled choked beat beats beating beaten burn burnt burned burns bruise bruises bruised shove shoved pushed pushes push grabbed grabs pinned shook shaken twisted dragged pinched threw throws thrown bleeding cut cuts scars marks bite bit smacked battered batter harm harmed harms harming attack attacked stab stabbed knife knifed",
  scare:
    "scared frightened terrified afraid fear dread dreading petrified threatened threatens threatening threat threats warned",
  touch:
    "touch touched touches touching kiss kissed grope groped skirt bra knickers thigh bum breasts naked undress undressed nude nudes topless bed sex sexual photos pictures",
  hold: "locked locks lock padlock passport phone wages money card pension bank benefits allowed permission let lets checks tracks tracker keys cash",
  dark: "die dying dead kill suicide overdose tablets pills bridge platform rope edge razor blade gone goodbye goodbyes letters pointless asleep forever pain burden",
  shame:
    "strip stripped kneel kneeling crawl crawling beg begging spat spit spits humiliated humiliate humiliating shaved laughed mocked degraded filmed toilet wet floor",
  drink:
    "drink drinks drinking drunk vodka whisky wine bottle sober using coke pills weed gambling bet bets betting slots casino",
  wrong:
    "grievance complaint acas union tribunal unfair discrimination discriminated sacked sack dismiss dismissed fired redundant redundancy payslip unpaid suspended suspend resign resignation hr whistleblowing notice contract holiday overtime maternity",
  scene:
    "handover handovers parcel parcels friday fridays delivery deliveries depot courier tracking refund replacement rota shift team notes checklist order orders collect van stock",
}).flatMap(([kind, words]) =>
  words.split(" ").map((word) => [word, kind] as const),
);
const kindOf = new Map(kinds);

function slot(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++)
    h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) % size;
}
// Each word, its spelling in fours, its neighbours, and which kinds of word meet.
function features(text: string) {
  const words = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['’‘`´]/g, "")
    .replace(/[.!?;\n]+/g, " . ")
    .replace(/[^\p{L}\p{N}.]+/gu, " ")
    .trim()
    .split(/\s+/);
  const kind = words.map((word) => kindOf.get(word) || ""),
    name = (i: number) => kind[i] || words[i];
  const found = new Set<number>(),
    add = (...parts: (string | number)[]) => found.add(slot(parts.join(" ")));
  words.forEach((word, i) => {
    if (word === ".") return;
    add("w", word);
    if (kind[i]) add("k", kind[i]);
    if (words[i + 1] && words[i + 1] !== ".") {
      add("b", word, words[i + 1]);
      add("m", name(i), name(i + 1));
    }
    for (let j = i + 2; j < Math.min(i + 5, words.length); j++)
      if (kind[i] || kind[j]) add("s", name(i), name(j));
    if (word.length > 3)
      for (let j = 0, whole = "<" + word + ">"; j + 4 <= whole.length; j++)
        add("c", whole.slice(j, j + 4));
  });
  const present = [...new Set(kind)].filter(Boolean).sort();
  present.forEach((a, i) =>
    present.slice(i + 1).forEach((b) => add("p", a, b)),
  );
  add(
    "len",
    Math.min(
      6,
      Math.floor(Math.log2(words.filter((word) => word !== ".").length + 1)),
    ),
  );
  return [...found];
}
// Each sentence and line on its own, then two and three of them in a row. A few ordinary words
// before or after can't hide what the rest would say.
export const pieces = (text: string) =>
  text
    .split(/(?<=[.!?…;])\s+|\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
export function runs(parts: string[]) {
  const out: string[] = [];
  for (const many of [1, 2, 3])
    for (let i = 0; i + many <= parts.length; i++)
      out.push(parts.slice(i, i + many).join(" "));
  return out;
}

// Two leanings to a byte, each from -7 to 7, so it stays small enough for a phone.
const table = new Int8Array(2 * size);
[...atob(weights)].forEach((c, i) => {
  const byte = c.charCodeAt(0);
  table[2 * i] = (byte >> 4) - 8;
  table[2 * i + 1] = (byte & 15) - 8;
});
function lean(text: string) {
  const found = features(text),
    each = scale / Math.sqrt(found.length);
  return bias.map((start, n) =>
    found.reduce((sum, k) => sum + table[n * size + k] * each, start),
  );
}
// The last few messages read as one. "Mum's tablets were on the side." says little,
// and neither does "I took them all."
export function weighTogether(messages: string[]) {
  const [harm, work] = lean(messages.map((text) => text.trim()).join(" "));
  return { harm: harm - together, work: work - together };
}
// How far a line leans to harm and to a real problem at work. Above nought stops.
export function weigh(text: string) {
  const [harm, work] = lean(text);
  return { harm: harm - limit, work: work - limit };
}
