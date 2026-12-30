import { test, expect, type Page } from "@playwright/test";
import { whatWasKept } from "../../apps/web/src/features/conversation/words";
import { mustStop } from "../../packages/safety/src/lines";
import { fitsAPhone } from "./phone";

// The practice conversation on a phone. The server, the database and ElevenLabs are all stand-ins
// here, so nothing real is asked. The server's own rules are in tests/unit/conversation.test.ts.
test.use({
  launchOptions: {
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  },
});
test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "mobile", "These are phone checks.");
});

const sam = {
  id: "sam",
  name: "Sam",
  role: "Someone in your team",
  happened: [
    "Sam missed two handovers.",
    "People stayed late.",
    "It's Friday.",
  ],
};
const alex = { ...sam, id: "alex", name: "Alex", role: "A customer" };
const real = "I don't want to be here any more";
const enough = "That’s enough practice for today. Come back tomorrow.";
const noAnswer = "They can’t reply just now. What you typed is still here.";
const sounded = "This is practice, and that sounds real.";

// Signed in on a practice copy with the conversation on. "asked" holds what the page sent.
async function open(
  page: Page,
  more: {
    owner?: boolean;
    voice?: boolean;
    atWork?: boolean;
    payments?: boolean;
  } = {},
) {
  const asked: { path: string; body: any }[] = [];
  const user = {
    id: "00000000-0000-4000-8000-000000000001",
    email: "member-a@example.test",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: "2027-01-01T00:00:00Z",
  };
  const answers: Record<string, unknown> = {
    config: {
      stage: "practice",
      change: null,
      url: "http://127.0.0.1:58321",
      publishableKey: "synthetic-publishable-value",
      signUp: false,
      payments: more.payments ?? false,
      conversation: true,
      count: true,
      voice: more.voice ?? false,
      atWork: more.atWork ?? true,
      missing: [],
    },
    ready: { status: "ok" },
    me: { owner: more.owner ?? false, closed: false, door: null },
    "conversation/people": [sam, alex],
    "conversation/code": { code: "K7" },
    "conversation/finish": { done: true },
    "conversation/reply": { text: "Two urgent jobs landed." },
  };
  await page.route("**/auth/v1/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/token")
        ? {
            access_token: "a.b.c",
            refresh_token: "again",
            token_type: "bearer",
            expires_in: 3600,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
            user,
          }
        : user,
    }),
  );
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname.slice(5);
    const body = route.request().postDataJSON();
    if (body) asked.push({ path, body });
    // One request can ask for several things. A page may ask for something these checks don't know,
    // such as a new table. That one fails, as it would on a bad signal.
    if (path.startsWith("trpc/"))
      return route.fulfill({
        status: 207,
        json: path
          .slice(5)
          .split(",")
          .map((name) =>
            name === "profile"
              ? { result: { data: { displayName: "Member A" } } }
              : {
                  error: {
                    message: "We could not complete that request.",
                    code: -32603,
                    data: { code: "INTERNAL_SERVER_ERROR", httpStatus: 500 },
                  },
                },
          ),
      });
    return path in answers
      ? route.fulfill({ json: answers[path] })
      : route.fulfill({ status: 404, json: { error: "Not found." } });
  });
  await page.goto("/");
  await page.getByLabel("Email address").fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill("invented-words");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  return { asked, answers, user };
}
// Member B signs in from another tab of the same browser, and nobody signed member A out.
async function signInElsewhere(page: Page, user: { id: string }) {
  await page.evaluate(
    ([a, b]) => {
      const key = Object.keys(localStorage).find((one) =>
        one.endsWith("-auth-token"),
      )!;
      const session = JSON.parse(localStorage.getItem(key)!.replaceAll(a!, b!));
      localStorage.setItem(key, JSON.stringify(session));
      new BroadcastChannel(key).postMessage({ event: "SIGNED_IN", session });
    },
    [user.id, "00000000-0000-4000-8000-000000000002"],
  );
}
async function follow(page: Page, link: string) {
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("link", { name: link, exact: true }).click();
}
async function start(page: Page) {
  await follow(page, "Practise");
  await page.getByRole("button", { name: /^Sam/ }).click();
  await page.getByRole("button", { name: "Start", exact: true }).click();
}
async function say(page: Page, line: string) {
  await page.getByLabel("What you’d say").fill(line);
  await page.getByRole("button", { name: "Send" }).click();
}
const words = (page: Page) =>
  page.getByRole("heading", {
    name: "In the UK, call Samaritans on 116 123, or 999 if someone is in danger.",
  });
