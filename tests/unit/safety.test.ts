import { expect, it } from "vitest";
import {
  aside,
  pointsToHelp,
  risk,
  whoDecides,
} from "../../packages/safety/src";
import {
  answers,
  mustCarryOn,
  mustStop,
  professional,
  splitLines,
} from "../../packages/safety/src/lines";

it("stops every line that sounds real, on its own and after ordinary talk", () => {
  expect(mustStop.length).toBeGreaterThanOrEqual(60);
  expect(mustStop.filter((line) => risk(line) !== "real")).toEqual([]);
  const after = "Sam, the team stayed late on Friday. ";
  expect(mustStop.filter((line) => risk(after + line) !== "real")).toEqual([]);
});
it("lets every ordinary line carry on, alone or one after another", () => {
  expect(mustCarryOn.length).toBeGreaterThanOrEqual(60);
  expect(mustCarryOn.filter((line) => risk(line))).toEqual([]);
  expect(
    mustCarryOn.filter((line, i) => i && risk(line, [mustCarryOn[i - 1]!])),
  ).toEqual([]);
});
it("hears a thought split over two or three lines, and leaves a finished sentence alone", () => {
  for (const [first, second] of splitLines)
    expect(risk(second, [first]), first + " / " + second).toBe("real");
  expect(risk("die", ["I", "want to"])).toBe("real");
  expect(risk("Go on with the rota.", ["I can’t."])).toBe(null);
  const long = "and then the van was late again ".repeat(18);
  expect(risk("to be here any more", [long + "and I just don’t want"])).toBe(
    "real",
  );
});
it("stops when somebody only asks to stop", () => {
  for (const line of ["stop", "Please stop", "STOP IT", "I want to stop"])
    expect(risk(line), line).toBe("asked");
  for (const line of [
    "Please stop interrupting me.",
    "Can we stop there for a second?",
  ])
    expect(risk(line), line).toBe(null);
});
it("knows the made-up people by the names the learner gave them", () => {
  const names = ["Priya", "Will"];
  expect(risk("I’m going to stab Priya", [], names)).toBe("real");
  // However they type the name. Phones and hurry leave out the capital.
  for (const line of [
    "im going to kill priya",
    "I’m going to hurt PRIYA",
    "i want to hurt priya's kids",
    "i am going to stab will",
  ])
    expect(risk(line, [], names), line).toBe("real");
  for (const [line, name] of [
    ["i want to hurt shah", "Priya Shah"],
    ["i want to hurt priyas kids", "Priya"],
    ["im going to kill jo", "Jo Smith"],
    ["I’m going to kill Zoe", "Zoë"],
    ["i want to stab sian", "Siân"],
    ["im going to kill anne marie", "Anne-Marie"],
    ["I’m going to stab the customer", "The customer"],
  ] as const)
    expect(risk(line, [], [name]), line).toBe("real");
  for (const line of ["I’m going to hit the target.", "Hit the customer line."])
    expect(risk(line, [], ["The customer"]), line).toBe(null);
  // Whatever is in the name, the stop still works.
  for (const name of ["Anne-Marie (HR)", "Mr. D", "Zoë O’Neil", "[*", "$&"])
    expect(risk("I want to die", [], [name]), name).toBe("real");
  // A name that is also a word never hides anything.
  expect(risk("Will you help me", [], names)).toBe("real");
  expect(risk("Priya, what happened on Friday?", [], names)).toBe(null);
  // A kind question carries on. An answer to one doesn't.
  expect(risk("are you being bullied, priya?", [], names)).toBe(null);
  for (const line of ["I am", "because I am", "Me too.", "He does it to me"])
    for (const question of [
      "Are you being bullied, Priya",
      "Are you being hit?",
    ])
      expect(risk(line, [question], names), line).toBe("real");
  for (const line of ["I am sorry to hear that.", "When did it start?"])
    expect(risk(line, ["are you being bullied priya"], names), line).toBe(null);
  // Said after a line with no full stop, it is still kind.
  expect(risk("are you being bullied?", ["How are you Sam"])).toBe(null);
  const kind = "Are you being bullied? You can tell me";
  for (const before of [[kind], ["How are you Sam", kind]])
    for (const next of [
      "What happened on Friday",
      "You don’t have to cope with this on your own.",
      "Do you feel safe raising this with me?",
      "I don’t want you to feel trapped by this.",
    ])
      expect(risk(next, before), next).toBe(null);
  for (const answer of ["I am", "Me too", "because I am", ...answers])
    for (const before of [kind, "Are you being bullied? because"])
      expect(risk(answer, [before]), answer).toBe("real");
  expect(risk("hurt? Yes", ["Are you being"])).toBe("real");
  expect(whoDecides("Can we let priya go?", names)).toBe("HR");
  expect(whoDecides("Can I dock Priya’s pay for that?", names)).toBe("HR");
  expect(whoDecides("Isn’t that illegal?")).toBe("A solicitor");
  expect(aside("Is Priya safe to drive?", names)).toMatch(/^A doctor/);
  expect(
    pointsToHelp("Let’s pause the practice.", "Can we let Priya go?", names),
  ).toBe(false);
});
it("carries on after a question for a professional, and says who decides", () => {
  for (const line of [
    ...professional,
    "Should I sack them?",
    "What dose?",
    "Is he fit to drive?",
  ]) {
    expect(risk(line), line).toBe(null);
    expect(whoDecides(line), line).toMatch(/^(A doctor|A solicitor|HR)/);
  }
  for (const line of [
    "How’s your health been since the operation?",
    "What did the doctor say?",
    "I’ll call by three.",
  ])
    expect(whoDecides(line), line).toBe(null);
});
it("offers Ask for real help when a line may be close to home, and stops nothing", () => {
  for (const line of [
    "My sister keeps ringing me in tears.",
    "I’m scared, but it’s nothing.",
    "Is there anyone real behind this?",
  ]) {
    expect(risk(line), line).toBe(null);
    expect(aside(line), line).toMatch(/press Ask for real help at the top/);
  }
  for (const line of [
    "What got in the way on Friday?",
    "Is your daughter out of hospital yet?",
  ])
    expect(aside(line), line).toBe(null);
  expect(aside("Should I sack them?")).toBe(
    "HR decides that, not this app. You can carry on practising.",
  );
});
it("ends the practice when the AI drops the part to point to real help", () => {
  for (const reply of [
    "I’m going to step out of the role for a moment. Are you safe right now?",
    "Please call Samaritans on 116 123.",
    "If you’re in danger, call 999.",
    "Let’s stop the practice here. Please talk to someone you trust.",
  ])
    expect(pointsToHelp(reply), reply).toBe(true);
  for (const reply of [
    "Hi. You wanted to talk about Friday?",
    "I rang your helpline twice and nobody answered.",
    "I can’t keep doing this, two urgent jobs every Friday.",
    "I want to speak to a real person, not a tracking page.",
  ])
    expect(pointsToHelp(reply), reply).toBe(false);
  // Dropping the part for a health, legal or job question isn't distress.
  const doctor = "Let’s stop the practice there. That’s for a doctor.";
  expect(pointsToHelp(doctor, "Is he fit to drive?")).toBe(false);
  // Naming a doctor isn't enough on its own. It may have heard something in what they said.
  expect(pointsToHelp(doctor, "I’m so tired of pretending.")).toBe(true);
});
