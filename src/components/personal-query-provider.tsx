"use client";

import { QueryCache, QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { notifyPersonalChange, subscribePersonalChanges } from "@/lib/personal-changes";
import type { PersonalContext } from "@/lib/personal-context";
import { applyInvitationResponse, contextQuery, personalKeys, PersonalSessionError, seedPersonalContext } from "@/lib/personal-queries";

const AccountContext = createContext<string | null | undefined>(undefined);
export const usePersonalAccount = () => useContext(AccountContext);

/** The overview supplies a snapshot. Other views load it only when the team panel opens. */
export function usePersonalContext(accountId: string, snapshot?: PersonalContext) {
  const client = useQueryClient();
  const query = useQuery({
    ...contextQuery(accountId),
    enabled: !snapshot,
    initialData: snapshot,
    initialDataUpdatedAt: snapshot && Date.parse(snapshot.referenceTime),
  });
  useEffect(() => {
    if (snapshot) seedPersonalContext(client, snapshot);
  }, [client, snapshot]);
  return query;
}

// Successful server actions redirect with a confirmation. This also covers soft navigations.
function ContextChanges() {
  const pathname = usePathname();
  const params = useSearchParams();
  useEffect(() => {
    if (!pathname || !params) return;
    const clubAction = /^\/o\/[^/]+\/(admin\/(roles|sections)|s\/[^/]+\/admin\/teams|t\/[^/]+(\/members)?)$/;
    if (!clubAction.test(pathname) && !/^\/(profile|system\/(organizations\/[^/]+|administrators))$/.test(pathname)) return;
    if (["joined", "adminJoined", "created", "saved", "deleted", "leaderSaved", "invited", "adminMessage"].some(key => params.has(key))) {
      notifyPersonalChange("context");
    }
  }, [pathname, params]);
  return null;
}

function PersonalSession({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const pathname = usePathname();
  const [accountId, setAccountId] = useState<string | null>();
  const currentId = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (!isSupabaseConfigured()) return;
    const { auth } = createClient();
    let active = true;
    function updateAccount(nextId: string | null) {
      if (!active) return;
      if (currentId.current === nextId) return;
      client.removeQueries({ predicate: query =>
        query.queryKey[0] === "personal" && query.queryKey[1] !== nextId });
      currentId.current = nextId;
      setAccountId(nextId);
    }
    // A server action can update session cookies without a browser sign-in event.
    // Resubscribing on navigation reads those cookies in INITIAL_SESSION.
    const { data: { subscription } } = auth.onAuthStateChange((_event, session) => {
      updateAccount(session?.user.id ?? null);
    });
    function checkSession() {
      if (document.visibilityState !== "visible") return;
      void auth.getSession().then(({ data }) => updateAccount(data.session?.user.id ?? null));
    }
    document.addEventListener("visibilitychange", checkSession);
    return () => {
      active = false;
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", checkSession);
    };
  }, [client, pathname]);

  useEffect(() => subscribePersonalChanges(change => {
    if (change === "context") {
      void client.invalidateQueries({ queryKey: ["personal"] });
    } else if (accountId && change === "activities") {
      void client.invalidateQueries({ queryKey: personalKeys.activities(accountId) });
    } else if (accountId && typeof change === "object") {
      applyInvitationResponse(client, accountId, change.invitationId, change.response);
    }
  }), [accountId, client]);

  return <AccountContext.Provider value={accountId}>
    <Suspense fallback={null}><ContextChanges /></Suspense>
    {children}
  </AccountContext.Provider>;
}

function createPersonalQueryClient() {
  const cache = new QueryCache({
    onError: error => {
      if (error instanceof PersonalSessionError) {
        cache.clear();
        window.location.reload();
      }
    },
  });
  return new QueryClient({
    defaultOptions: { queries: { retry: false, networkMode: "always", refetchOnReconnect: true } },
    queryCache: cache,
  });
}

export function PersonalQueryProvider({ children }: { children: ReactNode }) {
  // Created per React tree, never shared between server requests or persisted to disk.
  const [client] = useState(createPersonalQueryClient);
  return <QueryClientProvider client={client}>
    <PersonalSession>{children}</PersonalSession>
  </QueryClientProvider>;
}
