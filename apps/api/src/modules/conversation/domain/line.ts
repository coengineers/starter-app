// Tells a line that is tried again from a new one. The practice's number is random, comes from the
// page and is never kept, so nobody can work back from the mark to the words.
export async function markOf(
  practiceId: string,
  personId: string,
  turns: { who: string; text: string }[],
): Promise<string> {
  const said = turns.map(({ who, text }) => [who, text]);
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify([practiceId, personId, said])),
  );
  return [...new Uint8Array(hash)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
