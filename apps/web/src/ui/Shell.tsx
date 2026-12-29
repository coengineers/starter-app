import { useState, useEffect, useContext, useRef } from "react";
import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import {
  Home,
  Folder,
  UserRound,
  CircleHelp,
  Users,
  MessageCircle,
  ListChecks,
  LifeBuoy,
  Layers,
  ArrowRight,
  Lock,
  Sparkles,
  ChevronRight,
  Menu,
  X,
  LogOut,
} from "lucide-react";
import { SessionContext } from "../lib/session";
import { signOut } from "../lib/client";
import { config } from "../lib/config";
import { useMe } from "../lib/me";
import { SignIn } from "../features/auth/SignIn";
import { AskForHelp } from "../features/conversation/Stop";
import { Shut } from "../features/people/Shut";
import { Notice } from "./primitives";
import { Brand } from "./Brand";
import { brand } from "../brand";
import { RoughIcon } from "./RoughIcon";
const nav = [
  { to: "/", text: brand.navHome, icon: Home },
  { to: "/practise", text: brand.navPractise, icon: MessageCircle },
  { to: "/members", text: brand.navMembers, icon: Lock },
  { to: "/files", text: brand.navFiles, icon: Folder },
  { to: "/account", text: brand.navAccount, icon: UserRound },
  { to: "/guide", text: brand.navGuide, icon: CircleHelp },
  { to: "/count", text: brand.navCount, icon: ListChecks },
  { to: "/check-the-stop", text: brand.navCheck, icon: LifeBuoy },
  { to: "/people", text: "People", icon: Users },
] as const;
function Navigation({ onGo }: { onGo?: () => void }) {
  const me = useMe();
  const owner = me.data?.owner === true;
  // Some pages are only for the person who runs the app. Only a live app with a door has people to
  // let in.
  const only: Record<string, boolean> = {
    "/practise": config.conversation,
    "/members": config.payments,
    "/count": config.count && owner,
    "/check-the-stop": config.conversation && owner,
    "/people": owner && me.data?.door !== null,
  };
  const shown = nav.filter(({ to }) => only[to] ?? true);
  return (
    <nav aria-label="Main navigation">
      {shown.map(({ to, text }) => (
        <Link
          key={to}
          to={to}
          className="nav-link"
          onClick={onGo}
          activeProps={{
            className: "nav-link active",
            "aria-current": "page",
          }}
          activeOptions={{ exact: true }}
        >
          <RoughIcon
            name={
              to === "/"
                ? "workshop"
                : to === "/members"
                  ? "lock"
                  : to === "/files"
                    ? "vault"
                    : to === "/account"
                      ? "community"
                      : to === "/people"
                        ? "lock"
                        : to === "/practise"
                          ? "mentor"
                          : to === "/count"
                            ? "graph"
                            : to === "/check-the-stop"
                              ? "flag"
                              : "question"
            }
            draw={false}
          />
          {text}
        </Link>
      ))}
    </nav>
  );
}
export function Shell() {
  const session = useContext(SessionContext);
  const me = useMe();
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobileDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = mobileDialog.current;
    if (mobileOpen && element) {
      element.showModal();
      return () => element.close();
    }
  }, [mobileOpen]);
  const [signoutError, setSignoutError] = useState("");
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    setMobileOpen(false);
    document.getElementById("main-content")?.focus();
  }, [pathname]);
  if (!session) return <SignIn />;
  if (me.isPending)
    return (
      <p className="startup" role="status">
        Opening your app…
      </p>
    );
  if (me.data?.closed) return <Shut />;
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <dialog
        id="mobile-navigation"
        ref={mobileDialog}
        aria-label="Workspace navigation"
        className="mobile-navigation"
        onCancel={() => setMobileOpen(false)}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          const elements = event.currentTarget.querySelectorAll<HTMLElement>(
            "a[href], button:not(:disabled)",
          );
          const first = elements[0],
            last = elements[elements.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
      >
        <div className="mobile-navigation-heading">
          <Brand compact />
          <button
            className="icon-button"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <X size={20} />
          </button>
        </div>
        <Navigation onGo={() => setMobileOpen(false)} />
      </dialog>
      <aside aria-label="Workspace" className="sidebar">
        <Link to="/" className="brand">
          <Brand />
        </Link>
        <div className="workspace-label">{brand.workspaceLabel}</div>
        <Navigation />
        <div className="sidebar-bottom">
          <div className="foundation-note">
            <span className="tiny-icon">
              <Sparkles size={18} />
            </span>
            <strong>{brand.sidebarHeading}</strong>
            <p>{brand.sidebarDescription}</p>
            <Link to="/guide">
              {brand.sidebarLink} <ArrowRight size={15} />
            </Link>
          </div>
          <div className="sidebar-footer">
            <span>
              {brand.footer}
              <small>{brand.sidebarEdition}</small>
            </span>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-toggle"
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label={mobileOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={mobileOpen}
              aria-controls="mobile-navigation"
            >
              <Menu size={20} />
            </button>
            <span>{brand.topBarLabel}</span>
            <ChevronRight size={14} />
            <strong>
              {nav.find((n) => n.to === pathname)?.text ?? "Page"}
            </strong>
          </div>
          <div className="topbar-actions">
            {config.conversation && <AskForHelp />}
            <Link to="/account" className="avatar" aria-label="Open my account">
              <UserRound size={19} />
            </Link>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          <Outlet />
          {signoutError && <Notice error>{signoutError}</Notice>}
        </main>
        <footer className="main-footer">
          <span>{brand.mainFooter}</span>
          <button
            className="text-button"
            onClick={() =>
              void signOut().then((error) => {
                if (error)
                  setSignoutError("Could not sign out. Please try again.");
              })
            }
          >
            <LogOut size={15} /> Sign out
          </button>
        </footer>
      </div>
    </div>
  );
}
