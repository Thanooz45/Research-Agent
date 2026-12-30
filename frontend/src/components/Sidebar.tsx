import { useMemo, useState } from "react";
import {
  FolderKanban,
  LogOut,
  MessageSquare,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from "lucide-react";
import type { AuthUser, Thread } from "../types/contracts";

type SidebarProps = {
  open: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleCollapse: () => void;
  threads: Thread[];
  activeThread: string;
  onNewThread: () => void;
  onSelectThread: (id: string) => void;
  onRenameThread: (thread: Thread) => void;
  onDeleteThread: (thread: Thread) => void;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
  user: AuthUser | null;
  onLogout: () => void;
  activeCorpusName?: string;
};

function groupLabel(iso?: string): string {
  if (!iso) return "Older";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Older";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / 86_400_000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays <= 7) return "Previous 7 days";
  return "Older";
}

export function Sidebar({
  open,
  mobileOpen,
  onCloseMobile,
  onToggleCollapse,
  threads,
  activeThread,
  onNewThread,
  onSelectThread,
  onRenameThread,
  onDeleteThread,
  onOpenLibrary,
  onOpenSettings,
  user,
  onLogout,
  activeCorpusName,
}: SidebarProps) {
  const [search, setSearch] = useState("");

  const grouped = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q ? threads.filter((t) => (t.title || "").toLowerCase().includes(q)) : threads;
    const order = ["Today", "Yesterday", "Previous 7 days", "Older"];
    const buckets: Record<string, Thread[]> = {
      Today: [],
      Yesterday: [],
      "Previous 7 days": [],
      Older: [],
    };
    filtered.forEach((t) => {
      const label = groupLabel(t.updated_at);
      buckets[label].push(t);
    });
    return order.filter((k) => buckets[k].length > 0).map((label) => ({ label, items: buckets[label] }));
  }, [threads, search]);

  return (
    <>
      {mobileOpen && <div className="sidebar-backdrop" onClick={onCloseMobile} aria-hidden="true" />}
      <aside
        className={`app-sidebar ${open ? "is-open" : "is-collapsed"} ${mobileOpen ? "mobile-open" : ""}`}
        aria-label="Conversations and navigation"
      >
        <div className="sidebar-top">
          <div className="sidebar-brand">
            <span className="brand-badge">V</span>
            <span className="brand-name">VerifyLens</span>
          </div>
          <div className="sidebar-top-actions">
            <button
              type="button"
              className="icon-btn mobile-only"
              onClick={onCloseMobile}
              aria-label="Close sidebar"
            >
              <X size={18} />
            </button>
            <button
              type="button"
              className="icon-btn desktop-only"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <PanelLeftClose size={18} />
            </button>
          </div>
        </div>

        <button
          type="button"
          className="new-chat-btn"
          onClick={() => {
            onNewThread();
            onCloseMobile();
          }}
        >
          <Plus size={18} />
          <span>New chat</span>
        </button>

        <div className="sidebar-search">
          <Search size={15} />
          <input
            type="search"
            aria-label="Search chats"
            placeholder="Search chats…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <nav className="sidebar-nav" aria-label="Chat history">
          {grouped.map((group) => (
            <div key={group.label} className="thread-group">
              <div className="thread-group-label">{group.label}</div>
              {group.items.map((item) => (
                <div
                  key={item.thread_id}
                  className={`thread-row ${activeThread === item.thread_id ? "selected" : ""}`}
                >
                  <button
                    type="button"
                    className="thread-select-btn"
                    onClick={() => {
                      onSelectThread(item.thread_id);
                      onCloseMobile();
                    }}
                    title={item.title || "Untitled chat"}
                  >
                    <MessageSquare size={15} />
                    <span>{item.title || "Untitled chat"}</span>
                  </button>
                  <div className="thread-row-actions">
                    <button
                      type="button"
                      className="thread-action-btn"
                      aria-label={`Rename ${item.title || "chat"}`}
                      title="Rename"
                      onClick={() => onRenameThread(item)}
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      type="button"
                      className="thread-action-btn danger"
                      aria-label={`Delete ${item.title || "chat"}`}
                      title="Delete"
                      onClick={() => onDeleteThread(item)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ))}
          {grouped.length === 0 && (
            <p className="sidebar-empty">
              {search ? "No matching chats." : "Your conversations will appear here."}
            </p>
          )}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-menu-btn"
            onClick={() => {
              onOpenLibrary();
              onCloseMobile();
            }}
          >
            <FolderKanban size={17} />
            <span>Library{activeCorpusName ? ` · ${activeCorpusName}` : ""}</span>
          </button>

          <button
            type="button"
            className="sidebar-menu-btn"
            onClick={() => {
              onOpenSettings();
              onCloseMobile();
            }}
          >
            <Settings size={17} />
            <span>Settings</span>
          </button>

          {user && (
            <div className="sidebar-user">
              <div className="user-avatar">{(user.name || user.email || "U")[0].toUpperCase()}</div>
              <div className="user-meta">
                <strong>{user.name || "Workspace"}</strong>
                <span>{user.email || "API key session"}</span>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={onLogout}
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut size={16} />
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
