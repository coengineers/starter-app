// The line across the top of every copy that is not live.
export function stageLine(stage: string, change: string | null): string | null {
  if (change) {
    // GitHub calls an undo "revert-12-week-15". That isn't Week 15's change.
    const week = change.startsWith("revert-")
      ? undefined
      : /(?:^|[/-])week-(\d{1,2})(?=$|[/-])/.exec(change)?.[1];
    return (
      (week ? `Week ${Number(week)} change` : "A change") +
      ". Not on your main address yet."
    );
  }
  if (stage === "practice") return "Practice copy. Invented people only.";
  if (stage === "staging") return "Private test copy. Invented people only.";
  return null;
}
