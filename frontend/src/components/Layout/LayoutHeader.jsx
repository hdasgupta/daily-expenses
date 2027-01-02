/**
 * @file frontend/src/components/Layout/LayoutHeader.jsx
 * @description Compact top site header with menu toggle, page title, version/location badges, and account switcher.
 */

import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, LogOut, MapPin, Plus, Settings } from "lucide-react";
import { api } from "../../lib/api";
import { APP_VERSION } from "../../lib/appVersion";
import { APP_ROLE_LABEL, IS_LITE_APP } from "../../lib/appRole";
import { MAX_ACCOUNTS } from "../../lib/accountStore";
import {
  getUserRestrictedLocationIds,
  setGlobalLocationFilter,
} from "../../hooks/useGlobalLocationFilter";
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
  settingsLocations = [],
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
  const [locationMenuOpen, setLocationMenuOpen] = useState(false);
  const locationMenuRef = useRef(null);
  const isSingleRestricted = getUserRestrictedLocationIds(user).length === 1;

  useEffect(() => {
    if (!locationMenuOpen) return;
    const onPointerDown = (event) => {
      if (locationMenuRef.current && !locationMenuRef.current.contains(event.target)) {
        setLocationMenuOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") setLocationMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown, { passive: true });
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [locationMenuOpen]);

  const handleSelectLocation = (id, name) => {
    const nextLoc = setGlobalLocationFilter({ id, name }, { userId: user?.id });
    setLocationMenuOpen(false);
    api("/me/ui-preferences", {
      method: "PUT",
      silent: true,
      body: JSON.stringify({
        preferences: { globalLocationFilter: { id: nextLoc.id, name: nextLoc.name } },
      }),
    }).catch(() => {});
  };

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
            <div className="location-switcher" ref={locationMenuRef}>
              <button
                type="button"
                className={`app-version-badge app-version-button app-location-badge${globalLocation.isLocked ? " is-locked" : ""}`}
                onClick={() => {
                  if (isSingleRestricted) return;
                  setAccountMenuOpen(false);
                  setLocationMenuOpen((v) => !v);
                }}
                aria-expanded={locationMenuOpen}
                aria-haspopup="menu"
                aria-label="Change location"
                title={
                  isSingleRestricted
                    ? `Location locked to ${globalLocation.name} (restricted to 1 location)`
                    : globalLocation.isLocked
                      ? `Location: ${globalLocation.name} · Click to switch location`
                      : "Location: All · Click to switch location"
                }
              >
                <MapPin size={11} style={{ flexShrink: 0 }} />
                <span>{globalLocation.isLocked ? globalLocation.name : "All"}</span>
                {!isSingleRestricted ? <ChevronDown size={11} style={{ flexShrink: 0 }} /> : null}
              </button>

              {locationMenuOpen && !isSingleRestricted ? (
                <div className="location-menu" role="menu" aria-label="Select location">
                  <div className="location-menu-title">Location</div>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={!globalLocation.isLocked}
                    className={`location-menu-item${!globalLocation.isLocked ? " active" : ""}`}
                    onClick={() => handleSelectLocation("", "All")}
                  >
                    <span>All</span>
                    {!globalLocation.isLocked ? <span className="location-menu-check">✓</span> : null}
                  </button>
                  {settingsLocations
                    .filter((loc) => {
                      const restricted = getUserRestrictedLocationIds(user);
                      return restricted.length === 0 || restricted.includes(String(loc.id));
                    })
                    .map((loc) => {
                    const locIdStr = String(loc.id);
                    const isSelected = globalLocation.isLocked && globalLocation.id === locIdStr;
                    return (
                      <button
                        key={locIdStr}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isSelected}
                        className={`location-menu-item${isSelected ? " active" : ""}`}
                        onClick={() => handleSelectLocation(locIdStr, loc.name)}
                      >
                        <span>{loc.name}</span>
                        {isSelected ? <span className="location-menu-check">✓</span> : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </div>
          <div className="user-header">
            <div className="account-switcher">
              <button
                className="account-switcher-button"
                type="button"
                onClick={() => {
                  setLocationMenuOpen(false);
                  setAccountMenuOpen((value) => !value);
                }}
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

            {!IS_LITE_APP ? (
              <button
                className="header-button"
                type="button"
                onClick={() => setSettingsOpen(true)}
                title="Settings"
                aria-label="Settings"
              >
                <Settings size={17} />
              </button>
            ) : null}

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
