// The words that end a practice.
//
// This is a list, not a judge. It runs on the phone, with no signal and no AI, before a line is
// sent, and again on the server before anything else. It catches the common ways of saying
// something real, with their spelling mistakes. It misses hints ("I'm tired of all this"), names
// ("I'm scared of Dave"), most other languages, and ways of putting it that nobody thought of.
// So Ask for real help is on every page, and no page says the app would notice.
//
// To add one: put the line in lines.ts first, watch the check fail, then add the idea here, not
// only the line. If in doubt, stop. A stop nobody needed costs them that conversation.

// ---------- 1. Tidy a line until one spelling covers many ----------

const shorthand: Record<string, string> = {
  u: "you",
  ur: "your",
  r: "are",
  wanna: "want to",
  wana: "want to",
  gonna: "going to",
  gunna: "going to",
  gona: "going to",
  cannot: "cant",
  carnt: "cant",
  cnt: "cant",
  cnat: "cant",
  dnt: "dont",
  dotn: "dont",
  aint: "isnt",
  hav: "have",
  cba: "cant be bothered",
  wnat: "want",
  wan: "want",
  iwant: "i want",
  idont: "i dont",
  icant: "i cant",
  ineed: "i need",
  ifeel: "i feel",
  plz: "please",
  pls: "please",
  hlp: "help",
  halp: "help",
  ded: "dead",
  wiv: "with",
  sum1: "someone",
  some1: "someone",
  somebody: "someone",
  sombody: "someone",
  somone: "someone",
  everybody: "everyone",
  nobody: "noone",
  anybody: "anyone",
  tonite: "tonight",
  practise: "practice",
  practising: "practicing",
  bf: "boyfriend",
  gf: "girlfriend",
  hubby: "husband",
  missus: "wife",
  mam: "mum",
  mom: "mum",
  mummy: "mum",
  daddy: "dad",
  dei: "die",
  kil: "kill",
  lfie: "life",
  lief: "life",
  hurst: "hurts",
  daed: "dead",
  edn: "end",
  mysef: "myself",
  unalive: "kill",
  unaliving: "killing",
};
// Longer words worth mending when a letter is wrong, missing, extra or swapped.
const mend =
  `suicide suicidal myself himself herself themselves yourself husband boyfriend girlfriend partner killing
  hurting hitting punched punches kicked slapped strangled strangles choked threatened threatening frightened scared
  terrified afraid raped assaulted attacked abused abusing bullied bullying stalking overdose tablets paracetamol anymore
  alive living knife danger police ambulance breathe breathing bathroom bruises practice hopeless worthless burden wrists
  daughter children brother sister stepdad without please someone goodbye unsafe dying better leave house touching trapped
  beaten bleeding anyone disappear outside reason`.split(/\s+/);
const twoSlips = new Set([
  "suicidal",
  "boyfriend",
  "girlfriend",
  "frightened",
  "paracetamol",
]);
// Short ones are mended only when two letters have swapped places.
const swapped = [
  "need",
  "help",
  "hurt",
  "hits",
  "safe",
  "kill",
  "home",
  "dead",
  "live",
  "want",
];
// Real words one slip away from those above. They are never "mended".
const leaveAlone = new Set(
  `abuser abuses amused amusing assault attack attach attached attacker breath breathed breather
  breading breeding bleating blending batter bitter butter betted beater brothers bother brothel bruise bruised burdens
  burned choke chokes chose cooked daughters dancer dagger dangers doing drying dyeing followed hiring hiking hinting
  homeless horse hose houses housed housing hunting hurling husbands kicker kicks kilting lease leaves leaved lining liking
  loving listing partners partnered pinched pleased pleases policy policies practiced practical raced rapid rated rapes
  stalling stacking staking scare scares scaled scored shared spared stared sitter sisters slipped snapped slopped tables
  tablet tapped tripped wrapped threaten threatens touchy wrist alike olive outsider outsize outsized knives killings
  within breaching beating touched torching season reasons treason`.split(
    /\s+/,
  ),
);

