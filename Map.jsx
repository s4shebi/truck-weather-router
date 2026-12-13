import React, { useRef, useEffect, useState } from "react";
import L from "leaflet";
import { Layers, Scan, Play, Pause } from "lucide-react";
import {
  RISK,
  WEATHER_CODES,
  weatherAt,
  riskFor,
  fmtClock,
  fmtMiles,
  fmtDuration,
  fmtTemp,
} from "./app.js";

export default function RouteMap({ result, active, select }) {
  const container = useRef(),
    mapRef = useRef(),
    fit = useRef(),
    heat = useRef();
  const [showAll, setShowAll] = useState(false);
  const [missing, setMissing] = useState(false);
  const [hour, setHour] = useState(0),
    [enabled, toggle] = useState(true);
  const { routes, trip, series } = result;
  const [playing, play] = useState(false);
  useEffect(() => {
    if (!playing) return;
    if (hour >= 48) {
      play(false);
      return;
    }
    const timer = setTimeout(() => setHour((h) => h + 1), 550);
    return () => clearTimeout(timer);
  }, [playing, hour]);
  const target = +trip.departure + hour * 3600000;
  useEffect(() => {
    const map = (mapRef.current = L.map(container.current, {
      zoomSnap: 0.1,
      preferCanvas: true,
      zoomControl: false,
    }));
    L.control.zoom({ position: "topright" }).addTo(map);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution:
        '© <a href="https://openstreetmap.org/copyright">OpenStreetMap contributors</a> · <a href="https://project-osrm.org/">OSRM</a> · <a href="https://www.openstreetmap.org/fixthemap">Fix the map</a>',
    }).addTo(map);
    map.createPane("heat").style.zIndex = 390;
    heat.current = L.canvas({ pane: "heat" }).addTo(map);
    return () => map.remove();
  }, []);
  useEffect(() => {
    const map = mapRef.current;
    fit.current = () =>
      map.fitBounds(L.latLngBounds(routes.flatMap((r) => r.coords)), {
        paddingTopLeft: [Math.min(82, map.getSize().x * 0.12), 80],
        paddingBottomRight: [Math.min(82, map.getSize().x * 0.12), 175],
        animate: false,
      });
    fit.current();
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
      fit.current();
    });
    observer.observe(container.current);
    setHour(0);
    play(false);
    return () => observer.disconnect();
  }, [result]);
  useEffect(() => {
    const map = mapRef.current,
      group = L.layerGroup().addTo(map);
    for (const r of [...routes.filter((x) => x !== active), active]) {
      const chosen = r === active;
      L.polyline(r.coords, {
        color: "#10151c",
        weight: chosen ? 10 : 7,
        interactive: false,
        opacity: 0.8,
      }).addTo(group);
      L.polyline(r.coords, {
        weight: chosen ? 6 : 4,
        color: r.color,
        opacity: chosen ? 1 : 0.86,
      })
        .addTo(group)
        .on("click", () => select(r.index))
        .bindTooltip(
          `${r.name} · ${fmtDuration(r.durationH)} · ${fmtMiles(r.distanceMi)}<br>ETA ${fmtClock(r.arrival)} · ${RISK[Math.max(...r.checkpoints.map((c) => c.level))].label}`,
          { sticky: true },
        );
    }
    const anchors = [];
    for (const r of routes) {
      const pts = r.checkpoints;
      const others = routes
        .filter((t) => t !== r)
        .flatMap((t) => t.checkpoints.map((q) => map.latLngToLayerPoint(q)));
      const options = pts
        .slice(1, -1)
        .filter((_, i) => i % Math.ceil(pts.length / 70) === 0)
        .map((c) => {
          const p = map.latLngToLayerPoint(c);
          const separation = Math.min(
            ...anchors.map((a) => a.distanceTo(p)),
            ...others.map((q) => q.distanceTo(p)),
          );
          return {
            c,
            p,
            score:
              Math.min(160, separation) -
              Math.abs(c.distMi / r.distanceMi - 0.5) * 120,
          };
        });
      const pick = options.sort((a, b) => b.score - a.score)[0];
      if (
        !pick ||
        anchors.some(
          (a) => a.distanceTo(pick.p) < (map.getSize().x < 500 ? 36 : 65),
        )
      )
        continue;
      anchors.push(pick.p);
      const letter = r.name.slice(-1);
      L.marker(pick.c, {
        title: r.name,
        icon: L.divIcon({
          className: "tag",
          iconSize: [32, 30],
          iconAnchor: [16, r.index === 0 ? 46 : -12],
          html: `<span style="--route:${r.color}">${letter}</span>`,
        }),
      })
        .addTo(group)
        .on("click", () => select(r.index));
    }
    const visible = showAll
      ? [...routes.filter((r) => r !== active), active]
      : [active];
    for (const route of visible)
      route.checkpoints.forEach((c, i) => {
        const w = c.weather,
          risk = RISK[c.level];
        const m = L.circleMarker([c.lat, c.lng], {
          radius:
            route !== active
              ? 3.5
              : !i || i === active.checkpoints.length - 1
                ? 7
                : 4,
          color: "#102232",
          weight: 2,
          fillColor: risk.color,
          fillOpacity: 1,
        }).addTo(group);
        m.bindPopup(
          `<strong>${route.name} · Mile ${Math.round(c.distMi)} · ${risk.label}</strong><p>ETA ${fmtClock(new Date(c.etaMs))}</p>${WEATHER_CODES[w.code] || "Conditions"} · ${fmtTemp(w.temp)}<br>Wind ${w.wind.toFixed(1)} mph<br>Rain ${w.rain.toFixed(2)} in/h · Snow ${w.snow.toFixed(2)} in/h`,
          { autoPanPaddingBottomRight: [12, 228] },
        );
        if (route === active && (!i || i === active.checkpoints.length - 1)) {
          const label = document.createElement("b");
          label.textContent = (i ? trip.destination : trip.origin)
            .split(",")[0]
            .slice(0, 22);
          m.bindTooltip(label, {
            permanent: true,
            direction: "top",
            offset: [0, -8],
            className: "city",
          });
        }
      });
    return () => group.remove();
  }, [active, showAll]);
  useEffect(() => {
    if (!enabled) return;
    const group = L.layerGroup().addTo(mapRef.current);
    const cells = active.checkpoints.map((c) =>
      L.circle([c.lat, c.lng], {
        renderer: heat.current,
        pane: "heat",
        interactive: false,
        radius: trip.interval * 1250,
        stroke: false,
        fillOpacity: 0.48,
      }).addTo(group),
    );
    heat.current.cells = cells;
    return () => group.remove();
  }, [active, enabled]);
  useEffect(() => {
    if (!enabled) return;
    const frame = requestAnimationFrame(() => {
      let gap = false;
      active.checkpoints.forEach((c, i) => {
        const w = weatherAt(series.get(c.key), target);
        if (!w) gap = true;
        heat.current.cells[i].setStyle({
          fillColor: w ? RISK[riskFor(w, trip.load)].color : "#64748b",
        });
      });
      setMissing(gap);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, active, enabled]);
  return (
    <section className="mapbox">
      <div ref={container} id="map" />
      <button
        className="fit"
        aria-label="Fit all routes"
        onClick={() => fit.current()}
      >
        <Scan size={19} />
      </button>
      {routes.length > 1 && (
        <button
          className="all-points"
          aria-pressed={showAll}
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? "Show selected only" : "Show all checkpoints"}
        </button>
      )}
      <div className="forecast">
        <div className="row">
          <Layers size={18} />
          <strong>Heatmap</strong>
          <input
            aria-label="Show heatmap"
            type="checkbox"
            checked={enabled}
            onChange={() => {
              toggle(!enabled);
              play(false);
            }}
          />
          <span className="timestamp">
            {enabled ? fmtClock(new Date(target)) : "Heatmap off"}{" "}
            {enabled && hour > 0 && <b>+{hour}h</b>}
          </span>
        </div>
        {enabled && (
          <div className="row transport">
            <button
              className="play"
              disabled={!enabled}
              aria-label={playing ? "Pause forecast" : "Play forecast"}
              onClick={() => {
                if (hour === 48) setHour(0);
                play(!playing);
              }}
            >
              {playing ? (
                <Pause size={16} fill="currentColor" />
              ) : (
                <Play size={16} fill="currentColor" />
              )}
            </button>
            <div className="scrub">
              <input
                type="range"
                aria-label="Hours from departure"
                min="0"
                max="48"
                disabled={!enabled}
                value={hour}
                onChange={(e) => {
                  play(false);
                  setHour(+e.target.value);
                }}
              />
              <div className="ticks">
                <span>Departure</span>

                <span>+24h</span>

                <span>+48h</span>
              </div>
            </div>
          </div>
        )}
        {missing && enabled && (
          <p>Gray areas have no forecast for this hour.</p>
        )}
        <div className="legend">
          {RISK.map((r) => (
            <span key={r.label}>
              <i style={{ background: r.color }} />
              {r.label}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
