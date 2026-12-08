import { memo, useMemo, useRef, useState } from "react";
import type { Achievement, Game, Library, NavAction } from "../types";
import { Cover } from "./Art";
import { gamesCount, hoursShort, lastPlayed, num, playtime, shortDate, size } from "../lib/format";
import { calendar, level, longestSession, minutesByDay, streaks, weeklyMinutes, type DayCell } from "../lib/history";
import { genreName, useI18n } from "../lib/i18n";
import { localFile } from "../lib/steam";

interface Props {
  lib: Library;
  onOpenGame: (g: Game) => void;
  onFocusGame: (g?: Game) => void;
  bindNav: (h: (a: NavAction) => boolean) => void;
}

const DAY = 86400;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const METER_CELLS = 40;
/** Hours per meter cell: a round number so the longest bar fits the meter. */
function meterUnit(maxMinutes: number) {
  const need = maxMinutes / 60 / METER_CELLS;
  return [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((n) => n >= need) ?? Math.ceil(need);
}

export const Stats = memo(function Stats({ lib, onOpenGame, onFocusGame, bindNav }: Props) {
  const { t, locale } = useI18n();
  const games = lib.games;
  const byId = useMemo(() => new Map(games.map((g) => [g.appid, g])), [games]);
  const scroller = useRef<HTMLDivElement>(null);

  const s = useMemo(() => {
    const now = Date.now() / 1000;
    const totalMin = games.reduce((a, g) => a + g.playtimeMinutes, 0);
    const played = games.filter((g) => g.playtimeMinutes > 0);
    const installed = games.filter((g) => g.installed);
    const top = [...played].sort((a, b) => b.playtimeMinutes - a.playtimeMinutes).slice(0, 10);
    const top3 = top.slice(0, 3).reduce((a, g) => a + g.playtimeMinutes, 0);
    const twoWeeks = games.filter((g) => g.playtime2wks > 0).sort((a, b) => b.playtime2wks - a.playtime2wks);
    const withAch = games.filter((g) => g.achievementsTotal > 0);
    const achieved = withAch.reduce((a, g) => a + g.achieved, 0);
    const achTotal = withAch.reduce((a, g) => a + g.achievementsTotal, 0);
    const perfect = withAch.filter((g) => g.achieved === g.achievementsTotal);
    const closest = withAch
      .filter((g) => g.achieved > 0 && g.achieved < g.achievementsTotal)
      .sort((a, b) => b.achieved / b.achievementsTotal - a.achieved / a.achievementsTotal)
      .slice(0, 6);
    const comeback = played
      .filter((g) => g.playtimeMinutes >= 300 && g.lastPlayed > 0 && now - g.lastPlayed > 120 * DAY)
      .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes)
      .slice(0, 6);

    const years = new Map<number, number>();
    for (const g of games) {
      if (g.releaseDate > 0) {
        const y = new Date(g.releaseDate * 1000).getFullYear();
        years.set(y, (years.get(y) ?? 0) + 1);
      }
    }
    const ys = [...years.keys()];
    const lo = Math.min(...ys), hi = Math.max(...ys);
    const yearSpan = ys.length ? Array.from({ length: hi - lo + 1 }, (_, i) => lo + i) : [];

    const genres = new Map<string, number>();
    for (const g of games) for (const n of g.genres) genres.set(n, (genres.get(n) ?? 0) + 1);
    const genreList = [...genres.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

    const genreTime = new Map<string, number>();
    for (const g of played) for (const n of g.genres) genreTime.set(n, (genreTime.get(n) ?? 0) + g.playtimeMinutes);
    const favGenre = [...genreTime.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];

    return {
      totalMin, played, installed, top, top3, twoWeeks, achieved, achTotal, perfect, closest, comeback,
      years, yearSpan, genreList, favGenre,
      twoWeeksMin: twoWeeks.reduce((a, g) => a + g.playtime2wks, 0),
      diskBytes: installed.reduce((a, g) => a + g.sizeOnDisk, 0),
      shots: games.reduce((a, g) => a + g.screenshots, 0),
      coop: played.filter((g) => g.multiPlayer || g.coop).reduce((a, g) => a + g.playtimeMinutes, 0),
    };
  }, [games]);

  bindNav((a) => {
    const el = scroller.current;
    if (!el) return false;
    if (a === "down") el.scrollBy({ top: 280, behavior: "smooth" });
    else if (a === "up") el.scrollBy({ top: -280, behavior: "smooth" });
    else return false;
    return true;
  });

  const totalHours = Math.round(s.totalMin / 60);
  const unit = meterUnit(s.top[0]?.playtimeMinutes ?? 60);
  const maxYear = Math.max(1, ...s.years.values());
  const maxGenre = s.genreList[0]?.[1] ?? 1;
  const [yearHover, setYearHover] = useState<number | null>(null);
  const avatar = localFile(lib.avatar);

  const hist = lib.history;
  const h = useMemo(() => {
    const byDay = minutesByDay(hist.sessions);
    const weekly = weeklyMinutes(hist.sessions, 12);
    const weekStart = weekly[weekly.length - 1].start.getTime() / 1000;
    const thisWeek = hist.sessions.filter((x) => x.start >= weekStart);
    return {
      cal: calendar(byDay, 26, hist.since),
      weekly,
      maxWeek: Math.max(60, ...weekly.map((w) => w.minutes)),
      streak: streaks(byDay),
      longest: longestSession(hist.sessions),
      weekMin: thisWeek.reduce((a, x) => a + x.minutes, 0),
      weekCount: thisWeek.length,
    };
  }, [hist]);
  const [dayHover, setDayHover] = useState<DayCell | null>(null);
  const [weekHover, setWeekHover] = useState<number | null>(null);
  const sinceDate = shortDate(new Date(hist.since * 1000));

  return (
    <div className="stats" ref={scroller}>
      <header className="stats-hero">
        <div className="stats-who">
          {avatar ? <img className="avatar avatar--lg" src={avatar} alt="" /> : <div className="avatar avatar--lg avatar--ph" />}
          <div>
            <h1 className="stats-name">{lib.userName ?? t("st.profile")}</h1>
            <p className="stats-sub">
              {t("st.inLibrary", { n: games.length })}
              {s.favGenre ? t("st.favGenre", { g: genreName(s.favGenre) }) : ""}
            </p>
          </div>
        </div>
        <div className="stats-total">
          <span className="stats-total-num">{num(totalHours)}</span>
          <span className="stats-total-label">{t("st.hoursLabel", { d: Math.round(totalHours / 24) })}</span>
        </div>
      </header>

      <section className="tiles">
        <Tile label={t("st.launched")} value={`${s.played.length}`} note={t("st.launchedNote", { p: pct(s.played.length, games.length) })} />
        <Tile label={t("st.never")} value={`${games.length - s.played.length}`} note={t("st.neverNote")} />
        <Tile label={t("st.installed")} value={`${s.installed.length}`} note={size(s.diskBytes)} />
        <Tile
          label={t("st.twoWeeks")}
          value={s.twoWeeksMin ? hoursShort(s.twoWeeksMin) : hoursShort(0)}
          note={s.twoWeeks[0] ? t("st.twoWeeksTop", { g: s.twoWeeks[0].name }) : t("st.quiet")}
        />
        <Tile
          label={t("st.ach")}
          value={num(s.achieved)}
          note={s.achTotal ? t("st.achNote", { t: num(s.achTotal), p: pct(s.achieved, s.achTotal) }) : t("st.noData")}
        />
        <Tile
          label={t("st.perfect")}
          value={`${s.perfect.length}`}
          note={s.perfect.length ? t("st.perfectNote", { n: s.perfect.length }) : t("st.perfectNone")}
        />
        {s.shots > 0 && <Tile label={t("st.shots")} value={num(s.shots)} note={t("st.shotsNote")} />}
        <Tile label={t("st.friends")} value={`${pct(s.coop, s.totalMin)}%`} note={t("st.friendsNote")} />
      </section>

      <div className="panel-grid">
        <section className="panel">
          <div className="panel-head">
            <h2>{t("hist.title")}</h2>
            <p>
              {dayHover
                ? `${shortDate(dayHover.date, true)}: ${
                    dayHover.beforeSince ? t("hist.noData") : dayHover.minutes ? playtime(dayHover.minutes) : t("hist.none")
                  }`
                : t("hist.since", { d: sinceDate })}
            </p>
          </div>
          <div className="cal" onMouseLeave={() => setDayHover(null)}>
            {h.cal.map((col, i) => {
              const firstOfMonth = col.find((c) => c.date.getDate() === 1);
              const label = i === 0 ? col[0].date : firstOfMonth?.date;
              return (
                <div key={i} className="cal-col">
                  <span className="cal-month">{label ? label.toLocaleDateString(locale === "ru" ? "ru-RU" : "en-US", { month: "short" }) : ""}</span>
                  {col.map((c) => (
                    <span
                      key={c.key}
                      className={`cal-day l${level(c.minutes)}${c.beforeSince ? " is-before" : ""}${c.future ? " is-future" : ""}${dayHover?.key === c.key ? " is-hover" : ""}`}
                      onMouseEnter={() => (c.future ? setDayHover(null) : setDayHover(c))}
                    />
                  ))}
                </div>
              );
            })}
          </div>
          <div className="cal-legend" aria-hidden>
            {t("hist.less")}
            {[0, 1, 2, 3, 4].map((l) => <span key={l} className={`cal-day l${l}`} />)}
            {t("hist.more")}
          </div>
          {hist.sessions.length === 0 ? (
            <p className="hist-empty">{t("hist.empty", { d: sinceDate })}</p>
          ) : (
            <div className="hist-stats">
              <Tile
                label={t("hist.week")}
                value={hoursShort(h.weekMin)}
                note={t("hist.sessions", { n: h.weekCount })}
              />
              <Tile
                label={t("hist.longest")}
                value={h.longest ? playtime(h.longest.minutes) : "—"}
                note={h.longest ? byId.get(h.longest.appid)?.name ?? "" : ""}
              />
              <Tile
                label={t("hist.streak")}
                value={t("hist.days", { n: h.streak.current })}
                note={t("hist.best", { n: h.streak.best })}
              />
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>{t("hist.weekly")}</h2>
            <p>
              {weekHover != null
                ? t("hist.weekOf", { d: shortDate(h.weekly[weekHover].start), v: hoursShort(h.weekly[weekHover].minutes) })
                : t("hist.weeklyNote")}
            </p>
          </div>
          <div className="years weeks" onMouseLeave={() => setWeekHover(null)}>
            {h.weekly.map((w, i) => (
              <div key={i} className={`year ${weekHover === i ? "is-hover" : ""}`} onMouseEnter={() => setWeekHover(i)}>
                <span className="year-bar" style={{ height: `${(w.minutes / h.maxWeek) * 100}%` }} />
                {i % 3 === 0 && <span className="year-label">{shortDate(w.start)}</span>}
              </div>
            ))}
          </div>
        </section>
      </div>

      {s.top.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2>{t("st.where")}</h2>
            <p>{t("st.whereNote", { p: pct(s.top3, s.totalMin) })}</p>
          </div>
          <ol className="meters">
            {s.top.map((g, rank) => {
              const cells = g.playtimeMinutes / (unit * 60);
              return (
                <li key={g.appid}>
                  <button
                    className="meter"
                    onClick={() => onOpenGame(g)}
                    onMouseEnter={() => onFocusGame(g)}
                    tabIndex={-1}
                    title={`${g.name}: ${hoursShort(g.playtimeMinutes)}`}
                  >
                    <span className="meter-rank">{rank + 1}</span>
                    <span className="meter-name">
                      <span>{g.name}</span>
                      {g.developer && <small>{g.developer}</small>}
                    </span>
                    <span className="meter-cells" aria-hidden>
                      {Array.from({ length: METER_CELLS }, (_, i) => {
                        const fill = Math.max(0, Math.min(1, cells - i));
                        return (
                          <i
                            key={i}
                            className={fill > 0 ? "on" : ""}
                            style={{ ["--f" as string]: fill, animationDelay: `${rank * 40 + i * 12}ms` }}
                          />
                        );
                      })}
                    </span>
                    <span className="meter-val">
                      <b>{hoursShort(g.playtimeMinutes)}</b>
                      <small>{t("st.share", { p: pct(g.playtimeMinutes, s.totalMin) })}</small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <p className="meter-legend">
            <i aria-hidden /> {t("st.cell", { n: unit })}
          </p>
        </section>
      )}

      <div className="panel-grid">
        {s.yearSpan.length > 1 && (
          <section className="panel">
            <div className="panel-head">
              <h2>{t("st.years")}</h2>
              <p>
                {yearHover != null
                  ? `${yearHover}: ${gamesCount(s.years.get(yearHover) ?? 0)}`
                  : t("st.yearsRange", { a: s.yearSpan[0], b: s.yearSpan[s.yearSpan.length - 1] })}
              </p>
            </div>
            <div className="years" onMouseLeave={() => setYearHover(null)}>
              {s.yearSpan.map((y) => {
                const n = s.years.get(y) ?? 0;
                return (
                  <div key={y} className={`year ${yearHover === y ? "is-hover" : ""}`} onMouseEnter={() => setYearHover(y)}>
                    <span className="year-bar" style={{ height: `${(n / maxYear) * 100}%` }} />
                    {y % 5 === 0 && <span className="year-label">{y}</span>}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {s.genreList.length > 0 && (
          <section className="panel">
            <div className="panel-head">
              <h2>{t("st.genres")}</h2>
              <p>{t("st.genresNote")}</p>
            </div>
            <ul className="genres">
              {s.genreList.map(([key, n]) => (
                <li key={key} title={`${genreName(key)}: ${gamesCount(n)}`}>
                  <span className="genre-name">{genreName(key)}</span>
                  <span className="genre-track"><span style={{ width: `${(n / maxGenre) * 100}%` }} /></span>
                  <span className="genre-val">{n}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      <div className="panel-grid">
        {lib.recentAchievements.length > 0 && (
          <section className="panel">
            <div className="panel-head">
              <h2>{t("st.recentAch")}</h2>
            </div>
            <ul className="achs">
              {lib.recentAchievements.slice(0, 8).map((a) => (
                <AchRow key={`${a.appid}-${a.name}-${a.unlocked}`} a={a} game={byId.get(a.appid)} onOpen={onOpenGame} />
              ))}
            </ul>
          </section>
        )}

        {s.closest.length > 0 && (
          <section className="panel">
            <div className="panel-head">
              <h2>{t("st.closest")}</h2>
              <p>{t("st.closestNote")}</p>
            </div>
            <ul className="closest">
              {s.closest.map((g) => (
                <li key={g.appid}>
                  <button className="closest-row" onClick={() => onOpenGame(g)} onMouseEnter={() => onFocusGame(g)} tabIndex={-1}>
                    <span className="closest-name">{g.name}</span>
                    <span className="closest-left">{t("st.left", { n: g.achievementsTotal - g.achieved })}</span>
                    <span className="genre-track"><span style={{ width: `${pct(g.achieved, g.achievementsTotal)}%` }} /></span>
                    <span className="genre-val">{pct(g.achieved, g.achievementsTotal)}%</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {s.comeback.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <h2>{t("st.comeback")}</h2>
            <p>{t("st.comebackNote")}</p>
          </div>
          <div className="comeback">
            {s.comeback.map((g) => (
              <button key={g.appid} className="comeback-card" onClick={() => onOpenGame(g)} onMouseEnter={() => onFocusGame(g)} tabIndex={-1}>
                <div className="card-art"><Cover game={g} /></div>
                <span className="card-name">{g.name}</span>
                <span className="card-sub">
                  {t("st.lastTime", { h: hoursShort(g.playtimeMinutes), d: lastPlayed(g.lastPlayed).toLowerCase() })}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
});

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="tile-stat">
      <span className="tile-stat-label">{label}</span>
      <span className="tile-stat-value">{value}</span>
      <span className="tile-stat-note">{note}</span>
    </div>
  );
}

function AchRow({ a, game, onOpen }: { a: Achievement; game?: Game; onOpen: (g: Game) => void }) {
  const [broken, setBroken] = useState(false);
  return (
    <li>
      <button className="ach" onClick={() => game && onOpen(game)} tabIndex={-1}>
        {a.icon && !broken ? (
          <img className="ach-icon" src={a.icon} alt="" loading="lazy" onError={() => setBroken(true)} />
        ) : (
          <span className="ach-icon ach-icon--ph" />
        )}
        <span className="ach-text">
          <span className="ach-name">{a.name}</span>
          <span className="ach-desc">{a.description}</span>
        </span>
        <span className="ach-meta">
          <span>{game?.name}</span>
          <span>{lastPlayed(a.unlocked)}</span>
        </span>
      </button>
    </li>
  );
}