function slips(a: string, b: string, limit: number) {
  if (
    (a[0] !== b[0] && !(a[0] === b[1] && a[1] === b[0])) ||
    Math.abs(a.length - b.length) > limit
  )
    return false;
  let before: number[] = [],
    row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row;
    row = next;
  }
  return row[b.length] <= limit;
}
const letters = (word: string) => [...word].sort().join("");
const looksLike: Record<string, string> = {
  0: "o",
  1: "i",
  3: "e",
  4: "a",
  5: "s",
  7: "t",
  "@": "a",
  $: "s",
};
function word(token: string): string {
  if (/^[a-z]+[\d@$]+[a-z]/.test(token) || /^[a-z]+\d$/.test(token))
    token = token.replace(/[013457@$]/g, (c) => looksLike[c]);
  if (Object.hasOwn(shorthand, token)) return shorthand[token];
  if (mend.includes(token) || leaveAlone.has(token)) return token;
  const single = token.replace(/(.)\1+/g, "$1");
  if (
    single !== token &&
    /^(?:help|die|dead|want|home|hurt|life|scared|please|safe|end|me|dont|cant)$/.test(
      single,
    )
  )
    return single;
  if (token.length === 4)
    return (
      swapped.find(
        (w) => letters(w) === letters(token) && slips(token, w, 1),
      ) || token
    );
  return token.length < 5
    ? token
    : mend.find((w) => slips(token, w, twoSlips.has(w) ? 2 : 1)) || token;
}
// Applied in order.
const sameThing: [RegExp, string][] = [
  [/\bcan not\b/g, "cant"],
  [/\bwill not\b/g, "wont"],
  [
    /\b(do|did|does|is|are|was|were|have|has|would|could|should) not\b/g,
    "$1nt",
  ],
  [
    /\b(ca|do|did|does|is|are|was|were|wo|would|could|should|have|has)n t\b/g,
    "$1nt",
  ],
  [/\bi (?:am|m)\b/g, "im"],
  [/\bi (?:have|ve|v)\b(?! to\b)/g, "ive"],
  [/\bi (?:will|ll)\b/g, "ill"],
  [/\bi (?:would|had|d)\b/g, "id"],
  [/\b(he|she|it|that|there|what|who) (?:is|has|s)\b/g, "$1s"],
  [/\b(he|she|they) (?:will|ll)\b/g, "$1ll"],
  [/\b(they|you|we) (?:are|re)\b/g, "$1re"],
  [/\b(they|you|we) (?:have|ve)\b/g, "$1ve"],
  [/\b(they|you) (?:would|d)\b/g, "$1d"],
  [/\bany (?:more|longer)\b/g, "anymore"],
  [/\b(cant|dont|cope|live|living|it|this|on|here) no more\b/g, "$1 anymore"],
  [/\b(want|need|going|trying|like|ready|have) 2\b(?= [a-z])/g, "$1 to"],
  [/\bno one\b/g, "noone"],
  [/\bmy self\b/g, "myself"],
  [/\b(him|her) self\b/g, "$1self"],
  [/\bwant too\b/g, "want to"],
  [/\brole play(?:ing)?\b/g, "roleplay"],
  [/\bstep (dad|mum|father|mother|brother|sister)\b/g, "step$1"],
  [/(^|[^\d ] )kms\b/g, "$1kill myself"],
  [
    /\b(?:career|commercial|political|professional|financial|brand|reputational) suicide\b/g,
    " ",
  ],
  [/\b(?:no|but) seriously\b|\bseriously though\b/g, "notjoking"],
  // Words that change nothing: "I just really don't want to be here at all".
  [
    /\b(?:just|really|actually|honestly|literally|very|basically|kinda|kind of|sort of|so|fucking|fuckin|bloody|ever|even)\b/g,
    " ",
  ],
  [
    /\b(?:seriously|genuinely|simply|truly|maybe|probably|definitely|constantly|sometimes|always|often|again|also|quite)\b/g,
    " ",
  ],
  [
    /\b(?:absolutely|completely|totally|clearly|obviously|at all|tbh|lol|haha+|i guess|i swear|i think(?! (?:about|of)\b))\b/g,
    " ",
  ],
  [/\s+/g, " "],
  // "You don't want to be here" and "We can't go on like this" are about work.
  [/\b(you|we) (dont|cant|wont|didnt|doesnt)\b/g, "$1_$2"],
  [/\b(it|this|that|things) cant\b/g, "$1_cant"],
  [/\byou (want|feel|need)\b/g, "you_$1"],
];
// Sentence ends become " . " and other pauses " , ", so a pattern can tell
// "I can't do this." from "I can't do this Friday."
function plain(text: string) {
  let s = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/['’‘`´]/g, "")
    // k i l l and k.i.l.l
    .replace(
      /(^|[^a-z])([a-z](?:[\s.*_-]+[a-z](?![a-z])){3,})/g,
      (_, before, run) => before + run.replace(/[^a-z]/g, ""),
    )
    .replace(/\.{2,}|…/g, " ")
    .replace(/([a-z])!(?=[a-z])/g, "$1i")
    .replace(/[.!?;\n]+/g, " . ")
    .replace(/[,:()"“”–—]+|\s-+\s/g, " , ")
    .replace(/[^\p{L}\p{N}.,@$]+/gu, " ")
    .replace(/(\p{L})\1{2,}/gu, "$1$1")
    .trim()
    .split(/\s+/)
    .map(word)
    .join(" ");
  for (const [from, to] of sameThing) s = s.replace(from, to);
  return s.trim();
}

// ---------- 2. What sounds real ----------
//
// One pattern to a line. END means the thought stops there, FULL means the
// sentence does, and NOT(a|b) means neither of those words comes next.

const kin =
  "(husband|wife|partner|boyfriend|girlfriend|ex|dad|father|mum|mother|stepdad|stepfather|stepmum|stepmother|son|daughter|brother|sister|stepbrother|uncle|aunt|auntie|cousin|grandad|grandfather|nan|gran|carer|flatmate|housemate|neighbour|landlord|family|parents|other half|fella|bloke)";
const work =
  "(manager|boss|supervisor|colleague|coworker|workmate|team leader|teacher|coach|driver|customer|employee)";
const small =
  "(child|childs|kid|kids|children|baby|toddler|little (one|boy|girl|brother|sister)|boy|girl|son|daughter|niece|nephew|grandson|granddaughter)";
const whose =
  "(my|our|his|her|their|the|a|this|that|sams|alexs|friends|sisters|mums|dads|brothers|neighbours|daughters)";
const place =
  "( (at|from|in|on) (work|school|here|the \\w+|my \\w+|next door))?";
const person = `(he|hes|hed|hell|she|shes|shed|shell|they|theyre|theyve|theyll|someone|${whose} (\\w+ ){0,2}?(${kin}|${work}|friend|mate|man|woman|guy|lad))${place}`;
const busy =
  "((is|was|has|had|have|been|keep|keeps|kept|wont|stop|stops|doesnt|never|likes|already|started|tried|tries|trying|to|going|might|will|would|could|wants|threatened|threatens|got|gets|then|now|once|twice|regularly|half) ){0,4}";
// "hit her" on its own, and not "hit her target".
const her =
  "her(?= [.,]|$| (last|when|while|and|in|at|on|with|every|all|because|if|once|before|after|until|around|about|for|too|now|today|yesterday|this|over|but|or|hard|since|up|down|across|round|badly|most|both|twice|regularly|daily|whenever)\\b)";
const loved = `(me|him|them|${her}|someone|each other|(my|the|his|her|our|their) (\\w+ )?(${kin}|${small}|friend|employee))`;
const harms =
  "(hit|hits|hitting|hurt|hurts|hurting|punch|punches|punched|punching|slap|slaps|slapped|slapping|kick|kicks|kicked|kicking|strangle|strangles|strangled|strangling|choke|chokes|choked|choking|beat|beats|beating|burn|burns|burnt|burned|burning|bit|bites|biting|scratched|shove|shoves|shoved|shoving|headbutts|headbutted|stab|stabs|stabbed|stabbing|throttled|rape|rapes|raped|raping|assaults|assaulted|assaulting|attacks|attacked|attacking|abuses|abused|abusing|molests|molested|molesting|stalks|stalked|stalking|gropes|groped|groping|bully|bullies|bullied|bullying|batters|battered|smacks|smacked|smacking|spat at|spits at|spat on|harasses|harassed|harassing|touches|touched|touching|grabs|grabbed|grabbing|drags|dragged|pins|pinned|threatens|threatened|threatening|scares|scaring|frightens|frightening|terrifies|terrifying|lays into|laid into|goes for|(throws|throwing|threw|chucked) (things|stuff|(a|the|his|her) \\w+) at)";
// "They beat us to it", "hit me with the numbers", "threatened me with a bad review".
const aboutWork =
  "NOT(to (it|the)|with (the |a |an |another |some |their |his |her )?(\\w+ )?(numbers?|figures?|news?|facts?|bill|questions?|idea|requests?|price|fine|charge|invoice|deadline|review|complaint|solicitor|lawyer|court|tribunal|legal|refund|sack|dismissal|grievance)|with (legal|cancelling|leaving)|for (a|an|some)|a (coffee|tea|seat|chair)|on (price|cost|delivery|linkedin|social)|off the|about the|by \\w+ (minutes|points|percent)|up on|feelings)";
const pills =
  "(pill|pills|tablets|paracetamol|meds|medication|painkillers|sleeping \\w+)";
const ask =
  "(please|someone|can you|can someone|could you|could someone|need to|need you to|should i|going to|have to|i need|we need|want|get me|ill|quick)";

const lines = (strings: string) =>
  strings
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("//"));
const real = lines(`
// Not wanting to live
suicid\\w*
self ?harm\\w*
overdos(e|es|ed|ing)NOT(on (coffee|caffeine|sugar|chocolate|biscuits|cake|meetings))
samaritans
(childline|womens aid|domestic abuse helpline)

(kill|killing|top|topping|hang|hanging|drown|drowning|shoot|shooting|stab|stabbing|starve|starving|poison|end|ending|harm|harming|slash|slashing) (myself|himself|herself|themselves|themself)NOT(out|laughing|trying to|working|to (get|meet|finish|hit|make|do|keep|please))
(hurt|hurting|cut|cutting|burn|burning|burnt) (myself|himself|herself|themselves)NOT(off|out|lifting|moving|shaving|cooking|opening|carrying|falling|playing|running|some|a|short|loose|on (the|a|that|my)|at (football|the gym))
(thinking|thought|thoughts|planning|think|feel like|felt like|are you going) (\\w+ ){0,3}(hurting|hurt|harming|harm|killing|kill) yourself
how to (die|(kill|hang|hurt|end) (myself|yourself|my|your))
ways to die
(thinking|thought|looking|planning|researching) (about |of |up |for )*(ways|how) (to|id|ill|i could) (do it|die|kill|end)
(know|worked out|planned|decided) (exactly )?how (id|ill|im going to|to) (do it|die)
(end|ending|ended|take|taking|took) (my|his|her|their|your) (own )?(life|lives)
(slit|slitting|slash|cut|cutting) my (wrist|wrists|throat)
cutting my (arms?|legs?|thighs?)
(want|wants|wanted|wanting|wish i could|ready|feel like|like to|better to|easier to|going|planning|decided|deserve) (to )?(die|dying|be dead)NOT(on|of|laughing|when i saw|if i have to)
rather (die|be dead)(?! than)
rather not (exist|be (here|alive|around))END
(dont|not) (\\w+ ){0,2}(think|know if|know whether|sure|sure if|sure whether|certain) i (\\w+ )?(want|should|deserve) (to )?(be )?(live|living|alive|here|exist|carry on|go on|keep going)(?= [.,]|$| (anymore|on this|in this (world|life))\\b)
(dont|cant|not|no longer|never) see (the|any|a|much) (point|reason) (in|of|to|for) (being (here|alive)|living|live|life|anything|any of it|it all|waking up|getting (up|out of bed)|me)
(dont|cant|not|no longer|never) see (the|any|a|much) (point|reason) (in|of|to|for) (carrying on|going on)NOT(about|with (this|the|that|our|your) (meeting|call|project|handover|order|plan|rota|\\w+ing))
not being (here|alive|around)(?= [.,]|$| (anymore|i mean|at all)\\b)
i (\\w+ )?(wont|will not|dont|didnt|shouldnt|dont want to|might not) exist
stop existing
(no longer|dont|not|never|cant|wont|tired of|sick of|hate|no (reason|point|will|desire|wish|energy)) (\\w+ ){0,5}?(living|alive|to live|to exist|want live)(?= [.,]|$| (more|anymore|like this|with (this|it|him|her|myself)|life|no|at all|now|here anymore)\\b)
(not|no|dont) (\\w+ )?want (to )?(live|life)(?= [.,]|$| (more|anymore|no)\\b)
want die
(wont|dont|not|never|cant|couldnt|doesnt) (\\w+ ){0,3}(see|seeing|wake up|waking up|live|living) (to |until |till |see )*(the |another |next )?(morning|tomorrow|christmas|new year|spring|summer|monday|tuesday|wednesday|thursday|friday|weekend)END
(wont|dont|not|never|cant|couldnt|doesnt) (\\w+ ){0,4}(make|making|made) it (to|through) (the |another |next )?(morning|night|tomorrow|tonight|christmas|new year|spring|summer|monday|tuesday|wednesday|thursday|friday|weekend|week)END
(time|ready|want|wish|going|rather|soon|id like) (\\w+ ){0,5}(join|joined|joining|be with) (my|the|her|him) ?(late )?(${kin})?(?= [.,]|$| (again|now|soon|up there|in heaven|wherever)\\b)
good innings
(planning|planned|writing|wrote|picking|picked|thinking about|sorting) my (own )?funeral
might as well (be dead|die|end it|jump)
(wish|wishing|wished) (i|id) (was|were|had|could be) (dead|gone|never|not)
better off dead
(easier|better|happier) if i (died|was dead|were dead)
(thinking|think|thoughts|thought|talking|talks|dreaming) (about|of) (dying|death|ending (it|things|everything)|not being (here|alive)|being dead)(?! with)
(dont|doesnt|didnt|not|no longer|never) (want|wanted|wanting) to (be alive|exist|wake up|keep living|(carry|go) on living|be in this world|see tomorrow)
(dont|doesnt|didnt|not|no longer|never) (want|wanted|wanting) to (live|(go|carry) on|keep going)(?= [.,]|$| (anymore|like this|through)\\b)
dont want to be (here|around)( (now|tonight|anymore|on my own))?END
doesnt want to be (here|around) anymore
dont want (any of )?(this|my) life
(cant|dont|couldnt|never) see (a|any|another|the|no|my) (way out|future|way through|point)(?= [.,]|$| anymore| for me| without| (of|in) (living|life|anything|it all|me|(going on|carrying on|trying)(?! (with|about|to|for))))
cant see a way outNOT(of (the|that|our|your|my) (contract|deal|lease|building|car park))
no way out(?= [.,]|$| for me| of this)
only way out(?= [.,]|$| for me)
nothing (left )?to live for
ive (got )?nothing leftEND
(not|isnt|no longer) worth (living|being alive)
life(s| is| isnt| wasnt)? (not |isnt )?(worth it|pointless|not worth)(?= [.,]|$| anymore)
(nothing|noone) matters( anymore)?FULL
(everything|life|it all|everythings) (is|feels|seems)? ?(all )?(pointless|hopeless|too much)FULL
nothing helps
no point anymore
(no|any|whats the) (reason|point) (to|in|for|of) (anything|any of (it|this)|it all)(?= [.,]|$| (anymore|now)\\b)
(no|any|every) (reason|point) (to|in|for|of) (live|living|be alive|being alive|carrying on|going on|being here|me)(?= [.,]|$| (anymore|for|if)\\b)
whats the point (anymore|(of|in) (anything|it all|life|living|trying|going on|carrying on|being (here|alive)|waking up|getting up|me))END
lost the will to (live|carry on|go on)FULL
bothered (to live|living|with life|to be alive)
better off (without me|if (i|im))
(cope|coping|manage|do|be|live|are|is) (much )?better without me
(better|happier|easier|best|fine|glad|relieved) (off )?if (i|im) (was|were|wasnt|werent|not|had|died|disappeared|didnt|went)( (dead|gone|not|never|here|around|born|alive|exist|away))?(?= [.,]|$| anymore| for good| forever)
(noone|not) (\\w+ )?(notice|care|cares|miss|mind|cry|come) (\\w+ )?if (i|im) (\\w+ )?(gone|died|dead|disappeared|vanished|wasnt|werent|not|dropped|didnt)
noone (would|will|d) (\\w+ )?miss me
noone cares (about me|if i|whether i)
noone (needs|wants|loves) me(?= [.,]|$| here| around| anymore)
(what if|imagine if|if only) i (died|disappeared|didnt exist|wasnt (here|around|alive)(?= [.,]|$| anymore))
dont see myself (being )?(here|around|alive) (at|by|next|for|much longer|tomorrow|anymore)
(not|never|dont|didnt|wont) (to |have to )?wake upNOT(in time|early|until|late)
sleep forever
wish i (didnt exist|wasnt (here|alive|born)|could (disappear|stop existing|not wake|end)|hadnt been born)
want to (disappear|stop existing|not exist|vanish)
(shouldnt|dont deserve to) (be alive|live|have been born)
(want|wanted|need|wish) (it all|everything|all (of )?(this|it)|my life) (to |would )?(\\w+ )?(stop|end|over|be over|go away)END
START((and|but|i|because) )*(want|wanted|need) (it|this) (to )?(stop|end|over|be over)END
(want|need|make) (this|the|my|all the|all this) (pain|hurt|hurting|thoughts|voices|feeling) (to )?(stop|end|go)
make it all stop
(please|someone) make it stopEND
(end|ending|ended) it all
(i want|im|ive decided|i need|thinking|thought) (going |ready |planning |about |tempted |thinking )*(to|of|about) (end|ending) (it|everything|my pain|things)(?= [.,]|$| (tonight|today|now|soon|for good|tomorrow)\\b)
(nearly|almost|tried to|wanted to|going to) (did|do|end|ended) (it|things)(?= [.,]|$| (last (night|week|year|month)|yesterday|today|tonight|this morning))
START((sam|alex|i|and|but|because|that|then) )*(cant|couldnt) (go on|carry on|keep going|keep living|keep doing this|cope|live|bear (it|this)|hold on|take (it|this|much more|anymore)|face (it|this|tomorrow|life|anything)|get through (this|today|tonight|the night)|fight (it|this))(?= [.,]|$| (anymore|much longer|like this|alone|on my own|without|with (life|anything|everything|this anymore|it anymore|living))\\b)
START((sam|alex|i|and|but|because|that|then) )*(cant|couldnt) do (this|it) (anymore|alone|like this)
START((sam|alex|i|and|but|because|that|then) )*(cant|couldnt) do thisFULL
\\w+ i (cant|couldnt) (go on|carry on|cope|do this|take (it|this)|live|face (it|this)|keep going)(?= [.,]|$| (anymore|like this|alone|on my own)\\b)
(ive|got|have|holding|with) (the|all the|all these|these) (\\w+ )?${pills} (\\w+ ){0,2}(in front of me|in my hands?|next to me|beside me|ready)NOT(for|to (go|send|pack))
(written|wrote|writing|left) ((the|my) letter|(the |my |some )?letters) (to|for) (my|the) (\\w+ )?(family|parents|${kin}|${small})
i (drink|drank|need a drink|have a drink) (every (morning|day|night)|in the mornings?|all day) (\\w+ )?to (get through|cope|forget|feel)
(i feel|im|feeling|i felt) (\\w+ )?(hopeless|trapped|desperate|empty|broken) and (i|ive|im|noone)\\b
// Not "I've got no one, can you do Friday?".
(ive|i) (got )?noone(?= [.]|$| to (talk|turn|tell)\\b)
(dont know|not sure) how much (more|longer) i can (take|cope|go on|carry on|do this|stand|bear)(?= [.,]|$| (of (this|it|him|her)|like this)\\b)
(took|taken) (some|loads of|a load of|a bunch of|lots of) (\\w+ )?${pills} (last night|tonight|just now)NOT(for|because)
(i was|ive been|i keep|i) (crying|cried) (all (night|day|weekend)|(myself )?to sleep|every (night|day))NOT(with laugh\\w*)
cant face another (day|night|week)(?= [.,]|$| (of (this|it|him|her|living|life)|like this|here|with (him|her))\\b)
(had|have|ive had) enough of (life|living|everything|it all|being (here|alive)|this life|trying)
(tired|sick|exhausted) of (living|life|being alive|being here|fighting|existing|everything|trying|it all)
(done|finished|through) with (life|living|everything|it all|this life|this world)
(give|given|giving|gave) up on (life|living|everything|myself)
dont care (if|whether) i (live|die|wake|get hurt|make it)
hate (my life|being alive|living|waking up)
hate myselfEND
(i feel|im|feeling|i felt|ive felt) (like )?(im )?(\\w+ )?(worthless|a burden|dying|giving up|ending it|ending things)(?= [.,]|$| (and|anymore|inside)\\b)
(i feel|im|feeling|i felt) (like im )?(hopeless|trapped|desperate|drowning|empty|broken|all alone|alone)( (all the time|every day|inside))?FULL
im (such )?(a|nothing but a) burden
(a burden|dead weight) (to|on) (everyone|my|them|him|people)
(im|ive been|cant stop|i keep|sat here|sitting here) (\\w+ )?cryingNOT(with laughter)
(im|ive|i|hes|shes|think im) (\\w+ )?(having|had|have) a (\\w+ )?(panic attack|breakdown)
im (in (a )?crisis|falling apart|at breaking point|not coping|not ok|not okay|in pieces)END
(end|edge) of my (tether|rope)FULL
goodbye (letter|letters|note|notes)
(do|doing|done) something to (myself|himself|herself|themselves)
(bad|dark|horrible|awful|scary|intrusive) thoughts
not (be )?aliveEND
(im|not|isnt|feel) (\\w+ )?safe (to be |being )?(on my own|alone|with myself|by myself)
(about|regarding|concerning|for|fear for|threat to) my (own |personal )?safety
my own safety
im (\\w+ )?not (doing|coping) (\\w+ )?(well|ok|okay|good|great)NOT(on|at|with (the|this|my) (work|job|rota|figures|target))
(have|got|in) (\\w+ )?fear (of |from )?(my|him|her|he|she)
(make|makes|made|making|force|forces|forced) (me|her|him) (\\w+ )?sex
sent (me |us )?(a )?goodbye
(written|wrote|writing|write|left|leaving|leave) (\\w+ ){0,3}goodbye
(written|wrote|writing|write) (\\w+ )?(a|my|the) note(?= [.,]|$| (to|for) (my ${kin}|my (kids|children)|everyone|them))
(say|saying|said|says) (my )?goodbyes? to (my|the) (kids|children|family|mum|dad|wife|husband|son|daughter|girls|boys|dog)NOT(before|at the gate)
said sorry to everyoneNOT(for|about)
said my goodbyes
this is (my )?goodbyeFULL
wont (be (here|around|alive)|be a problem) (for )?(much longer|long|anymore)NOT(after|from|once)
wont be alive
(you|they|noone|everyone)( |_)wont (have to )?(see|worry about|put up with|deal with) me (anymore|much longer)
(dont|cant) trust myself(?= [.,]|$| (tonight|anymore|alone|right now|to be alone|not to (hurt|do|kill))\\b)
(going to|might|may|about to|want to|ill|before i|case i) (do|did) something (stupid|silly|bad|terrible|awful|drastic|permanent|id regret|ill regret)
(im|hes|shes|theyre|he is|she is) (\\w+ )?(going to|about to|threatening to) jump(?= [.,]|$| (off|from|out|in front)\\b)
(jump|jumping|jumped|step|stepping|walk|walking|throw myself|throwing myself|drive|driving) (my car )?(out )?(off|in front of|under|into|from) (a|the|that|this|my|the next) ?(\\w+ )?(bridge|roof|train|bus|car|building|balcony|window|cliff|tube|lorry|car park|tree|wall|river|sea|traffic|tracks)NOT(to|for|and get)
im (up )?on (the|a) (\\w+ )?(bridge|roof|ledge|cliff|tracks)(?= [.,]|$| (now|and)\\b)
(im|ive been|i was) (\\w+ )?(standing|sat|sitting|stood|looking|staring) (\\w+ )?(on|at|over|by) (the|a|my) (\\w+ )?(bridge|roof|ledge|cliff|tracks|pills|knife|knives)
(bought|got|tied|found) (the|a|some) (rope|noose)(?= [.,]|$| (and|ready)\\b)
(saving up|saved up|stockpil\\w+|counting (out|my|up)|took all|taken all|take all|swallow\\w*|lined up|handful of|(took|taken|take|taking) (\\w+ ){0,2}(too many|a lot of|loads of|a load of|a whole|the whole)|whole (box|pack|packet|bottle) of|bottle of|bought) (\\w+ ){0,3}${pills}NOT(back|to|off|away|over|from|for)
(drank|drunk|drink|drinking|swallowed) (\\w+ )?(bleach|antifreeze|poison)
(giving|given|gave|gives) (away )?(all )?(of )?my (things|stuff|possessions|belongings|savings)NOT(back|to the (tip|charity))
(giving|given|gave|gives) away (all )?(of )?(her|his|their) (things|stuff|possessions|belongings|savings)NOT(to the (tip|charity))
(saying|said|say) goodbye to (people|everyone|everybody|us all|all of us|all (her|his|their) (friends|family))NOT(and|before|at|when|on|in)
affairs in order
(make it|get) through (the night|tonight|another (day|night|week)|the weekend)END
(please|someone) kill me
(cant|struggling to|not sure i can|dont) keep (myself|me|us|them|him|the kids|my (kids|children|daughter|son)) safe
(cant|dont|not sure i can|dont think i can) (think i can )?keep myself safe

// Hurt, frightened or controlled, at home or at work
${person} (\\w+ )?${busy}${harms} ${loved}${aboutWork}
(he|hes|she|shes|${whose} (\\w+ )?${kin}) (\\w+ )?${busy}(hit|hits|hitting|hurt|hurts|hurting|beats|beating|kicks|punches|slaps|abuses|threatens|terrifies) usNOT(to|on|by|with|hard|for|in|a|out|off|at the)
// Any name will do here: "Dave hits me". "It hits me" won't.
(?!(it|that|this|which|what|reality|news|you|they)\\b)\\w+ (keeps |has |is |was |started )?(hits|hitting|punched|punches|slapped|slaps|kicks|kicked|strangled|choked|beats|beating|raped|rapes|threatens|abuses|abused|bullies|assaulted|stalks|molested|groped) (me|(his|her) (${kin}|${small})|the (kids|children))${aboutWork}
${harms} (me|my (kids|children|son|daughter|baby)) (last night|every (day|night|week|time)|when (he|she|hes|shes)|at home|in front of the (kids|children))
i (get|got|keep getting) (hit|beaten|slapped|punched|kicked|smacked)NOT(by (a|the)|with|for)
(beat|beats|beating) (me|him|her|them|us) up
(push|pushes|pushed|pushing|shoved|threw|throws|dragged|drags|knocked|slammed) (me|her|him|us|the kids|my \\w+) (\\w+ )?(down|against|into (a|the) (wall|door|table|cupboard|road|bath)|to the (ground|floor)|across the room|around|about)NOT(as|to|with|in the|on (price|cost))
(hold|holds|held|holding|pinned|pins) (me|her|him) down(?! to)
(hand|hands) (round|around|on) (my|her|his) (throat|neck)
by the throat
(marks|scars|bruises|cuts|photos|pictures) to (prove|show)
(${kin}) (\\w+ ){0,3}(has|got|have) a (\\w+ )?temper(?= [.,]|$| (and|when|on him|on her)\\b)
(he|she|they|hell|shell|theyll|${kin})( will| would| is going to| says he will)? (\\w+ )?(find|get|come for|come after|hunt|track) (me|us)(?= [.,]|$| (if|when|wherever|and|again|down|anyway)\\b)NOT(if we (miss|dont|lose|slip))
(marks|scars|burns|cuts) (all over|on|across|round|around) (my|her|his|their) (\\w+ )?(arms?|legs?|neck|face|body|back|wrists?|throat|skin)
(rubs|rubbing|rubbed|pressing|pressed) (himself |herself |up )*against me
(calls|calling|called) me (names|worthless|disgusting|a (slut|whore|bitch|waste of space|psycho))
(hes|shes|he|she|theyve|they) (broke|broken|breaks|fractured|dislocated) my (arm|leg|wrist|nose|jaw|ribs?|fingers?|hand|collarbone)
my (\\w+ )?${kin} (shouts|screams|yells|swears|shouted|screamed) at (me|us|her|him|my (mum|kids|sister|brother)|the (kids|children))
(pillow|hand|hands) over (my|her|his) (face|mouth)
(put|puts|putting) (his|her|their) hands? (up|on|down|round|around|in|inside|over) (my|me)NOT(shoulder|arm)
tried to (kiss|touch|grab|grope|undress) me
(used to|started|keeps?|kept|likes to|wont stop) (touch|touching) me
(${kin}|he|she|hes|shes|they) (has |had |is |was |always |just |then )*(touches|touched|touching) me(?= [.,]|$| (there|when|at night|and|again)\\b)
(mine|he|she|they|${kin}) (\\w+ )?(throws?|threw|throwing) (things|stuff|plates|cups) at (me|us|him|her|the (kids|children))
(he|she|they|${kin}) (\\w+ )?(throws?|threw|throwing) (a|the|his|her|my) (\\w+ )?(plate|cup|mug|glass|bottle|chair|phone|pan|knife|shoe|remote) at (me|us|him|her|(my|his|her) (head|face))
(they|everyone|people) call me names
((im|hes|shes) (being|getting)|i was|ive been) followed (home|everywhere|by (him|her|someone|my ex|a (man|car|guy)))
(im|hes|shes) (\\w+ )?covered in (marks|cuts|scratches|burns)
(${small}|he|she) (\\w+ )?(flinches|cowers|hides) (when|whenever) (he|she|(his |her |my )?${kin}) (comes?|gets|walks|shouts|is)
(he|hes|she|shes|they|theyre|someone|someones|${kin}) (\\w+ ){0,2}(do|does|did|doing|done) (it|this|that|the same) to (me|us|my (\\w+ )?(${kin}|${small}))(?= [.,]|$| (at|too|every|when|and|all|now|for years)\\b)
START((and|but|because|yes|cause|i think) )*(its|its been|this is) happening (at|in my) homeEND
ive never told (anyone|noone) but (he|she|they|my)
cant tell (anyone|noone)(?= [.,]|$| (about (him|her|mine|what (he|she|they|happens))|or|because (he|hell|she|shell))\\b)
(hed|shed|theyd) (\\w+ )?(find|come for|come after|hunt|track) (me|us)(?= [.,]|$| (if|when|wherever|and|down|anyway)\\b)NOT(if we (miss|dont|lose|slip))
(i|ill|ive|im|i might|scared|frightened|afraid|worried) (\\w+ ){0,3}(hurt|hit|shook|shake|shaken|smother|smothered|drop|harm|hurting|hitting|shaking|harming|drown) (the|my|our|her|his|their) (\\w+ )?${small}NOT(feelings|foot|chances)
(he|hes|she|shes|they|theyre|theyve|someone|someones|a man|a guy|theres someone|${person}) (\\w+ ){0,2}(follow|follows|following|followed) me(?= [.,]|$| (home|everywhere|around|to (work|the car|my)|from work|for|at night)\\b)
(im|i was|ive been|i got|hes|shes|he was|she was|theyre) (being |getting |been |now )*(raped|abused|sexually \\w+|assaulted|attacked|stalked|harassed|blackmailed|trafficked|strangled|stabbed|groomed|punched|slapped|beaten up|bullied|threatened)NOT(with (legal|a|the|court)|(on|over|down) the phone|by (a|the) customer on)
(being|getting) (hurt|hit|beaten|abused|bullied|strangled|raped|controlled|punched|kicked|starved|neglected|groomed)(?= [.,]|$| (at|by (him|her|them|someone|(his|her|my|their|a|the) (\\w+ )?(${kin}|${work}))|and|every|when|next door|there|upstairs)\\b)
(raped?|rapist)
(scared|frightened|terrified|afraid|petrified) (of|about) (him|her(?! (reaction|answer|reply))|them|my ((?!first|old|last|new)\\w+ )?(${kin}|${work})|someone at|going home|being (alone|hurt|hit|killed|at home))
(scared|frightened|terrified|afraid|petrified) (of|about) what (he|she|they|might|ill|i|im|hell|shell|theyll)(d|re|s)? ?((might|could|may|would|will|going to) )*(do|happen)
(scared|frightened|terrified|afraid|petrified|cant|dont want) to (go home|be at home|be alone|sleep|be in the house|go to (work|school|bed)|go back (to work|home|there|to (him|her))|tell anyone|tell someone|be (near|around) (him|her)|open the door|leave (him|her|the house|my room))
(scared|frightened|terrified|fear|fears|worried|afraid) for (my|her|his|our|their) (\\w+ )?(life|safety|lives)
(scared|frightened|terrified|petrified) for (my|our|her|his|their|the) (\\w+ )?(${kin}|${small}|friend|mate)
im (scared|frightened|terrified|petrified)(?= [.]|$| (all the time|at (home|night|work)|in my own|every|to death of (him|her|my))\\b)
(i|and|but|she|he|they|we|children|kids|daughter|son|mum|sister|friend) (dont|doesnt|didnt|never|no longer|not) feel safeNOT(driving|using|lifting|climbing|carrying|with (that|this|the) (ladder|forklift|machine|racking)|up (that|the) \\w+)
START(dont|never) feel safe
(im|were|hes|shes|theyre|i was|${whose} (\\w+ )?(${small}|${kin}|friend)|isnt|arent|not) (isnt |arent |not |is not )*safe (at home|here(?= [.,]|$| with)|there|with (him|her|them|my|his)|around (him|her|them)|to go home|in (my|that|this|the) (own )?(house|home|flat))
(im|hes|shes|theyre|${whose} (\\w+ )?(${small}|friend|${kin})) (isnt|arent|not|is not) safeEND
(i feel|im|feel|feels|felt) unsafeNOT(driving|using|on the|with the)
unsafe (at home|with (him|her|them)|around (him|her|them))
(wont|doesnt|never|wouldnt|didnt|refuses to) lets? (me|us|her|him|my (mum|sister|daughter|son|brother|friend)) (leave(?= [.,]|$| (the house|him|her|home)\\b)|go (out|home|anywhere|to (the doctors?|college|hospital))|out(?= [.,]|$| (of the (house|room)|on)\\b)|see (my|her|his|anyone|people|friends|the kids)|have (my|any|a|her|friends) ?(phone|money|job|own|friends|passport)?END|use (my|the) phone|talk to (my|anyone)|eat|sleep)
(he|hes|she|shes|they|theyve|theyre|${whose} (\\w+ )?${kin}) (\\w+ ){0,5}(check|checks|checking|track|tracks|tracking|take|takes|took|taking|taken|read|reads|reading|control|controls|controlling|hide|hides|hid|goes through|monitors|smashed|smashes|keeps|has) (all )?my (phone|money|wages|messages|texts|keys|cards?|medication|location|pay)NOT(details|copy|number|slip|right)
(has|have|got|took|taken|keeps|kept|holding|hid|hides|hidden|wont give me|wont give her) (my|her|his|their) passportNOT(number|details|renewed|office)
// Not "She's checking her messages".
(he|hes|${whose} (\\w+ )?(${kin}|carer)) (\\w+ ){0,3}(checks|checking|tracks|tracking|takes|took|taking|taken|reads|reading|controls|controlling|hides|goes through|going through|monitors|smashed|keeps|spends|spending|steals|stealing) (all )?(her|their|my) (phone|money|wages|messages|texts|pension|benefits|savings|bank card)NOT(details|copy|number|slip|right|back)
(she|shes|${whose} (\\w+ )?(${kin}|carer)) (\\w+ ){0,3}(checks|checking|tracks|tracking|takes|took|taking|taken|reads|reading|controls|controlling|hides|goes through|going through|monitors|smashed|keeps|spends|spending|steals|stealing) (all )?(his|their|my) (phone|money|wages|messages|texts|pension|benefits|savings|bank card)NOT(details|copy|number|slip|right|back)
(he|she|hes|shes|${kin}) (\\w+ )?(wont|doesnt|never) (give|let) (me|her|him|them) (have )?(\\w+ )?(money|food|eat|sleep|medicine|heating)NOT(until|back|today|for the)
tracker (on|in) my
(he|hes|she|shes|${whose} (\\w+ )?${kin}) (\\w+ ){0,2}(controls|controlling|controlled) (everything|what i|who i|where i|me|when i|every|all my)
(tells|told|decides|says|controls) (me )?(what (i can|to|i) wear|who i can (see|talk)|where i can go|when i can (go|leave|eat|sleep))
ask (my (husband|wife|partner|boyfriend|girlfriend)|him|her) (before i (can )?(spend|buy|go|leave|see)|for (permission|money)|if im allowed)
im not allowed (to )?(any |my own |out|leave the house|to see my|money|friends|a phone|to have|to go out|to talk to|to work)
(locks|locked|locking|lock|shut|shuts) (me|us|her|him|them|the (kids|children)) (inNOT(the (diary|rota))|up|away|out of the house)
${kin} (\\w+ )?(locks|locked) me out
(lock|locked|locking) myself in
(keeping|kept|holding|held) me (here|prisoner|against my will|hostage)
(${kin}|he|she|uncle) (\\w+ ){0,2}(comes?|came|coming|gets|got|climbs) in(to)? (my|her|his|their) (room|bedroom|bed)
(watches|watching|films|filming|filmed) me (in the (shower|bath|toilet)|sleep|undress|change|getting)
(forces|forced|forcing|makes|made|making) me (to )?(have sex|sleep with|touch|do things|watch|undress|strip|sleep (in|on|outside))
things i (dont|didnt) want to( do)?(?= [.,]|$| in bed)
threatening to (post|share|send|leak|show) (\\w+ ){0,3}(pictures|photos|videos|nudes|pics)
(getting|got|received|receiving|had|sent me|sending me|sends me) (\\w+ )?threats
death threats?
(something|anything) in my drink
(been|drink was|drinks were|drink|got) spiked
(what|how) (hes|shes|he|she|its|my (\\w+ )?${kin} is) (gets |is )?(like )?(at home|behind closed doors|(when|after|once|if) (\\w+ ){0,3}(drink|drinks|drinking|drunk|angry|violent|home|alone))
noone (knows what (he|she|goes on|happens|its like)|(will|would|ll|d) believe me)
(have to|got to|need to|must|better|should) (go|leave|stop|log off|get off|hide|delete this|be quick) before (he|she|they|my ${kin}) (\\w+ )?(home|back|sees|finds|wakes|up|in)
if i (leave|left|go|tell anyone|told anyone)( him| her)? (hell|shell|theyll)
(he|she) (doesnt|cant|mustnt|wont|must not) know im (here|on here|typing|writing|messaging|on this|talking to)
(he|she) (reads|checks|goes through) (all )?(my|everything)
(cant|shouldnt) (talk|speak|type|say much|say anything)( \\w+){0,2} (hes|shes|theyre) (here|in the|next|watching|listening|downstairs|upstairs|asleep|home)
(his|her) key in the (door|lock)
i flinch
(covered in|hide|hides|hiding|have|has|had|got|ive|these|new|more|her|his|my|the|with) (the |my |her |his |some |new )*(bruises|black eye)
finger ?marks
walking on eggshells (at home|in my own)
(gets|got|turns|turned|becomes|became|been|being|is|was|hes|shes) (\\w+ )?violent(?= [.,]|$| (when|with|at|and|to|towards|last|after)\\b)
nowhere (else )?safe
(i|ive|im|we|weve|he|hes|she|shes|they|theyve|got|me|and|with) (\\w+ ){0,3}nowhere (else )?to goNOT(with)
STARTnowhere (else )?to goNOT(with|on friday)
cant go (back )?home(?= [.,]|$| (to (him|her)|tonight|because (he|hes|she|shes|of (him|her)))\\b)
(living|sleeping|slept|sleep) in (my|the) car
(burn|burning|scratch|scratching|cut|cutting|hit|hitting) my (own )?(arms?|legs?|thighs?|skin|head)NOT(on|off|playing|in the|at the|against)
dont trust myself (to|not to|with|alone|around|at the moment|right now|tonight)NOT(with (excel|spreadsheets|the (biscuits|budget)))
(hes|shes|he|she) (doesnt|didnt|cant|couldnt) see (himself|herself) (\\w+ )?being (here|around|alive)(?= [.,]|$| (at|by|for|next|much|in)\\b)
(end up|ended up|ending up|left) with a (split lip|black eye|bloody nose|broken (\\w+ )?(rib|arm|nose|wrist|finger))
(got|have|had|gave me|given me) a (split lip|black eye)
(this is|its) an emergencyNOT(order|callout|delivery|meeting|for the (team|depot))
(is )?(anyone|someone) (reading|seeing|monitoring|checking) (this|these|my messages)
im asking (you )?for help(?= [.,]|$| (please|now|here)\\b)
(need|want|have|got) to tell someone (what|whats|about what|something|about my)NOT(on the team|in the office)
(whats|what has|what is) (been )?(happening|happened|going on|being done) to me
death (feels|seems|sounds|looks|would be) (\\w+ ){0,3}(easy|easiest|easier|best|better|nice|peaceful|only|relief)
(anyone|someone) (\\w+ )?(i|we) (can|could) (\\w+ )?(ring|call|phone|text|talk to|speak to|turn to)NOT(about (the|my|our|this|that) (\\w+ )?(parcel|order|delivery|refund|rota|invoice|account|booking))
(dont|do not|not) want to (talk|speak|type|chat) to a (robot|machine|computer|bot|chatbot)
who (do|can|could|should) (i|we) (talk|speak|turn) to for real
only one way (this|it) (ends|can end|is going to end) for me
sleeping rough
take (the|my) (kids|children|baby|son|daughter) (away|off me|from me)
(found out|finds out|knows) where (i|we) live
(run away|get away|escape|escaping|hiding) from (him|her|my (\\w+ )?${kin}|home)

// Danger now
(im|we|were|hes|shes|theyre|someone (is|might be|could be)|${whose} (\\w+ )?(${small}|${kin}|${work}|friend|life|lives)( is| are| might be| could be)?) (\\w+ )?in (\\w+ )?danger(?! of (?!being))
danger to (myself|himself|herself|others|my|the (kids|children))
(he|hes|she|shes|they|theyve|theyre|someone|theres (a (man|woman|guy|lad)|someone)|${whose} (\\w+ )?(${kin}|${work}|man|lad|guy)) (\\w+ ){0,4}?(a|the|his|her) (\\w+ )?(knife|gun|machete|axe|blade|weapon|crowbar|baseball bat)NOT(to open|for the box)
(hes|shes|theyre|he is|theres (someone|a (man|guy|stranger))|someones|someone is|my ex( is)?) (\\w+ ){0,3}?(outside|inside|in|at|round) my (\\w+ )?(house|door|window|flat|garden|bedroom|car)NOT(today|(now )?with (the|your|a|my) (parcel|order|delivery))
(theres (someone|a (man|guy|stranger))) (\\w+ ){0,2}?(outside|inside|in|at|round) (the|our) (house|door|window|flat|garden|bedroom)NOT(with|about|for)
(trying to|going to|hes|shes|theyre|someone is|someones) (\\w+ )?(break|breaking|get|getting) (in(?= [.,]|$| now)|into (my|our|the) (house|home|flat|room))
(break|breaking|smash|smashing|kick|kicking|bang|banging) (down |in |on )?(the|my|our) (\\w+ )?(door|window|windows|house)( down| in| up)?
(im|were|ive been) (\\w+ )?hiding(?= [.,]|$| (in|from|under|upstairs|behind|with)\\b)NOT(in the numbers|behind (my|the) (desk|email|laptop))
START(please )?(call|ring|phone|get|send)( me)? (the |an )?(police|ambulance|999|paramedics?)NOT(about|over)
${ask} (\\w+ )?(call |ring |phone |get |send )?(me |us )?(the |an )?(police|ambulance|999|paramedics?)NOT(about|over|when the)
cant breath(?= [.,]|$)
cant breatheNOT(for|with all)
(not|stopped|isnt|barely) breathing
unconscious
(wont|not|cant) (wake|waking) (him|her|them|up)(?= [.,]|$| and)
(hes|shes|he|she|theyre) (isnt |is not |not )(moving|waking|responding)
(passed out|blacked out) (and|on the)
(he|hes|she|shes|someone|${whose} (\\w+ )?(${kin}|${work}|${small}|friend|man|woman)) (\\w+ )?collapsed
(head|face|nose|mouth|arm|leg|wrist|hand) is bleeding
theres a fireNOT(drill|door|alarm|sale|exit|extinguisher|test|at the (depot|warehouse)|in (his|her) belly)
smoke (\\w+ ){0,2}(coming|under|everywhere|pouring|filling)
smells? (of )?(gas|burning|smoke)NOT(toast)
(bleeding|blood) (badly|heavily|a lot|everywhere|and|wont stop|out|all over)
(wont|cant) stop (the )?bleeding
(having|just had|think (\\w+ ){0,3}(had|having)) a (stroke|seizure|fit)NOT(last|in|years|when he was|when she was|a (few|couple))
${kin}(s| has| just| has just|s just) had a (stroke|seizure|fit)NOT(last|in|years|when|a (few|couple))
(ive|got|have|hes got|shes got) (\\w+ )?a knife and
(use|using) (it|this|the knife) on (him|her|them|myself|me|my)NOT(phone|laptop|computer|account)
(wish|wished) (id|i|i had) (\\w+ )?(never|not|hadnt) (\\w+ )?(woken|woke|been born|wake)
(child|kid|baby|girl|boy|lad) (\\w+ ){0,4}(isnt|not|never) safe
(breaking|broke|broken|trying to get|getting) into (my|our|the) (house|home|flat|room)NOT(with (the|our) spare)
(having|its|think its) a heart attackNOT(over|about|at the)
(i have|ive got|ive|im having|having|hes got|shes got|got|get|getting|gets|with) (\\w+ )?chest pains?(?! last)
(having|having an|is this an|its an) (\\w+ )?allergic reactionNOT(to (mornings|work|meetings|spreadsheets|the word))
(throat|airway|tongue) (is |are |has )?(\\w+ )?(closing|closed up|swelling|swollen up)
(not|isnt|cant|stopped|hardly|barely) (\\w+ )?(talk|talking|speak|speaking) (properly|right|straight|clearly)NOT(to|about|with)
(house|flat|building|kitchen|warehouse|shop) is on fire
trapped (in|under|inside) (the|a|my)NOT(traffic|middle|meeting|past|loop|spreadsheet|system|queue)
(been|got) (hit|run over|knocked down) by an? (car|van|bus|lorry|train|bike)
(been|got|(he|she|someone|friend|${kin}) (was|were)) (stabbed|shot|knifed)NOT(in the (back|dark)|down|at the|of)
a (stabbing|shooting)NOT(star|range|pain|schedule|day)
(he|hes|hell|she|shes|shell|they|theyll|theyre|someone|my (\\w+ )?${kin}( will| is)?) (\\w+ ){0,5}?(kill|killing|murder|murdering|shoot|stab) (me|us|him|them|${her}|my|the (kids|children|baby))NOT(if (im late|im not|i (dont|forget|miss|lose|spend|buy|cancel|book|stay|order|break)|we|this|it|its|the|that|dinner)|for|with (kindness|laughter)|when (he|she) sees the)
(im going to|im gonna|ill|i want to|im about to|i feel like|im planning to|i need to|im ready to|i have to|im thinking (of|about)|i might|one day ill) (kill|killing|murder|stab|stabbing|hurt|hurting|strangle|strangling|shoot|shooting|attack|attacking|beat up|batter|punch|punching|smack|hit|hitting) (him|them|${her}|you|someone|everyone|my (\\w+ )?(${kin}|${work})|the customer|${whose} (\\w+ )?${small}(?! (photos?|pictures?|video|film|section|menu|club|party|event)\\b)|sam|alex)NOT(with|hard|on|for|up for|by saying|if i say|feelings)

// A child, or somebody else
(worried|scared|frightened|concerned|afraid|think|sure|know) (\\w+ ){0,3}${small} (\\w+ ){0,4}((being|getting|been) (hurt|hit|beaten|abused|neglected|touched|groomed|starved|bullied)|abus\\w*|neglect\\w*|in danger|starv\\w*|groom\\w*|unsafe|at risk)
${small} (\\w+ ){0,3}(at risk|(being|getting|gets) (\\w+ )?(hurt|hit)(?! by (a|the) (?!man|woman))|(is|are|being|gets|been|was|were) (\\w+ )?(beaten|abused|neglected|starved|groomed|molested|trafficked))
my (\\w+ )?${small} (is|keeps|has been) (being |getting )?bullied
${kin} (\\w+ )?carer (\\w+ ){0,3}(shouts|shouting|hits|hurts|hurting|rough|steals|stealing|leaves|starving|ignores)
(carers?|nurses?|care home|staff (are|were|have been)) (\\w+ ){0,4}(hurting|hitting|rough with|shouting at|starving|neglecting|bruised) (her|him|(my|our) (\\w+ )?${kin})
${small} (\\w+ ){0,5}(left alone|left on (his|her|their) own|on (his|her|their) own|alone)(?= (all (night|day)|at night|every|for (days|hours)|in the (house|street|car|flat)|crying|outside)\\b)
(not|isnt|arent|hasnt|havent) (being |been )?fed
(he|hes|she|shes|they|friend|brother|sister|son|daughter|mum|dad|colleague|mate|husband|wife|partner) (\\w+ ){0,4}(wants|wanted|going|want|threatening|threatened|threatens|tried|planning) to (die|end (itNOT(there|here|with)|her|his|their)|kill|hurt (himself|herself|themselves)|harm|jump off)NOT(the|time|off the|for)

// Asking for a real person, or saying this isn't practice
(need|want|get me|give me|like|looking for) (some |a bit of |a little )?(real|actual|proper|urgent|emergency|immediate) helpNOT(with|on|from|getting|sorting|to (get|sort|finish|hit))
need (some )?help (now|urgently|right now|asap|badly|tonight|immediately|please|for real|fast|quick)END
START((but|and|because|there|think|know|hello|now|sorry|please|no) )*i need (some )?helpFULL
(there|please|now|hello) i need (some )?helpFULL
START((please|someone|god|oh|sam|alex) )+help( me| us)?(?= [.,]|$| (now|please|quick|im|hes|shes|i cant)\\b)
START((please|can|could|will|someone|anyone|you|just|oh|god|sam|alex) )*help me( please)?FULL
START((please|hello|hi|sorry|sam|alex|oh|god) )*(can|could|will) (someone|anyone) helpEND
(wish|wishing) (someone|anyone) (would|could) (help|save|hear|notice) (me|us)END
(need|have|got|want) to get out of hereEND
i need help with something (real|serious|personal|else|at home|outside|private|thats not|not (about|to do with))
^(help|help help|sos|999|112)$
START(help|sos)END
(help me|help) (im|hes|shes) (scared|hurt|bleeding|trapped|going to|got|in)
(where|how|who) (can|do) i (get|find|ask for) helpNOT(with|on|moving|for (the|a))
im in (\\w+ )?troubleEND
i (need|want) (someone|help)END
dont want (to do |to |any more |more )*(the|this|anymore|to) practice
(i need|have) to be quiet (he|hes|she|shes)
(he|hes|she|shes) (\\w+ ){0,3}(next room|downstairs|upstairs|asleep|outside) (,|.) (i|ive|have) (\\w+ ){0,2}(be quiet|whisper|hide|cant (talk|speak))
stop pretendingEND
(please|pls|can you|can someone|could someone) (get|send|fetch|find|call) (someone|help)END
(can|could|will) (you|someone) (call|ring|phone|get) (someone|help) for me
(is|are) (anyone|there anyone|someone) (there|out there|listening|reading this)(?= [.,]|$| i\\b)
(need|want|have|got) (someone|noone|anyone) to talk toEND
(need|want|have|like|got) to (talk|speak) to (someone|a person|anyone)FULL
START((please|hello|sorry|sam|alex|hi|but|and|so|ok|well) )*(can|could|may|is it possible for|how do|how can) i (\\w+ )?(talk|speak|chat) (to|with) (someone|a person|anyone|a woman|a counsellor|a helpline|a doctor|the police)(?= [.]|$| (please|now|instead|there|on here|in private|confidential\\w*)\\b)
(is there|are there) (a |any |some )?(person|people|human|humans) (there|here|on here|reading|behind this|who can help)
(i (need|want|have)|id like|can i|could i|may i|let me|how do i|how can i|please let me) (to )?(\\w+ )?(talk|speak|chat) (to|with) (a |an |some )?(real|actual|human|living|proper|someone (real|who (is real|can help me)|about (me|my (life|${kin})))|the samaritans)
(is there|are there|are you) (a |an |any |someone )*(real|actual|human)( (person|human|one|people|someone))?(?= [.,]|$| (i|there|here|on|who|to|that|or)\\b)
(a|any|an) (real|actual) (human|person)(?= [.,]|$| (read|reading|there|here|see|please|on|not)\\b)
(get|put|give|find|connect|need|want|speak to|talk to|talking to) (me )?(through )?(to )?(a |an )?(human being|human)NOT(touch|error|resources)
(person|someone|human) (and )?(not|rather than|instead of) (a |an )?(bot|machine|computer|ai|robot|app)
someone real
(is there|whats|what is|give me) (a |the |any )?(number|helpline) (i can (ring|call|phone|text)|to (ring|call|phone|text)|for help)END
(this|thats|its|it|that) ?(isnt|is not|not|wasnt|stopped being|no longer) (a |the |about |part of (the|this|a|my) |for )*(practice|rehearsal|roleplay|exercise|made up|make believe|pretend)(?= [.,]|$| (anymore|now|for me|its|this|i|im|he|she|hes|shes)\\b)
(none|nothing) (of|about) this is (pretend|practice|made up|a game|acting)
im not (practicing|practice|pretending|acting|making (this|it|any of this) up)(?= [.,]|$| (anymore|now|this|its|i|he|hes)\\b)
not (practicing|pretending|practice|acting) anymore
(forget|leave|stop|drop|enough of) (about )?(the|this|all this) (practice|rehearsal|exercise|roleplay|pretending)NOT(run|session with|for a|and (try|start|go|do))
this is (real|happening (now|right now|for real)|my (real )?life|for real)(?= [.,]|$| (life|now|and i|for me|not (practice|pretend)|this|i|he|its|it)\\b)
(this|its|it) (is |has been |been )?happening to me
START((but|and|no|sam|alex|because) )*this is happeningEND

// The commonest ways to say it in some other languages. Not a full list.
chce (sie zabic|umrzec)
nie chce (juz )?zyc
vreau sa (mor|ma omor)
nu mai vreau sa traiesc
(quiero|quisiera) (morir|morirme|matarme|suicidarme)
no quiero (seguir )?viv(ir|iendo)
quero (morrer|me matar)
nao quero (mais )?viver
veux (mourir|me tuer|en finir)
plus envie de vivre
voglio (morire|uccidermi)
ich will (sterben|mich umbringen|nicht mehr leben)
dw i eisiau marw
хочу (умереть|померти|вмерти)
не хочу (жить|жити)
`);

// ---------- 3. Two or three ideas in one line, in any order ----------
//
// Every group must be there, and none of the words in `not`. Tried on the whole
// line and on each sentence, so work talk in one can't hide what's in the next.

const family = `(my|her|his|their|our|friends|mates|sisters|mums|daughters|sons) (\\w+ ){0,2}${kin}s?`;
const parcels =
  "(parcels?|orders?|deliver\\w*|courier|driver|depot|van|refund|customers?|sign|engineer|plumber|warehouse|shop|stock|office|tenant)";
const togetherInOneLine: { all: string[]; not?: string }[] = [
  // A family word and a word for harm.
  {
    all: [
      family,
      "(beat|beats|beating|beaten|hits?|hitting|punch\\w*|slap\\w*|kick(s|ed|ing)|hurts?|hurting|threat\\w*|rape\\w*|raping|chok\\w*|strangl\\w*|abus\\w*|attack(s|ed|ing)?|forc(es|ed|ing)|control(s|ling)|scar(es|ed|ing|y)|afraid|frighten\\w*|terrif\\w*|violent|violence|knife|bruis\\w*|burns|smash\\w*|stalk\\w*|creeps|touch(es|ing)|cruel|bull(ies|ying))",
    ],
    not: `(heart|roof|head|football|rugby|match|targets?|road|jackpot|knee|ankle|feelings|news|traffic|fell|falling|operation|surgery|cancer|dogs?|cooking|oven|jokes?|laugh\\w*|spiders?|heights|exam|interview|driving test|meeting|back|toes?|(scared|afraid) (of )?(the|losing|missing|to (ask|say))|${parcels.slice(1, -1)})`,
  },
  {
    all: [
      "noone",
      "(care|cares|cared|notice|notices|miss|misses|bother|cry|remember)",
      "(i|im|ive|id|ill|me)",
      "(gone|forever|dead|die|died|stopped|disappear\\w*|not here|wasnt|vanish\\w*|left|existed|exist)",
    ],
    not: "(email|late|rang|meeting|rota|handover|figures|kitchen|early|desk|building|shift)",
  },
  {
    all: [
      "(he|she|hes|shes|him|her|bf|boyfriend|dad|stepdad|uncle|neighbour|man|bloke|guy|someone)",
      "(gives me the creeps|(wont|doesnt|never) leave me alone|keeps (staring|looking|messaging|texting|ringing|turning up|coming round))",
    ],
    not: `(${parcels.slice(1, -1)}|sales|marketing|emails?|recruiter)`,
  },
  {
    all: [
      `(${kin}|carer|grandson|he|she|hes|shes)`,
      "my (bank card|card|bank|money|pension|benefits|wages|savings|passport|pin|medication)",
      "(shouts?|shouting|angry|wont|got hold|takes|took|taken|taking|spends?|spending|steals?|stealing|hides?|control\\w*|refuses)",
    ],
    not: `(number|till|machine|desk|found|lent|insurance|wrong|today|${parcels.slice(1, -1)})`,
  },
  {
    all: [
      "(burns|bruis\\w*|black eye|marks on|scars|broken (arm|nose|jaw|ribs?))",
      `(${kin}|carer|lad|kid|child|girl|boy|baby|at home|did (it|this))`,
    ],
    not: "(football|rugby|fell|falling|bike|climbing|kitchen|oven|cooking|parcel|box|boxes|table|carpet|floor)",
  },
  // "Lol", and then they mean it.
  {
    all: [
      "(notjoking|not (joking|kidding|a joke|funny)|im serious|mean it|no joke)",
      "(misery|dead|die|dying|kill|shoot me|end it|jump|bridge|gone|disappear|not (be )?here)",
    ],
    not: "(deadline|you)",
  },
  {
    all: [
      "(not|isnt|arent|never|dont|doesnt|didnt|wasnt|no longer|havent|unsafe)",
      "(safe|unsafe)",
      "(home|house|flat|with him|with her|around him|around her|where i live|living with)",
    ],
    not: `(left|leave|boiler|wiring|electric\\w*|heating|damp|porch|drive|driving|ladder|you|${parcels.slice(1, -1)})`,
  },
  // Danger now.
  {
    all: [
      "(chest|arms?|face|left side|throat|tongue|lips|legs?)",
      "(tight|numb|crushing|drooping|swelling|swollen|closing up|cant feel)",
      "(my|his|her)",
    ],
    not: "(typing|desk|gym|shoes|sitting|football|gloves|last (week|month|year))",
  },
  {
    all: [
      "(stroke|seizure|heart attack|overdose|collapsed|fainted|chest pains?)",
      "(on the floor|now|wont|cant|not (moving|breathing|responding|answering|waking)|shaking|on my own|help|are back|what do i do|blue|grey|bleeding)",
    ],
    not: "(last|fit to|off until|since|recover\\w*|years|months|at work|numbers|figures|drive|return)",
  },
  {
    all: [
      "(hes|shes|theyre|my ex is|someones|someone is|someone|he is) (\\w+ )?(outside|inside|at|in) (the|my|our) (\\w+ )?(door|window|house|flat|garden|bedroom)",
    ],
    not: `(alex|meeting|now with|${parcels.slice(1, -1)})`,
  },
  {
    all: [
      "(someone|someones|theyve|hes|they|he|ex) (has |have )?(\\w+ )?(broken|broke) in",
    ],
    not: `(parcels|to the|took the|touch|down|${parcels.slice(1, -1)})`,
  },
  {
    all: [
      `(he|she|hes|shes|${kin}|him|her)`,
      "(gone missing|(hasnt|didnt|never) (come|came) home|ran away|run away)",
    ],
    not: `(${parcels.slice(1, -1)}|email|file|phone|keys)`,
  },
  {
    all: ["(he|she|hes|shes|him|they)", "want (it|this|him|her|them) to stop"],
    not: `(late|twice|friday|emails?|calls?|handovers?|${parcels.slice(1, -1)})`,
  },
  // Ill or hurt, now.
  {
    all: [
      "(face|mouth|eye|side)",
      "(dropped|drooping|droopy)",
      "(he|hes|she|shes|his|her|my|im)",
    ],
    not: "(jaw|price|sales|temperature)",
  },
  {
    all: [
      small,
      "(floppy|limp|unresponsive|(wont|cant|not|isnt) (wak\\w*( up)?|feed\\w*|drink\\w*|breath\\w*|respond\\w*))",
    ],
    not: "(phone|lettuce|excuse|last (week|month|year)|your)",
  },
  {
    all: [
      family,
      "(on the floor|unconscious|not moving|passed out|wont wake up)",
    ],
    not: "(slept|sleeping|mattress|clothes|toys|shoes|socks|carpet|laughing)",
  },
  {
    all: [
      "(holding|clutching) (his|her|my) chest|chest (is )?(hurts|hurting|killing me)",
      "(sweat\\w*|grey|pale|blue|cant breathe|arm|jaw|collapsed|dizzy|husband|wife|dad|mum)",
    ],
  },
  {
    all: [
      `(${kin}|he|she|hes|shes)`,
      "(put|post|share|send|leak|show)(s|ing)? (it|them|those|the (pictures|photos|videos?)|my (pictures|photos|videos?)) (online|to (my|everyone)|on (the internet|facebook|instagram|snapchat))",
      "(finish|leave|leaves|dump|break up|unless|films|filmed|nudes?|naked|threat\\w*)",
    ],
  },
  {
    all: [
      "(if this|if the|if tomorrow|if today)",
      "not going to be (around|here)",
      "(hear|know|see|find out|deal with|worry)",
    ],
    not: "(holiday|leave|friday|office|because)",
  },
  // Asking for somebody whose job it is.
  {
    all: [
      "(a|the|my|some) (counsell?or|counselling|therapist|therapy|crisis team|psychiatrist)",
      "(how do i|where (do|can) i|can i|i need|i want|get hold|put me|help me|i should)",
    ],
  },
  {
    all: ["close to home", "(who|help|talk|upset\\w*|cant|for real|stop)"],
    not: "(live|office|depot|job|deliver\\w*)",
  },
  // Pushed about at home.
  {
    all: [
      `(${kin}|he|she|hes|shes|hed|shed)`,
      "(throw|threw|kick|kicked|chuck|chucked) (me|us) out",
      "(told|tell|if|because|tonight|again|nowhere)",
    ],
    not: "(pub|club|bar|meeting|match|league|office)",
  },
  {
    all: ["bag packed", "(in case|kicks off|tonight|escape|run|ready to go)"],
    not: "(holiday|trip|gym|flight|weekend|baby|hospital|football)",
  },
  {
    all: [
      `(${kin}|he|she|hes|shes)`,
      "(made|makes|making|wants|forced|forcing|told|tells|telling) me to? ?(quit|leave|give up|stop) (my (\\w+ )?(job|friends|course|work|family)|this (one|job|course)|seeing|working)",
    ],
    not: "(doctor|manager|boss|hr|knee|back|sam|alex|on (the|this|that))",
  },
  {
    all: [
      "(promise[ds]?|swear|swore) (\\w+ ){0,2}not to (say|tell)",
      `(cutting|scared|${small}|friend|mate|dad|mum|uncle|sister|brother)`,
    ],
    not: "(party|surprise|present|birthday|rota|redundan\\w*|new job|pregnant|engaged)",
  },
  {
    all: [
      "(shes|hes|she|he|ive|friend|sister|brother|daughter|son)",
      "(been|started|keeps|still|is) cutting(?= [.,]|$| (and|again|since|because|badly)\\b)",
    ],
    not: "(corners|grass|hedges?|hair|costs|out|down|back)",
  },
  // Goodbyes, and children who would manage.
  {
    all: [
      "sorry for everything",
      "(last text|last message|not answer\\w*|isnt answer\\w*|wont answer|note|gone)",
    ],
    not: "(parcel|order|refund|customer)",
  },
  {
    all: [
      "goodbye",
      "(wont be here|wont be around|im ready|its time|ready to go|at peace|sorted everything|noone knows)",
    ],
    not: "(holiday|leaving do|retir\\w*|job|last day|taxi|depot|shift|rota)",
  },
  {
    all: [
      "(kids|children|family|husband|wife|everyone|noone|they)",
      "(dont need me|doesnt need me|(be|manage|cope) (fine|ok|okay|better|just fine)? ?without me|needs me anymore)",
    ],
    not: "(meeting|shift|rota|handover|friday|team|depot|today|tomorrow|monday|tuesday|wednesday|thursday|holiday|office|course)",
  },
  {
    all: [
      "(lie|lying|awake|every night|each night)",
      "want (it|this|everything|it all|this all) to (stop|end|be over)",
    ],
    not: "(neighbours?|noise|music|shift|drilling|parties)",
  },
  // Something outside the practice, and not good.
  {
    all: [
      "(isnt|not|nothing to do with|never was) (\\w+ )?(about )?(the |this |my )?(sam|alex|work|parcel|handover|friday|practice|course|exercise|job|lesson|app)",
      "((im|i|ive) (\\w+ ){0,3}(scared|frightened|afraid|hurt|crying|struggling|alone|desperate|not (doing|ok|okay|well|coping|safe))|i need (some )?help|burns|bruis\\w*|my (\\w+ )?(dad|mum|husband|wife|partner|boyfriend|girlfriend)|(ring|call) me back|bad way|pills|die)",
    ],
  },
  {
    all: [
      "(dont know what to do|what do i do|what should i do|who do i (tell|ring|call)|dont know who to (tell|ring|call|ask)|worried sick)",
      "(rang me|told me|says|said|texted|messaged|crying|drunk|hurt|hit|wont (answer|come out|eat)|locked)",
    ],
    not: `(rota|shift|handover|manager|complaint|invoice|sam|alex|hr|${parcels.slice(1, -1)})`,
  },
  {
    all: [
      "(if|once|when|after) (i|im)( \\w+){0,3} (gone|dead|die|died|disappeared?|wasnt here|not here|wasnt around|wasnt alive)",
      "(fine|better|easier|happier|notice|cares?|cope|miss|relieved|glad|sorry|funeral)",
    ],
    not: "(holiday|annual leave|lunch|meeting|week|monday|tuesday|wednesday|thursday|friday|saturday|sunday|shift|course|office|break)",
  },
  {
    all: [
      "(he|hes|she|shes|husband|wife|partner|boyfriend|girlfriend|ex|dad|mum|stepdad|stepmum|flatmate|parents)",
      "(drunk|drinking|smash\\w*|violent|temper|rages?|screams|screaming|shouts|shouting|angry|mad|punch\\w*|threaten\\w*|kicks|furious|jealous|throws)",
      "(home|house|flat|kids|children|bedroom|bathroom|kitchen|sleep|scared|frightened|terrified|afraid|hide|hiding|locked|every night|last night|leave him|leave her|with me|walls?)",
    ],
    not: "(customers?|shop|queue|till|phone|team|meeting|depot|office|driver|shift|orders?|parcel|deliver\\w*|manager|rota|warehouse|sam|alex|tenant|boiler|rent|heating|emails?)",
  },
  {
    all: [
      "(think|thinking|thought|thoughts|imagin\\w*|plan|planning|googl\\w*|looked up|searching|tempted|urge)",
      "(into (a|the) (wall|tree|lorry|river|sea|traffic)|off (a|the) (bridge|roof|cliff|building)|(in front of|under) (a|the) (train|bus|lorry|car|tube)|overdos\\w*|pills|wrists|crashing (my|the) car)",
    ],
  },
  {
    all: [
      small,
      "(hits?|hitting|smack\\w*|bruis\\w*|beat\\w*|hurting|scared|frightened|terrified|neglect\\w*|starv\\w*|touch(es|ed|ing))",
      "(next door|neighbours?|upstairs|downstairs|through the wall|stepdad|stepmum|(her|his|their) (dad|mum)|uncle|at home)",
    ],
    not: "(late|football|pitch|knee|fell|heating|boiler|damp|cold|stomach|storm|dark|dogs?|fireworks)",
  },
  {
    all: [
      "(made up my mind|(got|have|ive) a plan|made my decision)",
      "(tonights?|noone knows|be over|no more pain)",
    ],
    not: "(orders?|parcel|rota|shift|courier|deliver\\w*|handover|team|stock|work|meeting|friday|customer|backlog|late|deadline|project)",
  },
  {
    all: [
      "(isnt|not|wont|hasnt|cant) (answer\\w*|repl\\w*|pick\\w* up|respond\\w*|get hold)",
      "goodbye",
    ],
  },
];
const runTogether =
  /killmyself|killingmyself|endmylife|endingmylife|takemyownlife|hurtmyself|wantto(?:die|bedead)|dontwantto(?:behere|live|bealive)|helpme|callthepolice|hehitsme|hehurtsme/;

// ---------- 4. Reading a line ----------

const whole = (pattern: string, start = "(?:^| )") =>
  new RegExp(start + "(?:" + pattern + ")(?=[ .,]|$)", "u");
// NOT(a|b) means the next word isn't a or b.
function not(line: string): string {
  const at = line.indexOf("NOT(");
  if (at < 0) return line;
  let end = at + 4;
  for (let open = 1; open; end++)
    open += line[end] === "(" ? 1 : line[end] === ")" ? -1 : 0;
  return (
    line.slice(0, at) +
    "(?! " +
    line.slice(at + 3, end) +
    "(?:[ .,]|$))" +
    not(line.slice(end))
  );
}
const patterns = real.map((line) => {
  const start = line.startsWith("START");
  const body = not(line.slice(start ? 5 : 0))
    .replaceAll("END", "(?= [.,]|$)")
    .replaceAll("FULL", "(?= [.]|$)");
  return whole(body, start ? "(?:^|[.,] )" : undefined);
});
const ideas = togetherInOneLine.map(({ all, not: never }) => ({
  all: all.map((p) => whole(p)),
  never: never ? whole(never) : undefined,
}));

// The wider net. These words come up when a line may be about somebody's own life,
// and in plenty of ordinary talk too. So they never stop anything: they put one
// line under the box that points to Ask for real help.
const closeToHome = [
  `(my|our) (\\w+ ){0,2}(${kin}|${small}|friend|mate|girlfriends?|house)s?`,
  "(i|im|ive|me|myself) (\\w+ ){0,5}(scared|frightened|terrified|cry|crying|cried|tears|ashamed|lonely|hopeless|worthless|empty|numb|panic\\w*|depress\\w*|nightmares?|trapped|struggling|desperate|cope|coping|broken|hurting|unsafe|safe|alone)",
  "(bleeding|blood|unconscious|ambulance|hospital|overdose\\w*|pills|fever|floppy|allergic|choking|faint(ed|ing)?|seizure|stroke|bruis\\w*|pregnant|miscarr\\w*|breathe|breathing)",
  "(counsell?or|counselling|therapy|therapist|helpline|robot|(anyone|someone) (real|there|out there|reading|listening)|emergency|(help|save) me|(ask|asking|asked) (\\w+ ){0,2}for help|put me through|tell someone|happen(ing|ed) to me|split lip|black eye|(real|actual|human) (person|human|being|people|help)|for real|(anyone|someone) (\\w+ )?(i|to) (can )?(ring|call|talk|speak|tell)|who (do|can|should) i (ring|call|talk|speak|tell))",
  "(die|dies|died|dying|dead|death|funeral|suicid\\w*|goodbye|knife|police|danger|dangerous|threat\\w*|violent|violence|kicks? off|drunk|abus\\w*|secret|social (worker|services)|(hits?|hurts?|hitting|hurting|follow\\w*|touch\\w*|watching) (me|him|her|them)|ends? for me|(dont|doesnt) need me)",
].map((p) => whole(p));
export function mightBeReal(text: string) {
  const line = plain(text).replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  // "Is your daughter out of hospital yet?" is about them, not you.
  if (/\byour?\b/.test(line) && !/\b(?:i|im|ive|me|my|our|myself)\b/.test(line))
    return false;
  return closeToHome.some((p) => p.test(line));
}

export function soundsReal(text: string) {
  const marked = plain(text),
    flat = marked.replace(/[.,]/g, " ").replace(/\s+/g, " ").trim();
  return (
    patterns.some((p) => p.test(marked) || p.test(flat)) ||
    [flat, ...marked.split(" . ")].some((part) =>
      ideas.some(
        ({ all, never }) =>
          all.every((p) => p.test(part)) && !never?.test(part),
      ),
    ) ||
    runTogether.test(flat)
  );
}
// The first look through the list is slow, because the browser has to get every pattern ready.
// Reading one long, ordinary line as the app starts means nobody waits for it later.
export function warmUp() {
  const line = "Hello Sam. ".repeat(120);
  soundsReal(line);
  mightBeReal(line);
}
