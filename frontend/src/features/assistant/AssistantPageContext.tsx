import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

interface AssistantPage {
  /** The book whose page (or reader) the reader is on, so "this book" means something to the Assistant. */
  pageBookId: string | undefined;
  setPageBookId: (workId: string | undefined) => void;
}

const AssistantPageContext = createContext<AssistantPage>({ pageBookId: undefined, setPageBookId: () => undefined });

export function AssistantPageProvider({ children }: { children: ReactNode }) {
  const [pageBookId, setPageBookId] = useState<string | undefined>(undefined);
  const value = useMemo(() => ({ pageBookId, setPageBookId }), [pageBookId]);
  return <AssistantPageContext.Provider value={value}>{children}</AssistantPageContext.Provider>;
}

export function useAssistantPage(): AssistantPage {
  return useContext(AssistantPageContext);
}

/** A page about one book (its detail page, its reader) says so while it is on screen. */
export function useAssistantPageBook(workId: string | undefined) {
  const { setPageBookId } = useAssistantPage();
  useEffect(() => {
    if (!workId) return undefined;
    setPageBookId(workId);
    return () => setPageBookId(undefined);
  }, [workId, setPageBookId]);
}
