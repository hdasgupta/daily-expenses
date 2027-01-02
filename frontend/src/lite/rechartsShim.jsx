/**
 * @file frontend/src/lite/rechartsShim.jsx
 * @description Pure lightweight SVG BarChart & LineChart replacement for recharts in Lite Mode APK.
 *              Implements the exact 12 symbols used across Reports, Dashboard, and Analytics pages.
 */

import React from "react";

const DEFAULT_COLORS = ["#0d9488", "#2563eb", "#f59e0b", "#dc2626", "#7c3aed", "#059669"];

export function ResponsiveContainer({ width = "100%", height = 260, children }) {
  const h = typeof height === "number" ? `${height}px` : height || "260px";
  return (
    <div style={{ width: width || "100%", height: h, minHeight: 160, position: "relative" }}>
      {children}
    </div>
  );
}

export function CartesianGrid() {
  return null;
}
export function XAxis() {
  return null;
}
export function YAxis() {
  return null;
}
export function Tooltip() {
  return null;
}
export function Legend() {
  return null;
}
export function LabelList() {
  return null;
}
export function Bar() {
  return null;
}
export function Line() {
  return null;
}

function collectSeries(children, targetType) {
  const series = [];
  let xKey = "name";
  let showLegend = false;
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === XAxis && child.props?.dataKey) {
      xKey = child.props.dataKey;
    } else if (child.type === Legend) {
      showLegend = true;
    } else if (child.type === targetType && child.props?.dataKey) {
      series.push({
        dataKey: child.props.dataKey,
        name: child.props.name || child.props.dataKey,
        color:
          child.props.fill ||
          child.props.stroke ||
          DEFAULT_COLORS[series.length % DEFAULT_COLORS.length],
      });
    }
  });
  return { series, xKey, showLegend };
}

function formatCompact(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 100000) return `${(v / 100000).toFixed(1)}L`;
  if (Math.abs(v) >= 1000) return `${(v / 1000).toFixed(1)}k`;
  return String(Math.round(v * 100) / 100);
}

export function BarChart({ data = [], children }) {
  const { series, xKey, showLegend } = collectSeries(children, Bar);
  const rows = Array.isArray(data) ? data : [];
  if (!rows.length || !series.length) {
    return <div className="muted" style={{ padding: 16, fontSize: 13 }}>No chart data</div>;
  }

  const maxVal = Math.max(
    1,
    ...rows.flatMap((r) => series.map((s) => Math.max(0, Number(r?.[s.dataKey]) || 0))),
  );
  const W = 600;
  const H = 220;
  const padL = 44;
  const padR = 12;
  const padT = 14;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const groupW = plotW / rows.length;
  const barW = Math.max(4, Math.min(28, (groupW * 0.76) / series.length));

  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", flex: 1, minHeight: 150 }}>
        {[0, 0.5, 1].map((t) => {
          const y = padT + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="currentColor" strokeOpacity="0.14" />
              <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="currentColor" opacity="0.65">
                {formatCompact(maxVal * t)}
              </text>
            </g>
          );
        })}
        {rows.map((row, idx) => {
          const gx = padL + idx * groupW + (groupW - barW * series.length) / 2;
          const label = String(row?.[xKey] ?? "").slice(0, 12);
          return (
            <g key={idx}>
              {series.map((s, sIdx) => {
                const val = Math.max(0, Number(row?.[s.dataKey]) || 0);
                const bh = (val / maxVal) * plotH;
                const x = gx + sIdx * barW;
                const y = padT + plotH - bh;
                return (
                  <rect key={s.dataKey} x={x} y={y} width={Math.max(2, barW - 2)} height={bh} rx="2" fill={s.color}>
                    <title>{`${label} — ${s.name}: ${val}`}</title>
                  </rect>
                );
              })}
              {rows.length <= 16 || idx % Math.ceil(rows.length / 10) === 0 ? (
                <text
                  x={padL + idx * groupW + groupW / 2}
                  y={H - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="currentColor"
                  opacity="0.72"
                >
                  {label}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      {showLegend ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center", fontSize: 11, paddingTop: 4 }}>
          {series.map((s) => (
            <span key={s.dataKey} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 9, height: 9, borderRadius: 2, background: s.color, display: "inline-block" }} />
              {s.name}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function LineChart({ data = [], children }) {
  const { series, xKey, showLegend } = collectSeries(children, Line);
  const rows = Array.isArray(data) ? data : [];
  if (!rows.length || !series.length) {
    return <div className="muted" style={{ padding: 16, fontSize: 13 }}>No chart data</div>;
  }

  const maxVal = Math.max(
    1,
    ...rows.flatMap((r) => series.map((s) => Math.max(0, Number(r?.[s.dataKey]) || 0))),
  );
  const W = 600;
  const H = 220;
  const padL = 44;
  const padR = 14;
  const padT = 14;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const stepX = rows.length > 1 ? plotW / (rows.length - 1) : 0;

  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column" }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", flex: 1, minHeight: 150 }}>
        {[0, 0.5, 1].map((t) => {
          const y = padT + plotH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="currentColor" strokeOpacity="0.14" />
              <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="currentColor" opacity="0.65">
                {formatCompact(maxVal * t)}
              </text>
            </g>
          );
        })}
        {series.map((s) => {
          const pts = rows.map((r, idx) => {
            const x = rows.length > 1 ? padL + idx * stepX : padL + plotW / 2;
            const val = Math.max(0, Number(r?.[s.dataKey]) || 0);
            const y = padT + plotH - (val / maxVal) * plotH;
            return { x, y, val, label: String(r?.[xKey] ?? "") };
          });
          const poly = pts.map((p) => `${p.x},${p.y}`).join(" ");
          return (
            <g key={s.dataKey}>
              <polyline fill="none" stroke={s.color} strokeWidth="2.2" points={poly} />
              {pts.map((p, i) => (
                <circle key={i} cx={p.x} cy={p.y} r="3" fill={s.color}>
                  <title>{`${p.label} — ${s.name}: ${p.val}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
        {rows.map((row, idx) => {
          if (rows.length > 10 && idx % Math.ceil(rows.length / 8) !== 0 && idx !== rows.length - 1) return null;
          const x = rows.length > 1 ? padL + idx * stepX : padL + plotW / 2;
          return (
            <text key={idx} x={x} y={H - 10} textAnchor="middle" fontSize="10" fill="currentColor" opacity="0.72">
              {String(row?.[xKey] ?? "").slice(0, 10)}
            </text>
          );
        })}
      </svg>
      {showLegend ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center", fontSize: 11, paddingTop: 4 }}>
          {series.map((s) => (
            <span key={s.dataKey} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
              <span style={{ width: 9, height: 9, borderRadius: 2, background: s.color, display: "inline-block" }} />
              {s.name}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
