import { useCallback, useState, type ReactNode } from "react";
import { InspectorContext, type InspectorTarget } from "./inspector-context";

export function InspectorProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<InspectorTarget>(null);

  const openPool = useCallback((poolId: string, opts?: { tab?: "live" | "builder"; partition?: string }) => {
    setTarget({ kind: "pool", poolId, tab: opts?.tab, partition: opts?.partition });
  }, []);

  const openUser = useCallback((user: string) => {
    setTarget({ kind: "user", user });
  }, []);

  const close = useCallback(() => setTarget(null), []);

  return (
    <InspectorContext.Provider value={{ target, openPool, openUser, close }}>
      {children}
    </InspectorContext.Provider>
  );
}
