import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import type { Session } from "@supabase/supabase-js";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
  notFound,
} from "@tanstack/react-router";
import { DoorContext, SessionContext, queryClient } from "./lib/session";
import { auth, choseToLeave, isAsleep } from "./lib/client";
import { config } from "./lib/config";
import { PracticeContext } from "./lib/practice";
import { NotFound } from "./ui/NotFound";
import { Shell } from "./ui/Shell";
import { StageStrip } from "./ui/StageStrip";
import { Asleep } from "./features/auth/Asleep";
import { CheckTheStop } from "./features/conversation/CheckTheStop";
import { Count } from "./features/conversation/Count";
import { Practise } from "./features/conversation/Practise";
import { AskForHelp, StopScreen } from "./features/conversation/Stop";
import { Overview } from "./features/overview/Overview";
import { Account } from "./features/account/Account";
import { Files } from "./features/files/Files";
import { Guide } from "./features/guide/Guide";
import { Join } from "./features/people/Join";
import { People } from "./features/people/People";
import { Members, membersSearch } from "./features/payments/Members";
const rootRoute = createRootRoute({
  component: Shell,
  notFoundComponent: NotFound,
});
// A part that isn't in this app yet has no page.
const needs = (on: boolean) => () => {
  if (!on) throw notFound();
};
const routeTree = rootRoute.addChildren([
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: Overview,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/account",
    component: Account,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/files",
    component: Files,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/members",
    validateSearch: membersSearch,
    component: Members,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/guide",
    component: Guide,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/people",
    component: People,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/practise",
    beforeLoad: needs(config.conversation),
    component: Practise,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/count",
    beforeLoad: needs(config.count),
    component: Count,
  }),
  createRoute({
    getParentRoute: () => rootRoute,
    path: "/check-the-stop",
    beforeLoad: needs(config.conversation),
    component: CheckTheStop,
  }),
]);
const router = createRouter({ routeTree });
// Somebody opening an invitation keeps its address, because the link is in it.
const goHome = () => {
  if (location.pathname !== "/join") router.history.replace("/");
};
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [ended, setEnded] = useState(false);
  const [asleep, setAsleep] = useState(false);
  const [stop, setStop] = useState<{
    sounded: boolean;
    spoken: boolean;
  } | null>(null);
  const spoken = useRef(false);
  const who = useRef<string>(undefined);
  const [pretendUsed, setPretendUsed] = useState(false);
  const checkAsleep = useCallback(async () => {
    const result = await isAsleep();
    setAsleep(result);
    return result;
  }, []);
  useEffect(() => {
    void checkAsleep();
    void auth.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = auth.auth.onAuthStateChange((event, next) => {
      if (!next) {
        queryClient.clear();
        setPretendUsed(false);
        // Sign out is at the bottom of the page, and Ask for real help is at the top of the next one.
        window.scrollTo(0, 0);
      }
      if (event === "SIGNED_OUT") setEnded(!choseToLeave());
      // Somebody new may have said nothing out loud. A session that ended by itself could still be
      // the same person, so that waits until somebody else signs in.
      const somebodyNew = next && next.user.id !== who.current;
      if (somebodyNew || (event === "SIGNED_OUT" && choseToLeave()))
        spoken.current = false;
      if (next) who.current = next.user.id;
      if (event === "SIGNED_IN") setEnded(false);
      setSession(next);
    });
    return () => data.subscription.unsubscribe();
  }, [checkAsleep]);
  const door = useMemo(() => ({ ended, checkAsleep }), [ended, checkAsleep]);
  const practice = useMemo(
    () => ({
      openStop: (sounded: boolean) =>
        setStop({ sounded, spoken: spoken.current }),
      spokeAloud: () => {
        spoken.current = true;
      },
      pretendUsed,
      setPretendUsed,
    }),
    [pretendUsed],
  );
  // The stop screen takes the place of the whole app, so the practice is gone from the page. Home is
  // made ready behind it, and Back has nothing to bring up again.
  useEffect(() => {
    if (!stop) return;
    goHome();
    void router.load();
  }, [stop]);
  const leaveStop = useCallback(() => {
    goHome();
    flushSync(() => setStop(null));
  }, []);
  if (stop) return <StopScreen {...stop} leave={leaveStop} />;
  const joining = location.pathname === "/join";
  return (
    <PracticeContext.Provider value={practice}>
      <StageStrip />
      {/* The pages outside the app have no bar of their own to put it in. */}
      {config.conversation && !loading && (asleep || joining || !session) && (
        <div className="help-bar">
          <AskForHelp />
        </div>
      )}
      {asleep ? (
        <Asleep retry={checkAsleep} />
      ) : loading ? (
        <p className="startup" role="status">
          Opening your app…
        </p>
      ) : joining ? (
        <Join />
      ) : (
        <SessionContext.Provider value={session}>
          <DoorContext.Provider value={door}>
            <QueryClientProvider client={queryClient}>
              <RouterProvider router={router} />
            </QueryClientProvider>
          </DoorContext.Provider>
        </SessionContext.Provider>
      )}
    </PracticeContext.Provider>
  );
}
