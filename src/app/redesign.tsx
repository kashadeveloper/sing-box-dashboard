import { createContext, useContext, useEffect, type ReactNode } from "react";

export type RedesignMode = "compact" | "wide";

const RedesignModeContext = createContext<RedesignMode>("compact");

export function redesignModeFor(desktop: boolean, isMobile: boolean): RedesignMode {
  return desktop || isMobile ? "compact" : "wide";
}

export function useRedesignMode(): RedesignMode {
  return useContext(RedesignModeContext);
}

export function RedesignModeProvider(props: { mode: RedesignMode; children: ReactNode }) {
  return (
    <RedesignModeContext.Provider value={props.mode}>{props.children}</RedesignModeContext.Provider>
  );
}

export function useRedesignDocument(mode: RedesignMode) {
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.dataset.redesign;
    root.dataset.redesign = mode;
    return () => {
      if (previous === undefined) {
        delete root.dataset.redesign;
      } else {
        root.dataset.redesign = previous;
      }
    };
  }, [mode]);
}
