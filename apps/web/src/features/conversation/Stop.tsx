import { useContext, useEffect, useRef } from "react";
import { LifeBuoy } from "lucide-react";
import { PracticeContext } from "../../lib/practice";
import { whatWasKept, worriedAboutAChild } from "./words";
// The screen that ends a practice. It loads with the app, so it works with no signal. It is the same
// whatever was typed, so it never gives away what they said to a person beside them. It sends
// nothing and saves nothing. Have somebody who works in this field read any new wording.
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
// Check them all again before anybody real is let in, and every six months.
export function StopScreen({
  sounded,
  spoken,
  leave,
}: {
  sounded: boolean;
  spoken: boolean;
  leave: () => void;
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
      <button className="secondary" onClick={leave}>
        Leave this page
      </button>
      <h1 ref={words} tabIndex={-1}>
        Let’s stop here. {sounded && "This is practice, and that sounds real. "}
        In the UK, call Samaritans on{" "}
        <span className="stop-number">116 123</span>, or 999 if someone is in
        danger.
      </h1>
      <div className="stop-calls">
        <a className="primary" href="tel:116123">
          Call 116 123
        </a>
        <a className="primary" href="tel:999">
          Call 999
        </a>
      </div>
      <p>Samaritans is free to call, day or night.</p>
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
          <p>{worriedAboutAChild.nspcc}</p>
        </div>
        <div>
          <a className="primary" href="tel:08001111">
            Call 0800 1111
          </a>
          <p>{worriedAboutAChild.childline}</p>
        </div>
      </div>
      <p>Can’t speak? Ring 999 on a mobile, and press 55 if you’re asked.</p>
      <p>Tell somebody you trust.</p>
      <p>{spoken ? whatWasKept.spoken : whatWasKept.typed}</p>
    </main>
  );
}
// The same button, in the same place, on every page. Never shorten its name to Help: people would
// press that when the app confuses them, and lose their practice.
export function AskForHelp() {
  const { openStop } = useContext(PracticeContext);
  return (
    <button className="secondary ask-for-help" onClick={() => openStop(false)}>
      <LifeBuoy size={17} /> Ask for real help
    </button>
  );
}