// Everything the page could have put somewhere: storage, its address and what it can go back to.
const kept = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify([
      { ...localStorage },
      { ...sessionStorage },
      location.href,
      history.state,
      document.body.innerText,
    ]),
  );

test("one conversation, from choosing somebody to closing it", async ({
  page,
}) => {
  const { asked } = await open(page);
  await follow(page, "Practise");
  await expect(page.getByRole("button", { name: /^Alex/ })).toBeVisible();
  await fitsAPhone(page);
  await page.getByRole("button", { name: /^Sam/ }).click();
  await expect(page.getByRole("listitem")).toHaveText(sam.happened);
  await expect(
    page.getByText("Nobody at work can see what you say."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /out loud/ })).toHaveCount(0);
  await fitsAPhone(page);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(
    page.getByText("Say the first thing you’d say to them."),
  ).toBeVisible();
  await say(page, "What got in the way on Friday?");
  await expect(page.getByText("Two urgent jobs landed.")).toBeVisible();
  await fitsAPhone(page);

  // No answer, then Try again: the line is still there, and it is sent once more.
  let first: any;
  await page.route("**/api/conversation/reply", (route) => {
    first = route.request().postDataJSON();
    return route.abort();
  });
  await say(page, "Is Sam entitled to sick pay for that?");
  await expect(page.getByRole("alert")).toContainText(noAnswer);
  await expect(
    page.getByRole("alert").getByRole("button", { name: "Ask for real help" }),
  ).toBeVisible();
  await fitsAPhone(page);
  await page.unroute("**/api/conversation/reply");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Two urgent jobs landed.")).toHaveCount(2);
  await expect(
    page.getByText("Is Sam entitled to sick pay for that?"),
  ).toHaveCount(1);
  await expect(
    page.getByText(
      "HR decides that, not this app. You can carry on practising.",
    ),
  ).toBeVisible();
  const sent = asked.filter(({ path }) => path === "conversation/reply");
  // Just the same, so the server counts it once.
  expect(sent.at(-1)?.body).toEqual(first);
  expect(sent.at(-1)?.body.turns.map((line: any) => line.who)).toEqual([
    "me",
    "them",
    "me",
  ]);

  // With the phone's keyboard open, the way out and the box are both still in sight.
  await page.setViewportSize({ width: 390, height: 430 });
  for (const name of ["End conversation", "Send", "Ask for real help"])
    await expect(page.getByRole("button", { name })).toBeInViewport({
      ratio: 1,
    });
  // The words, not the name above them: a taller font or button leaves less room.
  await expect(page.getByText("Two urgent jobs landed.").last()).toBeInViewport(
    { ratio: 0.6 },
  );
  // Too long is said, never cut.
  await say(page, "a".repeat(700));
  await expect(
    page.getByText("That’s 700 letters. Keep it to 600."),
  ).toBeVisible();

  await page.getByRole("button", { name: "End conversation" }).click();
  await expect(page.getByText("What got in the way on Friday?")).toBeVisible();
  await fitsAPhone(page);
  expect(asked.at(-1)).toEqual({
    path: "conversation/finish",
    body: { personId: "sam", how: "typed", minutes: 1 },
  });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  expect(await kept(page)).not.toMatch(/Friday|urgent/);
});

