/**
 * @file frontend/src/pages/Dashboard/dashboardConfig.js
 * @description Predefined dashboard report list and matrix row/column configuration.
 */

import {
  BarChart3,
  Calendar,
  CalendarDays,
  CalendarRange,
  ChartNoAxesColumn,
  Layers3,
  Users,
} from "lucide-react";


export const reports = [
  { key: "daily", label: "Daily report", icon: Calendar, help: "7 days · grouped by date" },
  { key: "weekly", label: "Weekly Report", icon: CalendarRange, help: "4 weeks · grouped by week" },
  {
    key: "monthly",
    label: "Monthly Report",
    icon: CalendarDays,
    help: "3 months · grouped by month",
  },
  {
    key: "yearly",
    label: "Yearly Report",
    icon: ChartNoAxesColumn,
    help: "2 years · grouped by year",
  },
  {
    key: "daily-category",
    label: "Daily report by Category",
    icon: Layers3,
    help: "7 days · date + category",
  },
  {
    key: "weekly-category",
    label: "Weekly report by Category",
    icon: Layers3,
    help: "4 weeks · week + category",
  },
  {
    key: "monthly-category",
    label: "Monthly report by Category",
    icon: Layers3,
    help: "3 months · month + category",
  },
  {
    key: "yearly-category",
    label: "Yearly report by Category",
    icon: Layers3,
    help: "2 years · year + category",
  },
  {
    key: "daily-survivor",
    label: "Daily report by Survivor",
    icon: Users,
    help: "7 days · date + survivor",
  },
  {
    key: "weekly-survivor",
    label: "Weekly report by Survivor",
    icon: Users,
    help: "4 weeks · week + survivor",
  },
  {
    key: "monthly-survivor",
    label: "Monthly report by Survivor",
    icon: Users,
    help: "3 months · month + survivor",
  },
  {
    key: "yearly-survivor",
    label: "Yearly report by Survivor",
    icon: Users,
    help: "2 years · year + survivor",
  },
  {
    key: "daily-survivor-category",
    label: "Daily report Survivor vs Category",
    icon: BarChart3,
    help: "7 days · date + survivor + category",
  },
  {
    key: "weekly-survivor-category",
    label: "Weekly report Survivor vs Category",
    icon: BarChart3,
    help: "4 weeks · week + survivor + category",
  },
  {
    key: "monthly-survivor-category",
    label: "Monthly report Survivor vs Category",
    icon: BarChart3,
    help: "3 months · month + survivor + category",
  },
  {
    key: "yearly-survivor-category",
    label: "Yearly report Survivor vs Category",
    icon: BarChart3,
    help: "2 years · year + survivor + category",
  },
];

export const MATRIX_ROWS = [
  { id: "general", label: "General", suffix: "", icon: Calendar },
  { id: "category", label: "by Category", suffix: "-category", icon: Layers3 },
  { id: "survivor", label: "by Survivor", suffix: "-survivor", icon: Users },
  {
    id: "survivor-category",
    label: "Survivor vs Category",
    suffix: "-survivor-category",
    icon: BarChart3,
  },
];

export const MATRIX_COLS = [
  { id: "daily", label: "Daily", sub: "7 days" },
  { id: "weekly", label: "Weekly", sub: "4 weeks" },
  { id: "monthly", label: "Monthly", sub: "3 months" },
  { id: "yearly", label: "Yearly", sub: "2 years" },
];

export function asArray(value) {
  return Array.isArray(value) ? value : [];
}

export function getDashboardReports() {
  return reports;
}

