/**
 * @file frontend/src/components/Layout/LayoutHeader.jsx
 * @description Compact top site header with menu toggle, page title, version/location badges, and account switcher.
 */

import React from "react";
import { ChevronDown, Download, LogOut, Plus, Settings } from "lucide-react";
import { APP_VERSION } from "../../lib/appVersion";
import { APP_ROLE_LABEL } from "../../lib/appRole";
import { MAX_ACCOUNTS } from "../../lib/accountStore";
import RoleLogoBadge from "../RoleLogoBadge/RoleLogoBadge";
import { triggerManualUpdateCheck } from "../AppUpdatePrompt/AppUpdatePrompt";

export default function LayoutHeader({
  accountMenuOpen,
  accounts,
  activeAccountId,
  addAccount,
  apkDownload,
  currentPageName,
  fullName,
  globalLocation,
  headerRef,
  isOffline,
  logoSrc,
  logout,
  logoutAll,
  open,
  setAccountMenuOpen,
  setLogoSrc,
  setOpen,
  setRequirementsOpen,
  setSettingsOpen,
  switchAccount,
  user,
}) {
  return (
      <header ref={headerRef} className="site-header">
        <div className="top-header">
          <div className="top-header-badges">
            <button
              type="button"
              className="app-version-badge app-version-button"
              onClick={() => setRequirementsOpen(true)}
              title={`App version ${APP_VERSION} · View REQUIREMENTS.md`}
            >
              v{APP_VERSION}
            </button>
            <button
              type="button"
              className={`app-version-badge app-version-button app-location-badge${globalLocation.isLocked ? " is-locked" : ""}`}
              onClick={() => setSettingsOpen(true)}
              title={
                globalLocation.isLocked
                  ? `Location locked to ${globalLocation.name} · Click to change in Settings`
                  : "Location filter: All · Click to change in Settings"
              }
            >
              <span>{globalLocation.isLocked ? globalLocation.name : "All"}</span>
            </button>
          </div>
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
                <>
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
                    const accountRole = String(
                      account.role || account.user?.role || "",
                    ).trim();
                    const accountLabel = accountRole
                      ? `${accountName} (${accountRole})`
                      : accountName;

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
                          <strong>{accountLabel}</strong>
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
                      triggerManualUpdateCheck();
                    }}
                  >
                    <Download size={16} />
                    Check for app update
                  </button>

                  <button
                    className="account-menu-action"
                    type="button"
                    disabled={accounts.length >= MAX_ACCOUNTS}
                    title={
                      accounts.length >= MAX_ACCOUNTS
                        ? `Maximum of ${MAX_ACCOUNTS} logged-in accounts reached`
                        : undefined
                    }
                    onClick={() => {
                      if (accounts.length >= MAX_ACCOUNTS) return;
                      setAccountMenuOpen(false);
                      addAccount?.();
                    }}
                  >
                    <Plus size={16} />
                    {accounts.length >= MAX_ACCOUNTS
                      ? `Max ${MAX_ACCOUNTS} accounts reached`
                      : "Add another account"}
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
                </>
              ) : null}
            </div>

            <span className="role-pill">{user?.role || ""}</span>

            <button
              className="header-button"
              type="button"
              onClick={() => setSettingsOpen(true)}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={17} />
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
                      <RoleLogoBadge size="sm" />
          </div>

          <div className="brand-copy">
            <strong
              title={
                import.meta.env.VITE_ORGANIZATION_NAME || "West Bengal Forum for Mental Health"
              }
            >
              {import.meta.env.VITE_ORGANIZATION_NAME || "West Bengal Forum for Mental Health"}
            </strong>

            <span>
              {(() => {
                const baseTitle = APP_ROLE_LABEL ? `Daily Expenses ${APP_ROLE_LABEL}` : "Daily Expenses";
                const appTitle = isOffline ? `${baseTitle} (Offline)` : baseTitle;
                return currentPageName ? `${appTitle} · ${currentPageName}` : appTitle;
              })()}
            </span>
          </div>
        </div>
        {apkDownload.downloading ? (
          <div
            className="header-apk-progress"
            role="progressbar"
            aria-label={
              apkDownload.version
                ? `Downloading app update v${apkDownload.version}`
                : "Downloading app update"
            }
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={
              apkDownload.percent >= 0
                ? Math.min(100, Math.max(0, Math.round(apkDownload.percent)))
                : undefined
            }
            title={
              apkDownload.percent >= 0
                ? `Downloading update${apkDownload.version ? ` v${apkDownload.version}` : ""} (${Math.round(apkDownload.percent)}%)`
                : `Downloading update${apkDownload.version ? ` v${apkDownload.version}` : ""}…`
            }
          >
            <div
              className={`header-apk-progress-fill${apkDownload.percent < 0 ? " is-indeterminate" : ""}`}
              style={
                apkDownload.percent >= 0
                  ? { width: `${Math.min(100, Math.max(0, apkDownload.percent))}%` }
                  : undefined
              }
            />
          </div>
        ) : null}
      </header>
  );
}
