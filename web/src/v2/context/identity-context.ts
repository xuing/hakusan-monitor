import { createContext, useContext } from "react";

export interface IdentityValue {
  user: string;
  setUser: (next: string) => void;
}

export const IdentityContext = createContext<IdentityValue>({
  user: "",
  setUser: () => {},
});

export function useIdentity() {
  return useContext(IdentityContext);
}
