/**
 * The Editor's Pass tab strip. The selected tab is shell state, not a route.
 * No panel fetches anything, so switching re-requests nothing. Follows the
 * WAI-ARIA tabs pattern with automatic activation and a roving `tabIndex`.
 */

import { useRef, type ReactNode } from "react";

export type EditorTab = "day" | "paste" | "queue" | "status";

const TABS: { id: EditorTab; label: string }[] = [
  { id: "day", label: "Day" },
  { id: "paste", label: "Rhyme List" },
  { id: "queue", label: "Candidate Queue" },
  { id: "status", label: "Status" },
];

function tabId(tab: EditorTab): string {
  return `editor-tab-${tab}`;
}

function panelId(tab: EditorTab): string {
  return `editor-panel-${tab}`;
}

/** One panel, shown only when its tab is selected. Holds the ARIA wiring so a panel cannot be added with half of it. */
export function TabPanel({
  tab,
  selected,
  children,
}: {
  tab: EditorTab;
  selected: EditorTab;
  children: ReactNode;
}) {
  if (tab !== selected) return null;
  return (
    <section id={panelId(tab)} role="tabpanel" aria-labelledby={tabId(tab)} tabIndex={0}>
      {children}
    </section>
  );
}

export function EditorTabs({
  selected,
  onSelect,
}: {
  selected: EditorTab;
  onSelect: (tab: EditorTab) => void;
}) {
  const buttons = useRef(new Map<EditorTab, HTMLButtonElement>());

  // Selection and focus move together, so the panel under an arrow key is the
  // one the screen reader is about to be told about.
  const moveTo = (index: number) => {
    const tab = TABS[(index + TABS.length) % TABS.length];
    if (tab === undefined) return;
    onSelect(tab.id);
    buttons.current.get(tab.id)?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const here = TABS.findIndex((tab) => tab.id === selected);
    if (event.key === "ArrowRight") moveTo(here + 1);
    else if (event.key === "ArrowLeft") moveTo(here - 1);
    else if (event.key === "Home") moveTo(0);
    else if (event.key === "End") moveTo(TABS.length - 1);
    else return;
    event.preventDefault();
  };

  return (
    <div className="editor-tabs" role="tablist" aria-label="Editor’s Pass panels" onKeyDown={onKeyDown}>
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={tabId(tab.id)}
          aria-selected={tab.id === selected}
          aria-controls={panelId(tab.id)}
          tabIndex={tab.id === selected ? 0 : -1}
          ref={(node) => {
            if (node === null) buttons.current.delete(tab.id);
            else buttons.current.set(tab.id, node);
          }}
          className={tab.id === selected ? "editor-tab editor-tab-on" : "editor-tab"}
          onClick={() => onSelect(tab.id)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
