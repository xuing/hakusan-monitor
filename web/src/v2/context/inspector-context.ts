import { createContext, useContext } from "react";

export type InspectorTarget =
  | { kind: "pool"; poolId: string; tab?: "live" | "builder"; partition?: string }
  | { kind: "user"; user: string }
  | null;

export interface InspectorValue {
  target: InspectorTarget;
  openPool: (poolId: string, opts?: { tab?: "live" | "builder"; partition?: string }) => void;
  openUser: (user: string) => void;
  close: () => void;
}

export const InspectorContext = createContext<InspectorValue>({
  target: null,
  openPool: () => {},
  openUser: () => {},
  close: () => {},
});

export function useInspector() {
  return useContext(InspectorContext);
}
