import React, { Suspense, lazy, useEffect, useState } from "react";
import { APP_VERSION } from "../lib/appVersion";

class VoiceErrorBoundary extends React.Component {
  state = { hasError: false };
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

const VoiceAssistant = lazy(async () => {
  try {
    return await import("./VoiceAssistant");
  } catch (err) {
    const msg = String(err?.message || err || "").toLowerCase();
    if (
      (msg.includes("dynamically imported module") || msg.includes("loading chunk")) &&
      typeof window !== "undefined"
    ) {
      try {
        const key = "daily-expenses:chunk-reload-at";
        const last = Number(sessionStorage.getItem(key) || 0);
        if (!last || Date.now() - last > 10000) {
          sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
          return new Promise(() => {});
        }
      } catch {}
    }
    throw err;
  }
});
import {
  ChevronDown,
  ClipboardList,
  BarChart3,
  BookOpen,
  Utensils,
  Database,
  FileBarChart,
  FileSpreadsheet,
  FolderUp,
  Gauge,
  IndianRupee,
  KeyRound,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Package,
  Plus,
  RefreshCw,
  Sun,
  Tags,
  TrendingUp,
  UserRound,
  Users,
  X,
} from "lucide-react";

const navItems = [
  {
    group: "Add Data",
    path: "/marketing-list",
    label: "Marketing list",
    icon: ClipboardList,
    permission: "add-expense",
  },
  {
    group: "Add Data",
    path: "/add-expense",
    label: "Add Expense",
    icon: IndianRupee,
    permission: "add-expense",
  },
  {
    group: "Add Data",
    path: "/inventory",
    label: "Inventory",
    icon: Package,
    permission: "add-expense",
  },
  {
    group: "Diet Chart",
    path: "/food-chart",
    label: "Food Chart",
    icon: Utensils,
    permission: "add-expense",
  },
  {
    group: "Diet Chart",
    path: "/recipe-master",
    label: "Recipe Master",
    icon: BookOpen,
    permission: "add-expense",
  },
  {
    group: "Manipulation",
    path: "/report",
    label: "Reports",
    icon: FileBarChart,
    permission: "report",
  },
  {
    group: "Manipulation",
    path: "/dashboard",
    label: "Dashboard",
    icon: Gauge,
    permission: "dashboard",
  },
  {
    group: "Manipulation",
    path: "/price-trend",
    label: "Price Trend",
    icon: TrendingUp,
    permission: "dashboard",
  },
  {
    group: "Manipulation",
    path: "/order-frequency",
    label: "Order Frequency",
    icon: BarChart3,
    permission: "dashboard",
  },
  {
    group: "Job",
    path: "/job-status",
    label: "Job status",
    icon: RefreshCw,
    permission: "job-status",
  },
  { group: "Metadata", path: "/add-item", label: "Add Items", icon: Tags, permission: "add-item" },
  {
    group: "Metadata",
    path: "/add-unit",
    label: "Add units",
    icon: Database,
    permission: "add-unit",
  },
  {
    group: "Metadata",
    path: "/add-survivor",
    label: "Add Survivor",
    icon: Users,
    permission: "add-survivor",
  },
  {
    group: "Metadata",
    path: "/marketing-locations",
    label: "Add location",
    icon: MapPin,
    permission: "add-expense",
  },
  {
    group: "Bulk upload",
    path: "/bulk-upload-categories-items",
    label: "Bulk upload categories/items",
    icon: FolderUp,
    permission: "bulk-upload-categories-items",
  },
  {
    group: "Bulk upload",
    path: "/bulk-upload-expenses",
    label: "Bulk upload expenses",
    icon: FileSpreadsheet,
    permission: "bulk-upload-expenses",
  },
  {
    group: "Administration",
    path: "/add-user",
    label: "Add users",
    icon: UserRound,
    permission: "add-user",
  },
];

function normalizePermissions(permissions) {
  if (Array.isArray(permissions)) {
    return permissions
      .flatMap((permission) => {
        if (typeof permission !== "string") {
          return [];
        }

        return permission
          .replace(/^\{|\}$/g, "")
          .split(",")
          .map((value) => value.replace(/^"|"$/g, ""));
      })
      .map((permission) => permission.trim())
      .filter(Boolean);
  }

  if (typeof permissions === "string") {
    let value = permissions.trim();

    /*
     * PostgreSQL text[] representation:
     * {add-expense,add-item,report}
     */
    if (value.startsWith("{") && value.endsWith("}")) {
      value = value.slice(1, -1);
    }

    /*
     * JSON array representation:
     * ["add-expense","report"]
     */
    if (value.startsWith("[") && value.endsWith("]")) {
      try {
        const parsed = JSON.parse(value);

        if (Array.isArray(parsed)) {
          return normalizePermissions(parsed);
        }
      } catch {
        // Continue with normal parsing.
      }
    }

    return value
      .split(/[,\s]+/)
      .map((permission) =>
        permission
          .trim()
          .replace(/^\{|\}$/g, "")
          .replace(/^"|"$/g, ""),
      )
      .filter(Boolean);
  }

  if (permissions && typeof permissions === "object") {
    if (Array.isArray(permissions.permissions)) {
      return normalizePermissions(permissions.permissions);
    }

    return Object.entries(permissions)
      .filter(([, enabled]) => enabled === true)
      .map(([permission]) => permission.trim())
      .filter(Boolean);
  }

  return [];
}

export function getNavigationItems(permissions) {
  const normalized = normalizePermissions(permissions);

  return navItems.filter((item) => normalized.includes(item.permission));
}

function resolveOrganizationLogoUrl(rawUrl) {
  const cleaned = String(rawUrl || "")
    .trim()
    .replace(/^['"]+|['"]+$/g, "")
    .trim();
  if (!cleaned || cleaned === "undefined" || cleaned === "null") {
    return "/logo.png";
  }
  const driveMatch =
    cleaned.match(/drive\.google\.com\/file\/d\/([^/?#]+)/i) ||
    cleaned.match(/[?&]id=([^&#]+)/i);
  if (driveMatch && cleaned.includes("drive.google.com")) {
    return `https://drive.google.com/uc?export=view&id=${driveMatch[1]}`;
  }
  if (
    /^(https?:)?\/\//i.test(cleaned) ||
    cleaned.startsWith("data:") ||
    cleaned.startsWith("blob:") ||
    cleaned.startsWith("/")
  ) {
    return cleaned;
  }
  return `/${cleaned.replace(/^\.?\//, "")}`;
}

export default function Layout({
  user,
  path,
  navigate,
  logout,
  logoutAll,
  accounts = [],
  activeAccountId,
  switchAccount,
  addAccount,
  children,
}) {
  const [open, setOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [logoSrc, setLogoSrc] = useState(() =>
    resolveOrganizationLogoUrl(import.meta.env.VITE_ORGANIZATION_LOGO_URL),
  );

  const [dark, setDark] = useState(() => localStorage.getItem("theme") === "dark");

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);

    localStorage.setItem("theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    setOpen(false);
    setAccountMenuOpen(false);
  }, [path]);

  const toggleTheme = () => setDark((value) => !value);

  const navigationItems = getNavigationItems(user?.permissions);
  const fullName = String(
    user?.fullName ||
      user?.full_name ||
      user?.name ||
      [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
      [user?.first_name, user?.last_name].filter(Boolean).join(" ") ||
      "User",
  ).trim();

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="top-header">
          <span className="app-version-badge" title={`App version ${APP_VERSION}`}>
            v{APP_VERSION}
          </span>
          <div className="user-header">
            <div className="account-switcher">
              <button
                className="account-switcher-button"
                type="button"
                onClick={() => setAccountMenuOpen((value) => !value)}
                aria-expanded={accountMenuOpen}
                aria-label="Switch account"
              >
                <span className="account-avatar">{fullName.charAt(0).toUpperCase() || "U"}</span>
                <span className="account-switcher-text">
                  <strong>{fullName}</strong>
                  <small>{user?.email || "Current account"}</small>
                </span>
                <ChevronDown size={16} />
              </button>

              {accountMenuOpen ? (
                <div className="account-menu" role="menu">
                  <div className="account-menu-title">Accounts</div>

                  {accounts.map((account) => {
                    const accountName = String(
                      account.fullName ||
                        account.full_name ||
                        account.name ||
                        account.email ||
                        "User",
                    ).trim();

                    const isActive = account.id === activeAccountId;

                    return (
                      <button
                        key={account.id}
                        className={`account-menu-item ${isActive ? "active" : ""}`}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setAccountMenuOpen(false);
                          switchAccount?.(account.id);
                        }}
                      >
                        <span className="account-avatar small">
                          {accountName.charAt(0).toUpperCase() || "U"}
                        </span>
                        <span className="account-menu-details">
                          <strong>{accountName}</strong>
                          <small>{account.email}</small>
                        </span>
                        {isActive ? <span className="account-check">✓</span> : null}
                      </button>
                    );
                  })}

                  <div className="account-menu-divider" />

                  <button
                    className="account-menu-action"
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      addAccount?.();
                    }}
                  >
                    <Plus size={16} />
                    Add another account
                  </button>

                  <button
                    className="account-menu-action"
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      logout?.();
                    }}
                  >
                    <LogOut size={16} />
                    Sign out this account
                  </button>

                  {accounts.length > 1 ? (
                    <button
                      className="account-menu-action danger"
                      type="button"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        logoutAll?.();
                      }}
                    >
                      <LogOut size={16} />
                      Sign out all accounts
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <span className="role-pill">{user?.role || ""}</span>

            <button
              className="header-button"
              onClick={toggleTheme}
              title={dark ? "Light mode" : "Dark mode"}
            >
              {dark ? <Sun size={17} /> : <Moon size={17} />}

              <span>{dark ? "Light" : "Dark"}</span>
            </button>

            <button className="header-button" onClick={logout} title="Logout" aria-label="Logout">
              <LogOut size={17} />
            </button>
          </div>
        </div>

        <div
          className="brand-row"
          style={{
            position: "relative",
            zIndex: 2,
            paddingLeft: "64px",
          }}
        >
          <div className="brand-mark">
            <img
              src={logoSrc || "/logo.png"}
              width="36"
              height="36"
              alt="Organization"
              onError={(e) => {
                if (!e.currentTarget.src.endsWith("/logo.png")) {
                  setLogoSrc("/logo.png");
                }
              }}
            />
          </div>

          <div className="brand-copy">
            <strong title={import.meta.env.VITE_ORGANIZATION_NAME || "West Bengal Forum for Mental Health"}>
              {import.meta.env.VITE_ORGANIZATION_NAME || "West Bengal Forum for Mental Health"}
            </strong>

            <span>Daily Expenses</span>
          </div>
        </div>
      </header>

      <button
        className="drawer-toggle"
        onClick={() => setOpen((value) => !value)}
        title={open ? "Hide navigation" : "Show navigation"}
      >
        {open ? <X size={20} /> : <Menu size={20} />}
      </button>

      {open ? <div className="drawer-backdrop" onClick={() => setOpen(false)} /> : null}

      <aside className={`navigation-drawer ${open ? "open" : ""}`}>
        <div className="drawer-title">Navigation</div>

        {navigationItems.map((item, index) => {
          const Icon = item.icon;
          const startsGroup = index === 0 || navigationItems[index - 1].group !== item.group;

          return (
            <React.Fragment key={item.path}>
              {startsGroup ? <div className="drawer-section-title">{item.group}</div> : null}
              <button
                className={
                  path === item.path ||
                  (item.path === "/dashboard" && path.startsWith("/dashboard"))
                    ? "active"
                    : ""
                }
                onClick={() => navigate(item.path)}
              >
                <Icon size={18} />
                {item.label}
              </button>
            </React.Fragment>
          );
        })}

        <div className="drawer-foot">
          <KeyRound size={15} />
          Permission-based access
        </div>
      </aside>

      <main className="main-content">{children}</main>
      <VoiceErrorBoundary>
        <VoiceErrorBoundary>
        <Suspense fallback={null}>
          <VoiceAssistant user={user} path={path} navigate={navigate} onSetDark={setDark} />
      </Suspense>
      </VoiceErrorBoundary>
    </div>
  );
}
