import { useI18n } from "../lib/i18n";

export type HintMode = "home" | "library" | "stats" | "detail" | "settings" | "collect";

/** Small control legend in the corner. */
export function Hints({ mode, video, muted, hidden = false }: { mode: HintMode; video: boolean; muted: boolean; hidden?: boolean }) {
  const { t } = useI18n();
  if (hidden) return null;
  // the sound hint is always there on Home and game pages, just dimmed while no
  // trailer plays, so the bar never changes width as you move between games
  const sound: [string, string][] = [["M", t("hint.sound")]];
  void muted;
  const items: [string, string][] =
    mode === "collect"
      ? [["Enter", t("hint.toggle")], ["Del", t("hint.delete")], ["Esc", t("hint.close")]]
      : mode === "settings"
      ? [["↑ ↓", t("hint.select")], ["← →", t("hint.change")], ["Esc", t("hint.close")]]
      : mode === "detail"
        ? [["Enter", t("hint.select")], ["F", t("hint.fav")], ["C", t("hint.collect")], ...sound, ["Esc", t("hint.back")]]
        : mode === "library"
          ? [["Enter", t("hint.open")], ["F", t("hint.fav")], ["C", t("hint.collect")], ["[ ]", t("hint.filters")], ["/", t("hint.search")]]
          : mode === "stats"
            ? [["↑ ↓", t("hint.scroll")], ["Q E", t("hint.tabs")], ["Esc", t("hint.home")]]
          : [["↑ ↓", t("hint.games")], ["→", t("hint.actions")], ["Q E", t("hint.tabs")], ["F", t("hint.fav")], ["C", t("hint.collect")], ["R", t("hint.pick")], ...sound, ["S", t("hint.settings")]];
  return (
    <footer className="hints" aria-hidden>
      {items.map(([k, v]) => (
        <span key={k} className={k === "M" && !video ? "is-off" : undefined}>
          <kbd>{k}</kbd>
          {v}
        </span>
      ))}
    </footer>
  );
}
