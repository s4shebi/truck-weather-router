import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Truck,
  ChevronDown,
  ChevronLeft,
  CalendarDays,
  CircleHelp,
  X,
  ArrowRight,
  ArrowUpDown,
  ShieldCheck,
  Weight,
  MapPin,
  Moon,
  Sun,
} from "lucide-react";
import "leaflet/dist/leaflet.css";
import "@fontsource-variable/manrope/index.css";
import "./styles.css";
import sample from "./example.json";
import RouteMap from "./Map.jsx";
import { compare, fmtMiles, fmtDuration, fmtClock, RISK } from "./app.js";

const local = (d) =>
  new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const initial = {
  origin: "Chicago, IL",
  destination: "Denver, CO",
  departure: new Date(Math.ceil(Date.now() / 3600000) * 3600000),
  load: 36000,
  interval: 25,
};

function Planner({ trip, done, cancel }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const departure = new Date(data.departure);
    if (departure < Date.now()) return setError("Choose a future departure.");
    setBusy(true);
    setError("");
    try {
      done(
        await compare({
          ...data,
          departure,
          load: +data.load,
          interval: +data.interval,
        }),
      );
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <button type="button" className="back" onClick={cancel} disabled={busy}>
        <ChevronLeft size={16} /> Route options
      </button>
      <h2>Plan your trip</h2>
      <fieldset disabled={busy}>
        <label>
          Origin
          <input name="origin" required defaultValue={trip.origin} />
        </label>
        <button
          type="button"
          className="swap"
          aria-label="Swap locations"
          onClick={(e) => {
            const { origin, destination } = e.currentTarget.form.elements;
            [origin.value, destination.value] = [
              destination.value,
              origin.value,
            ];
          }}
        >
          <ArrowUpDown size={17} />
        </button>
        <label>
          Destination
          <input name="destination" required defaultValue={trip.destination} />
        </label>
        <label>
          Departure · {zone}
          <input
            type="datetime-local"
            name="departure"
            required
            min={local(new Date())}
            max={local(new Date(Date.now() + 13 * 86400000))}
            defaultValue={local(trip.departure)}
          />
        </label>
        <label>
          Load weight (lb)
          <input
            type="number"
            name="load"
            min="0"
            required
            defaultValue={trip.load}
          />
        </label>
        <strong>Check weather every</strong>
        <div className="choices">
          {[10, 25, 50].map((n) => (
            <label key={n}>
              <input
                type="radio"
                name="interval"
                value={n}
                defaultChecked={n === trip.interval}
              />
              {n} miles
            </label>
          ))}
        </div>
        <button className="primary">
          {busy ? "Checking routes and weather…" : "Compare live routes"}
          <ArrowRight size={18} />
        </button>
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </form>
  );
}
function explain(best, routes) {
  if (!best) return "No travel on any route. Try a different departure.";
  let eligible = routes.filter((r) => !r.noTravel);
  if (eligible.length === 1)
    return routes.length === 1
      ? "Only one route available."
      : best.name + " is the only option without a no-travel checkpoint.";
  for (const [key, label] of [
    ["severeMiles", "fewest severe miles"],
    ["highMiles", "fewest high-risk miles"],
    ["avgRisk", "lowest average risk"],
    ["durationH", "shortest drive"],
  ]) {
    if (eligible.some((r) => r[key] < best[key] - 1e-9)) break;
    if (
      eligible.filter((r) => Math.abs(r[key] - best[key]) < 1e-9).length === 1
    )
      return best.name + " ranks first for the " + label + ".";
    const tied = eligible.filter((r) => Math.abs(r[key] - best[key]) < 1e-9);
    eligible = tied;
  }
  return "The top routes have equivalent risk and driving time.";
}
function App({ example }) {
  const [result, set] = useState(example),
    [index, select] = useState(example.best?.index ?? 0),
    [editing, edit] = useState(false),
    [theme, setTheme] = useState(
      () => document.documentElement.dataset.theme || "light",
    );
  React.useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* storage can be blocked */
    }
  }, [theme]);
  const { routes, trip, best } = result;
  const active = routes[index];
  const peak = (key) =>
    Math.max(...active.checkpoints.map((c) => c.weather[key]));
  const help = React.useRef();
  const done = (data) => {
    set(data);
    select(data.best?.index ?? 0);
    edit(false);
    window.scrollTo(0, 0);
  };
  return (
    <>
      <header>
        <span className="logo">
          <Truck size={25} strokeWidth={2.35} />
        </span>
        <h1>Truck Weather Router</h1>
        <span className="mode">
          <i />
          {result.sample ? (
            "Simulated weather"
          ) : (
            <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
              Live · Open-Meteo
            </a>
          )}
        </span>
        <button
          className="theme"
          onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
          aria-label={
            theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
          }
          title={
            theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
          }
        >
          {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
        </button>
        <button
          className="help"
          onClick={() => help.current.showModal()}
          aria-label="How risk works"
        >
          <CircleHelp size={19} /> <span>Risk guide</span>
        </button>
      </header>
      <main>
        <aside key={String(editing)}>
          {editing ? (
            <Planner trip={trip} done={done} cancel={() => edit(false)} />
          ) : (
            <>
              <div className="trip">
                <h2>
                  {trip.origin.split(",")[0]} <ArrowRight size={24} />{" "}
                  {trip.destination.split(",")[0]}
                </h2>
                <p className="row">
                  <CalendarDays />
                  {fmtClock(trip.departure)} · {zone}
                </p>
                <p className="row">
                  <Weight />
                  {trip.load.toLocaleString()} lb <MapPin />
                  Every {trip.interval} mi
                </p>
                <button className="primary" onClick={() => edit(true)}>
                  {result.sample ? "Plan a live trip" : "Edit trip"}
                  <ArrowRight size={18} />
                </button>
              </div>
              <div className="row sub">
                <h3>Route options</h3>
                <a href="#map">View map</a>
              </div>
              {routes.length < 3 && (
                <p role="status">
                  Only {routes.length} distinct{" "}
                  {routes.length === 1 ? "route was" : "routes were"} available.
                  Try different locations for more options.
                </p>
              )}
              {!best && <p role="alert">{explain(best, routes)}</p>}
              <div className="routes">
                {routes.map((r) => {
                  const worst =
                    RISK[Math.max(...r.checkpoints.map((c) => c.level))];
                  return (
                    <button
                      key={r.name}
                      className="route"
                      aria-pressed={active === r}
                      style={{ "--route": r.color }}
                      onClick={() => select(r.index)}
                    >
                      <span className="row">
                        <span className="letter">{r.name.slice(-1)}</span>
                        <span className="duration">
                          {fmtDuration(r.durationH).replace(/ (h|min)/g, "$1")}
                        </span>
                        {r === best && (
                          <small>
                            <ShieldCheck size={14} />
                            Recommended
                          </small>
                        )}
                      </span>
                      <span className="row sub meta">
                        <span>
                          {fmtMiles(r.distanceMi)} · ETA {fmtClock(r.arrival)}
                        </span>
                        <b style={{ color: worst.color }}>
                          <i style={{ background: worst.color }} />
                          {worst.label}
                        </b>
                      </span>
                    </button>
                  );
                })}
              </div>
              <details className="details">
                <summary>
                  {active.name} details <ChevronDown size={17} />
                </summary>
                {best === active && <p>{explain(best, routes)}</p>}
                <strong>
                  Risk across {active.checkpoints.length} checkpoints
                </strong>
                <div className="bar">
                  {active.checkpoints.slice(1).map((c, i) => (
                    <i
                      key={i}
                      style={{
                        flex: c.distMi - active.checkpoints[i].distMi,
                        background:
                          RISK[Math.max(c.level, active.checkpoints[i].level)]
                            .color,
                      }}
                    />
                  ))}
                </div>
                <p>
                  {active.milesByRisk
                    .map(
                      (n, i) =>
                        n && fmtMiles(n) + " " + RISK[i].label.toLowerCase(),
                    )
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <strong>Peak weather at arrival</strong>
                <p>
                  Wind {peak("wind").toFixed(1)} mph · Rain{" "}
                  {peak("rain").toFixed(2)} in/h · Snow{" "}
                  {peak("snow").toFixed(2)} in/h
                </p>
              </details>
            </>
          )}
          <dialog ref={help}>
            <div className="row sub">
              <h3>How risk works</h3>
              <button aria-label="Close" onClick={() => help.current.close()}>
                <X size={20} />
              </button>
            </div>
            <p>
              Select a dot for weather at the estimated arrival time. The
              heatmap shows one forecast hour across the route. The highest risk
              from wind, rain or snow determines its color.
            </p>
            <table>
              <thead>
                <tr>
                  <th>Risk</th>
                  <th>
                    Wind
                    <br />
                    mph
                  </th>
                  <th>
                    Rain
                    <br />
                    in/h
                  </th>
                  <th>
                    Snow
                    <br />
                    in/h
                  </th>
                </tr>
              </thead>
              <tbody>
                {RISK.map((r, i) => (
                  <tr key={r.label}>
                    <td style={{ color: r.color }}>{r.label}</td>
                    <td>{["<25", "≥25", "≥35", "≥45", "≥55"][i]}</td>
                    <td>{["<0.1", "≥0.1", "≥0.25", "≥0.5", ">1"][i]}</td>
                    <td>{["<0.5", "≥0.5", "≥1", "≥2", ">3"][i]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              Wind of 55 mph or more means no travel. At 45–54 mph, loads over
              30,000 lb also mean no travel. At 35–44 mph, loads over 40,000 lb
              raise risk to at least severe.
            </p>
            <p>
              Each segment takes the higher risk of its two endpoints. Eligible
              routes rank by severe miles, high miles, average risk, then travel
              time.
            </p>
            <p>
              Geocoding by OpenStreetMap Nominatim. Live forecasts by
              <a href="https://open-meteo.com/">Open-Meteo</a> under{" "}
              <a href="https://creativecommons.org/licenses/by/4.0/">
                CC BY 4.0
              </a>
              . Rain includes showers. Risk ratings are calculated here. All
              times in {zone}.
            </p>
          </dialog>
          <footer>
            OSRM excludes truck restrictions and rest stops. Verify road and
            weather conditions before departure.
          </footer>
        </aside>
        <RouteMap result={result} active={active} select={select} />
      </main>
    </>
  );
}
compare(initial, sample).then((example) =>
  createRoot(document.getElementById("root")).render(<App example={example} />),
);
