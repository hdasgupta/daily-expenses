import React from "react";
import { Calendar, CalendarDays, CalendarRange, Clock, IndianRupee, ArrowRight } from "lucide-react";

const PERIOD_CARDS = [
  {
    key: "daily",
    path: "/recipe-cost/daily",
    title: "Daily Recipe Cost",
    subtitle: "Last 7 days analysis",
    description:
      "Day-by-day average recipe cost across Breakfast, Lunch, Evening Snacks, and Dinner for the last 7 days.",
    icon: Clock,
  },
  {
    key: "weekly",
    path: "/recipe-cost/weekly",
    title: "Weekly Recipe Cost",
    subtitle: "Last 4 weeks analysis",
    description:
      "Sunday–Saturday weekly breakdown of diet-timing averages, stacked bar chart, and recipe drilldowns for the last 4 weeks.",
    icon: CalendarDays,
  },
  {
    key: "monthly",
    path: "/recipe-cost/monthly",
    title: "Monthly Recipe Cost",
    subtitle: "Last 3 months analysis",
    description:
      "Month-by-month average daily recipe cost and meal-timing breakdown across the last 3 months.",
    icon: Calendar,
  },
  {
    key: "yearly",
    path: "/recipe-cost/yearly",
    title: "Yearly Recipe Cost",
    subtitle: "Last 2 years analysis",
    description:
      "Year-over-year average daily recipe cost and diet-timing comparison across the last 2 years.",
    icon: CalendarRange,
  },
];

export default function RecipeCostHub({ navigate }) {
  return (
    <section>
      <div className="page-heading">
        <div>
          <h1 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <IndianRupee size={22} />
            Recipe Cost
          </h1>
          <p>
            Select a time range to view stacked diet-timing cost charts, period breakdowns, and
            recipe-level drilldowns.
          </p>
        </div>
      </div>

      <div className="dashboard-report-list">
        {PERIOD_CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              className="card"
              onClick={() => navigate(card.path)}
              style={{
                textAlign: "left",
                cursor: "pointer",
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: 10,
                padding: 18,
                transition: "transform 0.12s ease, box-shadow 0.12s ease",
              }}
            >
              <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
                <div>
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      fontWeight: 700,
                      fontSize: "1.05rem",
                      color: "var(--text)",
                    }}
                  >
                    <Icon size={18} style={{ color: "var(--primary)" }} />
                    <span>{card.title}</span>
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <span className="chip" style={{ fontSize: "0.78rem" }}>
                      {card.subtitle}
                    </span>
                  </div>
                </div>
                <ArrowRight size={18} style={{ color: "var(--primary)", flexShrink: 0, marginTop: 2 }} />
              </div>
              <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.9rem", lineHeight: 1.45 }}>
                {card.description}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
