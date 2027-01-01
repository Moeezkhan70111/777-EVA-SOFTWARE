import React, { createContext, useCallback, useContext, useMemo, useState } from "react";

// WHY THIS SCREEN IS READ-ONLY, gathered for the badge beside the bell (owner, 23 Dec 2026: "the read only message bar
// is too annoying, it should be just a badge right next to the notification bell, and by hovering it shows the
// details, for every page"). Every ReadOnlyNotice on screen reports its sentence here under its own id and takes it
// back when it goes; the badge (components/layout/ReadOnlyBadge.tsx) shows each distinct sentence once.

interface ReadOnlyReporter {
  /** Puts this notice's sentence on the badge, or takes it off with null. */
  report: (id: string, reason: string | null) => void;
}

const ReporterContext = createContext<ReadOnlyReporter | null>(null);
const ReasonsContext = createContext<readonly string[]>([]);

const withReason = (current: ReadonlyMap<string, string>, id: string, reason: string | null): ReadonlyMap<string, string> => {
  if (reason === null) {
    if (!current.has(id)) return current;
    const next = new Map(current);
    next.delete(id);
    return next;
  }
  if (current.get(id) === reason) return current;
  return new Map(current).set(id, reason);
};

export const ReadOnlyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [entries, setEntries] = useState<ReadonlyMap<string, string>>(() => new Map());
  const report = useCallback((id: string, reason: string | null) => setEntries((current) => withReason(current, id, reason)), []);
  const reporter = useMemo(() => ({ report }), [report]);
  const reasons = useMemo(() => [...new Set(entries.values())], [entries]);
  return (
    <ReporterContext.Provider value={reporter}>
      <ReasonsContext.Provider value={reasons}>{children}</ReasonsContext.Provider>
    </ReporterContext.Provider>
  );
};

/** Where a notice reports its sentence; null outside the app (a screen tested on its own shows its own bar). */
export const useReadOnlyReporter = (): ReadOnlyReporter | null => useContext(ReporterContext);

/** Every distinct reason the screen is read-only now; empty where this computer may write all it shows. */
export const useReadOnlyReasons = (): readonly string[] => useContext(ReasonsContext);
