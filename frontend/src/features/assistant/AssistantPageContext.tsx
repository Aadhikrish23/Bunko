import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

interface AssistantPage {
  /** The book whose page (or reader) the reader is on, so "this book" means something to the Assistant. */
  pageBookId: string | undefined;
  /** The chapter open in the reader, so "this chapter" does too. */
  pageChapterId: string | undefined;
  setPage: (page: { bookId: string | undefined; chapterId?: string | undefined }) => void;
}

const AssistantPageContext = createContext<AssistantPage>({ pageBookId: undefined, pageChapterId: undefined, setPage: () => undefined });

export function AssistantPageProvider({ children }: { children: ReactNode }) {
  const [page, setPageState] = useState<{ bookId: string | undefined; chapterId: string | undefined }>({ bookId: undefined, chapterId: undefined });
  const setPage = useCallback((next: { bookId: string | undefined; chapterId?: string | undefined }) => {
    setPageState((current) =>
      current.bookId === next.bookId && current.chapterId === next.chapterId ? current : { bookId: next.bookId, chapterId: next.chapterId },
    );
  }, []);
  const value = useMemo(() => ({ pageBookId: page.bookId, pageChapterId: page.chapterId, setPage }), [page, setPage]);
  return <AssistantPageContext.Provider value={value}>{children}</AssistantPageContext.Provider>;
}

export function useAssistantPage(): AssistantPage {
  return useContext(AssistantPageContext);
}

/** A page about one book (its detail page, its reader) says so while it is on screen. */
export function useAssistantPageBook(workId: string | undefined, chapterId?: string | undefined) {
  const { setPage } = useAssistantPage();
  useEffect(() => {
    if (!workId) return undefined;
    setPage({ bookId: workId, chapterId });
    return () => setPage({ bookId: undefined, chapterId: undefined });
  }, [workId, chapterId, setPage]);
}
