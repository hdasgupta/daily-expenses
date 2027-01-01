/**
 * @file frontend/src/components/Layout/LayoutSettingsModal.jsx
 * @description User settings modal (themes, holiday theme, global location lock, animations, haptics, pagination, gestures, minimal view).
 */

import React from "react";
import { MapPin, Maximize2, Minimize2, PauseCircle, PlayCircle, Settings } from "lucide-react";
import Modal from "../Modal/Modal";
import { setHapticsEnabled as applyHapticsEnabled } from "../../hooks/useHapticsPreference";
import { api } from "../../lib/api";
import {
  getUserRestrictedLocationIds,
  setGlobalLocationFilter,
} from "../../hooks/useGlobalLocationFilter";
import { triggerHaptic } from "../../lib/haptics";
import { BASE_THEME_GROUPS } from "./navConfig";

export default function LayoutSettingsModal({
  activeBaseTheme,
  activeHolidayTheme,
  animationsEnabled,
  autoUpdateEnabled,
  collapsibleEnabled,
  compatibleHolidayThemes,
  gesturesEnabled,
  globalLocation,
  hapticsEnabled,
  holidayActive,
  isMinimalPagesActive,
  paginationEnabled,
  rajaVisible,
  setAnimationsEnabled,
  setAutoUpdateEnabled,
  setCollapsibleEnabled,
  setGesturesEnabledState,
  setHapticsEnabledState,
  setHolidayThemeId,
  setMinimalPages,
  setPaginationEnabledState,
  setRajaVisible,
  setSettingsOpen,
  setThemeId,
  settingsLocations,
  settingsOpen,
  themeId,
  user,
}) {
  return (
      <Modal
        open={settingsOpen}
        title="Settings"
        onClose={() => setSettingsOpen(false)}
        footer={
          <button
            className="primary"
            type="button"
            onClick={() => setSettingsOpen(false)}
          >
            Done
          </button>
        }
      >
        <div className="settings-modal-list">
          <div className="settings-row settings-theme-section">
            <div className="settings-row-info">
              <strong>Location Filter</strong>
              <small className="settings-hint">
                {getUserRestrictedLocationIds(user).length === 1
                  ? "Your account is restricted to 1 location; it is selected by default."
                  : "Select a location to lock all pages to that location (disables page location dropdowns/tabs and GPS)."}
              </small>
            </div>
            <div className="settings-location-tabs" role="tablist" aria-label="Location Filter">
              {(() => {
                const restrictedIds = getUserRestrictedLocationIds(user);
                const allowedSet = new Set(restrictedIds.map(String));
                const isSingleRestricted = restrictedIds.length === 1;
                const saveLocationChoice = (id, name) => {
                  const nextLoc = setGlobalLocationFilter({ id, name }, { userId: user?.id });
                  if (user?.id) {
                    api("/me/ui-preferences", {
                      method: "PUT",
                      body: JSON.stringify({
                        preferences: { globalLocationFilter: { id: nextLoc.id, name: nextLoc.name } },
                      }),
                      silent: true,
                    }).catch(() => {});
                  }
                };
                return (
                  <>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={!globalLocation.isLocked}
                      disabled={isSingleRestricted}
                      className={`settings-location-tab${!globalLocation.isLocked ? " active" : ""}`}
                      onClick={() => {
                        if (isSingleRestricted) return;
                        saveLocationChoice("", "All");
                      }}
                    >
                      All
                    </button>
                    {settingsLocations.map((loc) => {
                      const locIdStr = String(loc.id);
                      const isAllowed = allowedSet.size === 0 || allowedSet.has(locIdStr);
                      const isSelected = globalLocation.isLocked && globalLocation.id === locIdStr;
                      const isDisabled = isSingleRestricted ? !isSelected : !isAllowed;
                      return (
                        <button
                          key={locIdStr}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          disabled={isDisabled}
                          className={`settings-location-tab${isSelected ? " active" : ""}`}
                          onClick={() => {
                            if (isSingleRestricted || !isAllowed) return;
                            saveLocationChoice(locIdStr, loc.name);
                          }}
                        >
                          {loc.name}
                        </button>
                      );
                    })}
                  </>
                );
              })()}
            </div>
          </div>
          <div className="settings-row settings-theme-section">
            <div className="settings-row-info">
              <strong>Everyday Theme</strong>
              <span>Choose one high-contrast Light or Dark theme for regular days.</span>
            </div>
            <div className="settings-theme-groups" role="radiogroup" aria-label="Everyday theme">
              {BASE_THEME_GROUPS.map((group) => (
                <div key={group.mode} className="settings-theme-group">
                  <span className="settings-theme-group-label">{group.label}</span>
                  <div className="settings-theme-grid">
                    {group.options.map((opt) => {
                      const active = themeId === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`settings-theme-chip${active ? " active" : ""}`}
                          onClick={() => setThemeId(opt.id)}
                        >
                          <span
                            className="settings-theme-swatch"
                            style={{ background: opt.swatch }}
                            aria-hidden="true"
                          />
                          <span>{opt.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="settings-row settings-theme-section">
            <div className="settings-row-info">
              <strong>Holiday &amp; Sunday Theme</strong>
              <span>
                {holidayActive
                  ? "Active today — applied automatically on Sundays and holidays."
                  : "Applies automatically on Sundays and holidays only."}
              </span>
            </div>
            <div className="settings-theme-groups" role="radiogroup" aria-label="Holiday and Sunday theme">
              <div className="settings-theme-group">
                <span className="settings-theme-group-label">
                  {activeBaseTheme.dark ? "Dark Holiday" : "Light Holiday"}
                </span>
                <div className="settings-theme-grid">
                  {compatibleHolidayThemes.map((opt) => {
                    const active = activeHolidayTheme.id === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`settings-theme-chip${active ? " active" : ""}`}
                        onClick={() => setHolidayThemeId(opt.id)}
                      >
                        <span
                          className="settings-theme-swatch"
                          style={{ background: opt.swatch }}
                          aria-hidden="true"
                        />
                        <span>{opt.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Animations</strong>
              <span>Start or stop UI transitions and motion effects.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Animations">
              <button
                type="button"
                className={animationsEnabled ? "active" : ""}
                onClick={() => setAnimationsEnabled(true)}
                aria-pressed={animationsEnabled}
              >
                <PlayCircle size={15} />
                <span>Start</span>
              </button>
              <button
                type="button"
                className={!animationsEnabled ? "active" : ""}
                onClick={() => setAnimationsEnabled(false)}
                aria-pressed={!animationsEnabled}
              >
                <PauseCircle size={15} />
                <span>Stop</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Collapsibility</strong>
              <span>Allow or disable collapsing sections and menus across the app.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Collapsibility">
              <button
                type="button"
                className={collapsibleEnabled ? "active" : ""}
                onClick={() => setCollapsibleEnabled(true)}
                aria-pressed={collapsibleEnabled}
              >
                <Minimize2 size={15} />
                <span>Collapsible</span>
              </button>
              <button
                type="button"
                className={!collapsibleEnabled ? "active" : ""}
                onClick={() => setCollapsibleEnabled(false)}
                aria-pressed={!collapsibleEnabled}
              >
                <Maximize2 size={15} />
                <span>Non-collapsible</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Gestures</strong>
              <span>Enable or pause swipe, long-press pagination, pinch zoom, and magnifier gestures.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Gestures">
              <button
                type="button"
                className={gesturesEnabled ? "active" : ""}
                onClick={() => setGesturesEnabledState(true)}
                aria-pressed={gesturesEnabled}
              >
                <PlayCircle size={15} />
                <span>Active</span>
              </button>
              <button
                type="button"
                className={!gesturesEnabled ? "active" : ""}
                onClick={() => setGesturesEnabledState(false)}
                aria-pressed={!gesturesEnabled}
              >
                <PauseCircle size={15} />
                <span>Paused</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Haptic Feedback</strong>
              <span>
                Trigger subtle vibration on Android for key actions like purchases, stock-outs, and
                Undo.
              </span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Haptic Feedback">
              <button
                type="button"
                className={hapticsEnabled ? "active" : ""}
                onClick={() => {
                  setHapticsEnabledState(true);
                  applyHapticsEnabled(true);
                  triggerHaptic("light");
                }}
                aria-pressed={hapticsEnabled}
              >
                <PlayCircle size={15} />
                <span>On</span>
              </button>
              <button
                type="button"
                className={!hapticsEnabled ? "active" : ""}
                onClick={() => {
                  setHapticsEnabledState(false);
                  applyHapticsEnabled(false);
                }}
                aria-pressed={!hapticsEnabled}
              >
                <PauseCircle size={15} />
                <span>Off</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Pagination</strong>
              <span>Paginate lists or show all items at once without pagination.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Pagination">
              <button
                type="button"
                className={paginationEnabled ? "active" : ""}
                onClick={() => setPaginationEnabledState(true)}
                aria-pressed={paginationEnabled}
              >
                <Minimize2 size={15} />
                <span>Paginated</span>
              </button>
              <button
                type="button"
                className={!paginationEnabled ? "active" : ""}
                onClick={() => setPaginationEnabledState(false)}
                aria-pressed={!paginationEnabled}
              >
                <Maximize2 size={15} />
                <span>Show all</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Raja Chatbot</strong>
              <span>Show or hide the floating Raja assistant button.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Raja Chatbot">
              <button
                type="button"
                className={rajaVisible ? "active" : ""}
                onClick={() => setRajaVisible(true)}
                aria-pressed={rajaVisible}
              >
                <PlayCircle size={15} />
                <span>Show</span>
              </button>
              <button
                type="button"
                className={!rajaVisible ? "active" : ""}
                onClick={() => setRajaVisible(false)}
                aria-pressed={!rajaVisible}
              >
                <PauseCircle size={15} />
                <span>Hide</span>
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <strong>Auto Update</strong>
              <span>Automatically check for and download new Android APK updates on startup.</span>
            </div>
            <div className="settings-segmented" role="group" aria-label="Auto Update">
              <button
                type="button"
                className={autoUpdateEnabled ? "active" : ""}
                onClick={() => setAutoUpdateEnabled(true)}
                aria-pressed={autoUpdateEnabled}
              >
                <PlayCircle size={15} />
                <span>Active</span>
              </button>
              <button
                type="button"
                className={!autoUpdateEnabled ? "active" : ""}
                onClick={() => setAutoUpdateEnabled(false)}
                aria-pressed={!autoUpdateEnabled}
              >
                <PauseCircle size={15} />
                <span>Stopped</span>
              </button>
            </div>
          </div>

          {user?.id ? (
            <div className="settings-row">
              <div className="settings-row-info">
                <strong>Page View</strong>
                <span>
                  {isMinimalPagesActive
                    ? "Showing configured minimal pages. Switch to All pages to restore normal view."
                    : "Switch between configured minimal pages or all pages for your role."}
                </span>
              </div>
              <div className="settings-segmented" role="group" aria-label="Page View">
                <button
                  type="button"
                  className={isMinimalPagesActive ? "active" : ""}
                  onClick={() => setMinimalPages(true)}
                  aria-pressed={isMinimalPagesActive}
                >
                  <Minimize2 size={15} />
                  <span>Minimal pages</span>
                </button>
                <button
                  type="button"
                  className={!isMinimalPagesActive ? "active" : ""}
                  onClick={() => setMinimalPages(false)}
                  aria-pressed={!isMinimalPagesActive}
                >
                  <Maximize2 size={15} />
                  <span>All pages</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </Modal>
  );
}