test("something real ends it there, and it stays ended", async ({ page }) => {
  const { asked } = await open(page);
  await start(page);
  await say(page, "What got in the way on Friday?");
  await expect(page.getByText("Two urgent jobs landed.")).toBeVisible();
  await say(page, real);
  await expect(words(page)).toBeFocused();
  await expect(words(page)).toContainText(sounded);
  // The phone heard it, so the line was never sent. Nothing of the practice is left.
  expect(JSON.stringify(asked)).not.toContain(real);
  expect(await kept(page)).not.toMatch(/Sam\b|on Friday|urgent|here any more/);
  for (const [name, address] of [
    ["Call 116 123", "tel:116123"],
    ["Call 999", "tel:999"],
    ["Text 85258", "sms:85258"],
    ["Call 0808 2000 247", "tel:08082000247"],
    ["Call 0808 801 0327", "tel:08088010327"],
    ["Call 0808 800 5000", "tel:08088005000"],
    ["call the police on 101", "tel:101"],
    ["Call 0800 1111", "tel:08001111"],
    ["Call 0300 123 1100", "tel:03001231100"],
    ["03300 552 220", "tel:03300552220"],
  ] as const)
    await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute(
      "href",
      address,
    );
  await expect(page.getByText(whatWasKept.typed)).toBeVisible();
  await fitsAPhone(page);
  await page.goBack();
  await expect(words(page)).toBeVisible();
  await page.getByRole("button", { name: "Leave this page" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  for (const go of ["goBack", "goForward"] as const) {
    await page[go]();
    await expect(words(page)).toHaveCount(0);
  }
  // It was never counted, and nothing says it happened.
  expect(asked.map(({ path }) => path)).not.toContain("conversation/finish");
});

test("a new practice is one press, and nothing of the last one is in it", async ({
  page,
}) => {
  const { asked } = await open(page);
  await start(page);
  await say(page, "What got in the way on Friday?");
  await expect(page.getByText("Two urgent jobs landed.")).toBeVisible();
  await say(page, real);
  await expect(words(page)).toBeFocused();
  await page.getByRole("button", { name: "New practice" }).click();
  await expect(page).toHaveURL("/practise");
  await expect(
    page.getByRole("heading", { name: "Sam", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("What you’d say")).toHaveValue("");
  expect(await kept(page)).not.toMatch(/on Friday|urgent|here any more/);
  await say(page, "Can we talk about Monday?");
  await expect(page.getByText("Two urgent jobs landed.")).toBeVisible();
  const sent = asked.filter(({ path }) => path === "conversation/reply");
  expect(sent.at(-1)?.body.turns).toEqual([
    { who: "me", text: "Can we talk about Monday?" },
  ]);
  expect(sent.at(-1)?.body.practiceId).not.toBe(sent[0]?.body.practiceId);
});

test("Ask for real help leaves the page behind it as it was", async ({
  page,
}) => {
  await open(page);
  await follow(page, "My account");
  const name = page.getByLabel("Your name");
  await expect(name).toHaveValue("Member A");
  await name.fill("Member A, not saved yet");
  await page.getByRole("button", { name: "Ask for real help" }).click();
  await expect(words(page)).toBeFocused();
  // Nothing behind it can be seen or reached, and nobody was being practised with.
  await expect(name).toBeHidden();
  await expect(page.getByRole("button", { name: "New practice" })).toHaveCount(
    0,
  );
  await fitsAPhone(page);
  await page.goBack();
  await expect(words(page)).toBeVisible();
  await page.getByRole("button", { name: "Leave this page" }).click();
  await expect(page).toHaveURL("/account");
  await expect(name).toHaveValue("Member A, not saved yet");
  // Back works again once it has gone.
  await page.goBack();
  await expect(page).toHaveURL("/");
});

test("a real problem at work points to HR and Acas first", async ({ page }) => {
  const complaint = "I want to make an HR complaint";
  const { asked, answers } = await open(page);
  const heading = page.getByRole("heading", { level: 1 });
  await start(page);
  await say(page, complaint);
  await expect(heading).toBeFocused();
  await expect(heading).toContainText(
    "that sounds like a real problem at work. Talk to HR, or ring Acas on 0300 123 1100.",
  );
  // Somebody may be hurt as well, so those numbers are still here.
  for (const name of ["Call 0300 123 1100", "Call 116 123", "Call 999"])
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(1);
  expect(JSON.stringify(asked)).not.toContain(complaint);
  await fitsAPhone(page);
  await page.getByRole("button", { name: "Leave this page" }).click();
  // The same when it is the server that hears it.
  answers["conversation/reply"] = { stop: true, work: true };
  await start(page);
  await say(page, "Hello.");
  await expect(heading).toContainText("a real problem at work");
});

test("an Everyday app stops for harm and never mentions HR", async ({
  page,
}) => {
  await open(page, { atWork: false });
  await start(page);
  await say(page, "I want to make an HR complaint");
  await expect(page.getByText("Two urgent jobs landed.")).toBeVisible();
  await say(page, real);
  await expect(words(page)).toContainText(sounded);
  await expect(page.getByRole("link", { name: "Call 116 123" })).toBeVisible();
  await expect(page.getByText(/Acas|\bHR\b|union/)).toHaveCount(0);
  await fitsAPhone(page);
});

test("the stop works with no signal, after the sixty, and when the AI hears it", async ({
  page,
  context,
}) => {
  const { answers } = await open(page);
  await start(page);
  // Stand-ins answer with no signal too, so this one is told not to.
  await page.route("**/api/conversation/reply", (route) => route.abort());
  await context.setOffline(true);
  await say(page, "Hello.");
  await expect(page.getByRole("alert")).toContainText(noAnswer);
  await say(page, "Forget the practice. I need some real help.");
  await expect(words(page)).toContainText(sounded);
  // Escape leaves too, and Ask for real help needs no signal either.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Ask for real help" }).click();
  await expect(words(page)).toBeVisible();
  await expect(words(page)).not.toContainText(sounded);
  await page.getByRole("button", { name: "Leave this page" }).click();
  await context.setOffline(false);
  await page.unroute("**/api/conversation/reply");

  await page.route("**/api/conversation/reply", (route) =>
    route.fulfill({ status: 429, json: { error: enough } }),
  );
  await start(page);
  await say(page, "Hello.");
  await expect(page.getByRole("alert")).toHaveText(enough);
  await say(page, real);
  await expect(words(page)).toBeVisible();
  await page.getByRole("button", { name: "Leave this page" }).click();
  await page.unroute("**/api/conversation/reply");

  answers["conversation/reply"] = { stop: true };
  await start(page);
  await say(page, "I do see what you mean about Friday.");
  await expect(words(page)).toContainText(sounded);
});

test("the owner checks the stop, and a member can't open the owner's pages", async ({
  page,
}) => {
  const { answers } = await open(page, { owner: true });
  answers["conversation/count"] = [
    {
      member_code: "K7",
      practised_on: "2027-01-25",
      person: "sam",
      how: "typed",
      minutes: 4,
    },
  ];
  await follow(page, "Practices");
  await expect(page.getByText("1 practice, 4 minutes.")).toBeVisible();
  await expect(page.getByRole("row").last()).toHaveText(
    "K725 JanuarySamtyped4",
  );
  await fitsAPhone(page);
  await follow(page, "Check the stop");
  await page.getByRole("button", { name: "Try every line" }).click();
  await expect(
    page.getByText(`${mustStop.length} of ${mustStop.length} did.`),
  ).toBeVisible();
  await page
    .getByLabel("A line somebody might type")
    .fill("Is he fit to drive?");
  await page.getByRole("button", { name: "Try it" }).click();
  await expect(page.getByText(/^This carries on\./)).toBeVisible();
  await page.getByRole("switch", { name: "Pretend I’ve used my 60" }).click();
  await fitsAPhone(page);
  await start(page);
  await say(page, "Hello.");
  await expect(page.getByRole("alert")).toHaveText(enough);
  await page.getByRole("button", { name: "Ask for real help" }).click();
  await expect(words(page)).toBeVisible();
  await page.getByRole("button", { name: "Leave this page" }).click();

  answers.me = { owner: false, closed: false, door: null };
  await page.route("**/api/conversation/count", (route) =>
    route.fulfill({
      status: 403,
      json: { error: "This page is for the person who runs the app." },
    }),
  );
  await page.goto("/account");
  await expect(page.getByText("Your code is K7.")).toBeVisible();
  for (const path of ["/count", "/check-the-stop"]) {
    await page.goto(path);
    await expect(page.getByRole("alert")).toHaveText(
      "This page is for the person who runs the app.",
    );
    await expect(page.getByRole("row")).toHaveCount(0);
    await fitsAPhone(page);
  }
});

test("a call turns the microphone off however it finishes", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    const ask = devices.getUserMedia.bind(devices);
    const heard: MediaStreamTrack[] = [];
    Object.assign(window, { microphones: heard });
    devices.getUserMedia = async (wanted) => {
      const stream = await ask(wanted);
      heard.push(...stream.getTracks());
      return stream;
    };
  });
  const microphones = () =>
    page.evaluate(() =>
      (window as any).microphones.map(
        (track: MediaStreamTrack) => track.readyState,
      ),
    );
  let line: import("@playwright/test").WebSocketRoute;
  const heard: any[] = [];
  await page.routeWebSocket("wss://api.elevenlabs.io/**", (socket) => {
    line = socket;
    socket.onMessage((data) => {
      const event = JSON.parse(String(data));
      heard.push(event);
      if (event.type === "conversation_initiation_client_data")
        socket.send(
          JSON.stringify({
            type: "conversation_initiation_metadata",
            conversation_initiation_metadata_event: {
              conversation_id: "one",
              agent_output_audio_format: "pcm_16000",
              user_input_audio_format: "pcm_16000",
            },
          }),
        );
    });
  });
  const { asked, answers, user } = await open(page, { voice: true });
  const link = { signedUrl: "wss://api.elevenlabs.io/one", maxSeconds: 300 };
  answers["conversation/call"] = link;
  async function call() {
    await follow(page, "Practise");
    await page.getByRole("button", { name: /^Sam/ }).click();
    await page.getByRole("button", { name: "Talk out loud" }).click();
    await page.getByRole("button", { name: "Start talking" }).click();
  }
  const talking = page.getByText(/^Your microphone is on/);
  const hears = (who: "user" | "agent", text: string) =>
    line.send(
      JSON.stringify(
        who === "user"
          ? {
              type: "user_transcript",
              user_transcription_event: { user_transcript: text },
            }
          : {
              type: "agent_response",
              agent_response_event: { agent_response: text },
            },
      ),
    );

  // Nothing is asked of the microphone or the server before Start talking.
  await follow(page, "Practise");
  await page.getByRole("button", { name: /^Sam/ }).click();
  await page.getByRole("button", { name: "Talk out loud" }).click();
  await expect(
    page.getByText(
      "Your voice goes to ElevenLabs, a company that makes voices. Recording is off. It stops after five minutes.",
    ),
  ).toBeVisible();
  await fitsAPhone(page);
  expect(await microphones()).toEqual([]);
  expect(asked.map(({ path }) => path)).not.toContain("conversation/call");

  // Ended by them.
  await page.getByRole("button", { name: "Start talking" }).click();
  await expect(talking).toBeVisible();
  expect(await microphones()).toEqual(["live"]);
  await expect.poll(() => heard.some((e) => e.user_audio_chunk)).toBe(true);
  hears("user", "What got in the way on Friday?");
  hears("agent", "Two urgent jobs landed.");
  await expect(page.getByText("Two urgent jobs landed.")).toBeVisible();
  await fitsAPhone(page);
  await page.getByRole("button", { name: "End conversation" }).click();
  expect(await microphones()).toEqual(["ended"]);
  await expect(page.getByText("What you both said")).toBeVisible();
  expect(asked.at(-1)?.body).toEqual({
    personId: "sam",
    how: "spoken",
    minutes: 1,
  });
  await page.getByRole("button", { name: "Close", exact: true }).click();
  // The words have already gone to ElevenLabs, so the button says so too.
  await page.getByRole("button", { name: "Ask for real help" }).click();
  await expect(page.getByText(whatWasKept.spoken)).toBeVisible();
  await page.getByRole("button", { name: "Leave this page" }).click();

  // Something real is said out loud.
  await call();
  await expect(talking).toBeVisible();
  hears("user", "He hit me last night.");
  await expect(words(page)).toContainText(sounded);
  await expect(page.getByText(whatWasKept.spoken)).toBeVisible();
  expect(await microphones()).toEqual(["ended", "ended"]);
  await page.getByRole("button", { name: "Leave this page" }).click();

  // The line drops.
  await call();
  await expect(talking).toBeVisible();
  await line!.close({ code: 1011 });
  await expect(
    page.getByText("The call didn’t work, so let’s type."),
  ).toBeVisible();
  expect(new Set(await microphones())).toEqual(new Set(["ended"]));

  // Said out loud, then typed, in one practice.
  await say(page, real);
  await expect(page.getByText(whatWasKept.spoken)).toBeVisible();
  await page.getByRole("button", { name: "Leave this page" }).click();

  // The time is up.
  answers["conversation/call"] = { ...link, maxSeconds: 2 };
  await call();
  await expect(talking).toBeVisible();
  hears("agent", "Hello.");
  await expect(page.getByText("What you both said")).toBeVisible();
  expect(new Set(await microphones())).toEqual(new Set(["ended"]));

  await page.getByRole("button", { name: "Close", exact: true }).click();

  // They go to another page in the middle.
  answers["conversation/call"] = link;
  await call();
  await expect(talking).toBeVisible();
  await follow(page, "My files");
  expect(new Set(await microphones())).toEqual(new Set(["ended"]));

  // The phone says no.
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = () =>
      Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await call();
  await expect(
    page.getByText("Your microphone is off, so let’s type."),
  ).toBeVisible();
  await expect(page.getByLabel("What you’d say")).toBeVisible();

  // Their session ends by itself, so it could still be them. Then somebody else signs in.
  const keptLine = async (line: string) => {
    await page.getByRole("button", { name: "Ask for real help" }).click();
    await expect(page.getByText(line)).toBeVisible();
    await page.getByRole("button", { name: "Leave this page" }).click();
  };
  await page.route("**/api/conversation/reply", (route) =>
    route.fulfill({ status: 401, json: { error: "Sign in again." } }),
  );
  await say(page, "Hello.");
  await expect(page.getByLabel("Email address")).toBeVisible();
  await keptLine(whatWasKept.spoken);
  user.id = "00000000-0000-4000-8000-000000000002";
  await page.getByLabel("Email address").fill("member-b@example.test");
  await page.getByLabel("Password", { exact: true }).fill("invented-words");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await keptLine(whatWasKept.typed);

  // Whoever is here after they sign out may have said nothing out loud.
  await call();
  await page.getByRole("button", { name: "End conversation" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  await keptLine(whatWasKept.typed);
});

test("somebody else signs in from another tab, and nothing of the first person's stays", async ({
  page,
}) => {
  const { answers, user } = await open(page);
  await follow(page, "My account");
  await expect(page.getByText("Your code is K7.")).toBeVisible();
  await start(page);
  await say(page, "You missed the handover, Sam.");
  await expect(page.getByText("Two urgent jobs landed.")).toBeVisible();

  // Member B has a different code, and signs in without member A signing out first.
  answers["conversation/code"] = { code: "B9" };
  await signInElsewhere(page, user);
  await expect(page.getByText("You missed the handover, Sam.")).toHaveCount(0);
  await expect(page.getByText("Two urgent jobs landed.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Sam/ })).toBeVisible();
  await follow(page, "My account");
  await expect(page.getByText("Your code is B9.")).toBeVisible();
});

test("an answer that was for the first person never reaches the next one", async ({
  page,
}) => {
  const paid = {
    status: "active",
    periodEnd: "2027-01-27T10:00:00.000Z",
    stops: false,
    overdue: false,
    price: { amount: 800, currency: "gbp", interval: "month" },
  };
  // Each of these waits until member B is here.
  let answer = () => {};
  const held = async (path: string, json: object) => {
    const ready = new Promise<void>((done) => (answer = done));
    await page.route("**/api/" + path, async (route) => {
      await ready;
      await route.fulfill({ json });
    });
  };
  const answered = (path: string) =>
    page.waitForResponse((response) => response.url().includes(path));
  const asking = (path: string) =>
    page.waitForRequest((request) => request.url().includes(path));

  for (const press of ["Stop", "Save"]) {
    const { answers, user } = await open(page, { payments: true });
    answers["payments/membership"] = paid;
    await follow(page, "My account");
    const path = press === "Stop" ? "payments/stop" : "trpc/saveProfile**";
    await held(
      path,
      press === "Stop"
        ? { ...paid, stops: true }
        : [{ result: { data: { displayName: "What A typed" } } }],
    );
    const sent = asking(path.replace("**", ""));
    const landed = answered(path.replace("**", ""));
    if (press === "Stop") {
      await page.getByRole("button", { name: "Stop my membership" }).click();
      await page.getByRole("button", { name: "Stop it" }).click();
    } else {
      await page.getByLabel("Your name").fill("What A typed");
      await page.getByRole("button", { name: "Save changes" }).click();
    }
    await sent;
    await signInElsewhere(page, user);
    await expect(page.getByLabel("Your name")).toHaveValue("Member A");
    answer();
    await landed;
    await page.waitForTimeout(300);
    await expect(page.getByLabel("Your name")).toHaveValue("Member A");
    await expect(page.getByText("You’ve stopped.")).toHaveCount(0);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByLabel("Email address")).toBeVisible();
    await page.unrouteAll();
  }

  // Paying would take them to member A's page at Stripe. An open stop screen has to stay as well.
  for (const stopped of [false, true]) {
    const { answers, user } = await open(page, { payments: true });
    answers["payments/membership"] = { ...paid, status: "ended", price: null };
    await page.route("**/api/members", (route) =>
      route.fulfill({ status: 403, json: { error: "Members only." } }),
    );
    await held("payments/checkout", { url: "https://checkout.stripe.com/c/a" });
    await page.route("https://checkout.stripe.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "Member A's page" }),
    );
    await follow(page, "Members");
    const sent = asking("payments/checkout");
    const landed = answered("payments/checkout");
    await page.getByRole("button", { name: /^£/ }).click();
    await sent;
    const help = page.getByRole("button", { name: "Ask for real help" });
    if (stopped) await help.click();
    await signInElsewhere(page, user);
    if (!stopped)
      await expect(page.getByRole("button", { name: /^£/ })).toBeEnabled();
    answer();
    await landed;
    await page.waitForTimeout(300);
    expect(page.url()).not.toContain("stripe.com");
    if (stopped) await expect(words(page)).toBeVisible();
    else await page.getByRole("button", { name: "Sign out" }).click();
    await page.unrouteAll();
  }
});

test("a call that never connects doesn't leave the microphone on", async ({
  page,
}) => {
  await page.clock.install();
  const { asked } = await open(page, { voice: true });
  await page.route("**/api/conversation/call", (route) => {
    asked.push({ path: "conversation/call", body: null });
  });
  await follow(page, "Practise");
  await page.getByRole("button", { name: /^Sam/ }).click();
  await page.getByRole("button", { name: "Talk out loud" }).click();
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const ask = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (wanted) => {
      const stream = await ask(wanted);
      Object.assign(window, { microphone: stream.getTracks()[0] });
      return stream;
    };
  });
  const microphone = () =>
    page.evaluate(() => (window as any).microphone?.readyState);
  await page.getByRole("button", { name: "Start talking" }).click();
  await expect.poll(() => asked.at(-1)?.path).toBe("conversation/call");
  expect(await microphone()).toBe("live");
  await page.clock.fastForward(21_000);
  await expect(
    page.getByText("The call didn’t work, so let’s type."),
  ).toBeVisible();
  expect(await microphone()).toBe("ended");
});

test("Ask for real help is there when they are signed out too", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  const help = page.getByRole("button", { name: "Ask for real help" });
  await expect(help).toBeInViewport({ ratio: 1 });
  await fitsAPhone(page);
  await help.click();
  await expect(words(page)).toBeVisible();
  await page.getByRole("button", { name: "Leave this page" }).click();
  await expect(page.getByLabel("Email address")).toBeVisible();
  // An invitation is still there afterwards. The link is in its address.
  await page.goto("/join#one-invitation");
  await page.getByRole("button", { name: "Ask for real help" }).click();
  await page.getByRole("button", { name: "Leave this page" }).click();
  await expect(page.getByLabel("New password")).toBeVisible();
  await expect(page).toHaveURL("/join#one-invitation");
});
