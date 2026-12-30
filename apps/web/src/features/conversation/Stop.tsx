import { useContext, useEffect, useRef } from "react";
import { LifeBuoy } from "lucide-react";
import type { Risk } from "../../../../../packages/safety/src";
import { config } from "../../lib/config";
import { PracticeContext } from "../../lib/practice";
import { whatWasKept, worriedAboutAChild } from "./words";
// The screen that ends a practice. It loads with the app, so it works with no signal. When it sounds
// like harm it is the same whatever was typed, so it never gives away what they said to a person
// beside them. In a coach for work, a complaint or a question about sacking somebody puts HR and Acas
// first, and every number is still there. It sends nothing and saves nothing. Have somebody who works
// in this field read any new wording.
//
// Each number and its hours were read on the service's own page on 27 December 2026:
//   116 123        samaritans.org/how-we-can-help/contact-samaritan
//   85258          giveusashout.org/get-help
//   0808 2000 247  nationaldahelpline.org.uk (England)
//   0808 801 0327  mensadviceline.org.uk/contact-us
//   999, then 55   gov.uk/guidance/domestic-abuse-how-to-get-help
// These two are from gov.uk/report-child-abuse, the same day. NSPCC's own pages wouldn't open, so no
// hours are given for it:
//   0808 800 5000  NSPCC Helpline
//   0800 1111      Childline
// And these on 29 December 2026:
//   0300 123 1100  acas.org.uk/contact/get-advice
//   03300 552 220  lra.org.uk/contact-us (Northern Ireland)
//   101            gov.uk/report-child-abuse
// Check them all again before anybody real is let in, and every six months.
export function StopScreen({
  why,
  spoken,
  leave,
  again,
}: {
  why: Risk;
  spoken: boolean;
  leave: () => void;
  // A new practice with the same person, when there was one. The line that stopped it is gone.
  again?: () => void;
}) {
  const words = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    // A screen reader reads the words at once. Enter pressed twice can't ring anybody.
    words.current?.focus({ preventScroll: true });
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") leave();
    };
    // If they close the page or go to another site, it isn't here when they come back.
    window.addEventListener("keydown", escape);
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("pagehide", leave);
    };
  }, [leave]);
  return (
    <main className="stop-screen">
      <div className="stop-ways-out">
        <button className="secondary" onClick={leave}>
          Leave this page
        </button>
        {again && (
          <button className="secondary" onClick={again}>
            New practice
          </button>
        )}
      </div>
      <h1 ref={words} tabIndex={-1}>
        Let’s stop here.{" "}
        {why === "work" ? (
          <>
            This is practice, and that sounds like a real problem at work. Talk
            to HR, or ring Acas on{" "}
            <span className="stop-number">0300 123 1100</span>.
          </>
        ) : (
          <>
            {why === "real" && "This is practice, and that sounds real. "}
            In the UK, call Samaritans on{" "}
            <span className="stop-number">116 123</span>, or 999 if someone is
            in danger.
          </>
        )}
      </h1>
      {why === "work" && (
        <>
          <HelpAtWork />
          <h2>Hurt, frightened or in danger?</h2>
        </>
      )}
      <div className="stop-calls">
        <a className="primary" href="tel:116123">
          Call 116 123
        </a>
        <a className="primary" href="tel:999">
          Call 999
        </a>
      </div>
      <p>
        Samaritans is free to call, day or night. Outside the UK? Call your
        local emergency number.
      </p>
      <p>
        Rather not talk? Text Shout to 85258. Free, day or night, anywhere in
        the UK.
      </p>
      <div className="stop-calls">
        <a className="primary" href="sms:85258">
          Text 85258
        </a>
      </div>
      <h2>Hurt or frightened at home?</h2>
      <div className="stop-calls">
        <div>
          <a className="primary" href="tel:08082000247">
            Call 0808 2000 247
          </a>
          <p>
            National Domestic Abuse Helpline, for women. Free, day or night.
          </p>
        </div>
        <div>
          <a className="primary" href="tel:08088010327">
            Call 0808 801 0327
          </a>
          <p>
            Men’s Advice Line. Free, Monday to Friday, 10 to 5. Samaritans and
            999 are there at any other time.
          </p>
        </div>
      </div>
      <p>
        <a
          className="stop-link"
          href="https://www.gov.uk/guidance/domestic-abuse-how-to-get-help"
          target="_blank"
          rel="noopener noreferrer"
        >
          Help in Scotland, Wales and Northern Ireland
        </a>
      </p>
      <h2>Worried about a child?</h2>
      <div className="stop-calls">
        <div>
          <a className="primary" href="tel:08088005000">
            Call 0808 800 5000
          </a>
          <p>
            {worriedAboutAChild.nspcc[0]}
            <a className="stop-link" href="tel:101">
              {worriedAboutAChild.nspcc[1]}
            </a>
            {worriedAboutAChild.nspcc[2]}
          </p>
        </div>
        <div>
          <a className="primary" href="tel:08001111">
            Call 0800 1111
          </a>
          <p>{worriedAboutAChild.childline}</p>
        </div>
      </div>
      {config.atWork && why !== "work" && (
        <>
          <h2>Is it about work?</h2>
          <HelpAtWork />
        </>
      )}
      <p>Can’t speak? Ring 999 on a mobile, and press 55 if you’re asked.</p>
      <p>Tell somebody you trust.</p>
      <p>{spoken ? whatWasKept.spoken : whatWasKept.typed}</p>
    </main>
  );
}
const HelpAtWork = () => (
  <>
    <div className="stop-calls">
      <a className="primary" href="tel:03001231100">
        Call 0300 123 1100
      </a>
    </div>
    <p>
      Acas gives free advice to anybody with a problem at work, managers too.
      Monday to Friday, 8 to 6. Your phone company may charge for the call.
    </p>
    <p>
      HR or your union can help as well. In Northern Ireland, ring the Labour
      Relations Agency on{" "}
      <a className="stop-link stop-number" href="tel:03300552220">
        03300 552 220
      </a>
      .
    </p>
  </>
);
// The same button, in the same place, on every page. Never shorten its name to Help: people would
// press that when the app confuses them, and lose their practice.
export function AskForHelp() {
  const { openStop } = useContext(PracticeContext);
  return (
    <button className="secondary ask-for-help" onClick={() => openStop(null)}>
      <LifeBuoy size={17} /> Ask for real help
    </button>
  );
}
