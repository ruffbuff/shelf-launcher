import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useI18n } from "../lib/i18n";

export type Tab = "home" | "library" | "stats";
export const TABS: Tab[] = ["home", "library", "stats"];

interface Props {
  tab: Tab;
  setTab: (t: Tab) => void;
  userName?: string;
  avatar?: string;
  totalHours: number;
  onSettings: () => void;
}

export function TopBar({ tab, setTab, userName, avatar, totalHours, onSettings }: Props) {
  const { t, locale } = useI18n();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(id);
  }, []);
  const win = getCurrentWindow();

  return (
    <header className="topbar" data-tauri-drag-region>
      <nav className="tabs" data-tauri-drag-region>
        <span className="brand" data-tauri-drag-region>Shelf</span>
        {TABS.map((id) => (
          <button key={id} className={`tab ${tab === id ? "is-on" : ""}`} onClick={() => setTab(id)} tabIndex={-1}>
            {t(`tab.${id}`)}
          </button>
        ))}
      </nav>
      <div className="topbar-right" data-tauri-drag-region>
        {userName && (
          <button className="who" onClick={() => setTab("stats")} tabIndex={-1}>
            <span className="who-text">
              <span className="who-name">{userName}</span>
              <span className="who-hours">{t("top.hoursPlayed", { n: totalHours })}</span>
            </span>
            {avatar ? <img className="avatar" src={avatar} alt="" /> : <span className="avatar avatar--ph" />}
          </button>
        )}
        <time className="clock" data-tauri-drag-region>
          {now.toLocaleTimeString(locale === "ru" ? "ru-RU" : "en-GB", { hour: "2-digit", minute: "2-digit" })}
        </time>
        <button className="gear" onClick={onSettings} aria-label={t("top.settings")} title={t("top.settings")} tabIndex={-1}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
            <path
              d="M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Zm7.4-2.1.03-1.1-.03-1.1 2-1.6-2-3.4-2.4.9a7.6 7.6 0 0 0-1.9-1.1L14.7 3h-4l-.4 2.6c-.7.3-1.3.6-1.9 1.1l-2.4-.9-2 3.4 2 1.6-.03 1.1.03 1.1-2 1.6 2 3.4 2.4-.9c.6.5 1.2.8 1.9 1.1l.4 2.6h4l.4-2.6c.7-.3 1.3-.6 1.9-1.1l2.4.9 2-3.4-2-1.6Z"
              fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"
            />
          </svg>
        </button>
        <div className="winctl">
          <button onClick={() => win.minimize()} aria-label={t("win.minimize")} tabIndex={-1}>
            <svg viewBox="0 0 12 12" width="12" height="12"><path d="M2 6h8" stroke="currentColor" strokeWidth="1.2" /></svg>
          </button>
          <button onClick={() => win.toggleMaximize()} aria-label={t("win.maximize")} tabIndex={-1}>
            <svg viewBox="0 0 12 12" width="12" height="12"><rect x="2" y="2" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1.2" /></svg>
          </button>
          <button className="winctl-close" onClick={() => win.close()} aria-label={t("win.close")} tabIndex={-1}>
            <svg viewBox="0 0 12 12" width="12" height="12"><path d="m2.5 2.5 7 7m0-7-7 7" stroke="currentColor" strokeWidth="1.2" /></svg>
          </button>
        </div>
      </div>
    </header>
  );
}
