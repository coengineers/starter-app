import { hashOf, newLink } from "../domain/link";
export interface Person {
  id: string;
  email: string;
  status: "invited" | "ended" | "in";
}
// What stayed behind when somebody was removed, if anything did.
type Left = "records" | "account" | null;
export interface Link {
  id: string;
  email: string;
  userId: string | null;
}
export interface Claim extends Link {
  token: string;
  until: number;
}
// What the owner may do, as themselves. The database's own rules refuse anyone else.
export interface PeopleStore {
  isOwner(): Promise<boolean>;
  doorIsOpen(): Promise<boolean>;
  setDoor(open: boolean): Promise<void>;
  list(): Promise<Person[]>;
  saveLink(email: string, hash: string): Promise<void>;
  beginRemoval(id: string): Promise<Link | null>;
  markRemoved(id: string): Promise<void>;
}
// What needs the database secret key, because sign-ups are off.
export interface Accounts {
  // Reserves the link until the account is ready. An unanswered claim expires.
  claim(email: string, hash: string): Promise<Claim | null>;
  release(claim: Claim): Promise<void>;
  find(email: string): Promise<string | null>;
  // The account that this link made, if the app never heard back about it.
  madeBy(linkId: string): Promise<string | null>;
  create(linkId: string, email: string, password: string): Promise<string>;
  setPassword(userId: string, password: string): Promise<void>;
  joined(claim: Claim, userId: string): Promise<void>;
  // False if they are shut out but something they saved could not go.
  remove(userId: string): Promise<boolean>;
}
export function peopleService(
  store: PeopleStore,
  me: { id: string; email: string },
) {
  return {
    isOwner: () => store.isOwner(),
    doorIsOpen: () => store.doorIsOpen(),
    setDoor: (open: boolean) => store.setDoor(open),
    list: () => store.list(),
    // A second link takes the place of the first. For someone who is in, it sets a new password.
    async invite(email: string) {
      if (email === me.email.toLowerCase()) throw new Error("OWN_EMAIL");
      const link = newLink();
      await store.saveLink(email, await hashOf(link));
      return link;
    },
    // The account goes first, so nobody is off the list who can still sign in. Says what is left:
    // records that a table kept, or an account that was there before the link.
    async remove(id: string, accounts: Accounts): Promise<Left> {
      const link = await store.beginRemoval(id);
      if (!link) return null;
      // Using a link can reset an existing password. Only the account's own mark proves who made it.
      const userId = await accounts.madeBy(link.id);
      if (userId === me.id || link.userId === me.id)
        throw new Error("OWN_EMAIL");
      let left: Left = null;
      if (userId) left = (await accounts.remove(userId)) ? null : "records";
      else if (link.userId || (await accounts.find(link.email)))
        left = "account";
      await store.markRemoved(id);
      return left;
    },
  };
}
export async function join(
  accounts: Accounts,
  { link, email, password }: { link: string; email: string; password: string },
) {
  const claimed = await accounts.claim(email, await hashOf(link));
  if (!claimed) throw new Error("LINK_REFUSED");
  // Leave time for the account change and the final write. Each request times out after eight seconds.
  const known = claimed.userId ?? (await accounts.find(email));
  if (Date.now() + 16_000 >= claimed.until) throw new Error("LINK_REFUSED");
  try {
    if (known) await accounts.setPassword(known, password);
    await accounts.joined(
      claimed,
      known ?? (await accounts.create(claimed.id, email, password)),
    );
  } catch (error) {
    // A timeout may still mean the account was made. Keep the reservation until it expires.
    if (error instanceof Error && error.message === "PASSWORD_WEAK")
      await accounts.release(claimed);
    throw error;
  }
}
