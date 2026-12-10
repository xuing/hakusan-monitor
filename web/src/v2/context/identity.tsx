import { useState, type ReactNode } from "react";
import { IdentityContext } from "./identity-context";

const USER_KEY = "hm.sshUser";

const cleanUser = (text: string) => text.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 32);

function readStoredUser(): string {
  try {
    return cleanUser(localStorage.getItem(USER_KEY) ?? "");
  } catch {
    return "";
  }
}

export function IdentityProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<string>(readStoredUser);

  const setUser = (next: string) => {
    const cleaned = cleanUser(next);
    setUserState(cleaned);
    try {
      if (cleaned) localStorage.setItem(USER_KEY, cleaned);
      else localStorage.removeItem(USER_KEY);
    } catch {
      /* private mode / blocked storage */
    }
  };

  return (
    <IdentityContext.Provider value={{ user, setUser }}>
      {children}
    </IdentityContext.Provider>
  );
}
