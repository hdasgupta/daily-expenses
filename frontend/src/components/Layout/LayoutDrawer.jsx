/**
 * @file frontend/src/components/Layout/LayoutDrawer.jsx
 * @description Collapsible grouped navigation drawer with offline state handling.
 */

import React from "react";
import { ChevronRight, Folder, FolderOpen, KeyRound } from "lucide-react";

export default function LayoutDrawer({
  collapsedGroups,
  collapsibleEnabled,
  drawerRef,
  groupedNavigation,
  isNavItemActive,
  navigate,
  open,
  setOpen,
  showNoOfflinePagesState,
  toggleGroup,
}) {
  return (
      <aside ref={drawerRef} className={`navigation-drawer ${open ? "open" : ""}`}>
        <div className="drawer-title">Navigation</div>

        <div className="drawer-tree-root">
          {showNoOfflinePagesState ? (
            <div
              className="muted"
              style={{
                padding: "16px 12px",
                fontSize: "0.88rem",
                lineHeight: 1.5,
                textAlign: "center",
              }}
            >
              You have no page to show in offline mode.
            </div>
          ) : null}
          {groupedNavigation.map((groupEntry) => {
            const isCollapsed = collapsibleEnabled && Boolean(collapsedGroups[groupEntry.group]);
            return (
              <div key={groupEntry.group} className="drawer-group">
                <button
                  type="button"
                  className="drawer-section-toggle drawer-folder-row"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggleGroup(groupEntry.group)}
                >
                  <span className="drawer-folder-label">
                    <ChevronRight
                      size={14}
                      className={`drawer-chevron${!isCollapsed ? " is-open" : ""}`}
                    />
                    {isCollapsed ? (
                      <Folder size={15} className="drawer-folder-icon" />
                    ) : (
                      <FolderOpen size={15} className="drawer-folder-icon" />
                    )}
                    <span>{groupEntry.group}</span>
                  </span>
                </button>
                <div
                  className={`drawer-collapse${!isCollapsed ? " is-open" : ""}`}
                  aria-hidden={isCollapsed}
                >
                  <div className="drawer-collapse-inner">
                    {(() => {
                      const directItems = groupEntry.items.filter((it) => !it.subGroup);
                      const subGroupMap = new Map();
                      for (const it of groupEntry.items) {
                        if (!it.subGroup) continue;
                        if (!subGroupMap.has(it.subGroup)) subGroupMap.set(it.subGroup, []);
                        subGroupMap.get(it.subGroup).push(it);
                      }
                      return (
                        <div className="drawer-tree-children">
                          {directItems.map((item) => {
                            const Icon = item.icon;
                            return (
                              <button
                                key={item.path}
                                type="button"
                                className={`drawer-tree-leaf${isNavItemActive(item) ? " active" : ""}`}
                                tabIndex={isCollapsed ? -1 : 0}
                                onClick={() => navigate(item.path)}
                              >
                                <Icon size={16} className="drawer-leaf-icon" />
                                <span>{item.label}</span>
                              </button>
                            );
                          })}
                          {Array.from(subGroupMap.entries()).map(([subName, subItems]) => {
                            const subKey = `${groupEntry.group}:${subName}`;
                            const isSubCollapsed = collapsibleEnabled && Boolean(collapsedGroups[subKey]);
                            return (
                              <div key={subKey} className="drawer-subgroup">
                                <button
                                  type="button"
                                  className="drawer-section-toggle drawer-subsection-toggle drawer-folder-row"
                                  aria-expanded={!isSubCollapsed}
                                  onClick={() => toggleGroup(subKey)}
                                >
                                  <span className="drawer-folder-label">
                                    <ChevronRight
                                      size={13}
                                      className={`drawer-chevron${!isSubCollapsed ? " is-open" : ""}`}
                                    />
                                    {isSubCollapsed ? (
                                      <Folder size={14} className="drawer-folder-icon" />
                                    ) : (
                                      <FolderOpen size={14} className="drawer-folder-icon" />
                                    )}
                                    <span>{subName}</span>
                                  </span>
                                </button>
                                <div
                                  className={`drawer-collapse${!isSubCollapsed ? " is-open" : ""}`}
                                  aria-hidden={isSubCollapsed}
                                >
                                  <div className="drawer-collapse-inner">
                                    <div className="drawer-tree-children is-sub">
                                      {subItems.map((item) => {
                                        const Icon = item.icon;
                                        return (
                                          <button
                                            key={item.path}
                                            type="button"
                                            className={`drawer-tree-leaf drawer-subitem${isNavItemActive(item) ? " active" : ""}`}
                                            tabIndex={isCollapsed || isSubCollapsed ? -1 : 0}
                                            onClick={() => navigate(item.path)}
                                          >
                                            <Icon size={15} className="drawer-leaf-icon" />
                                            <span>{item.label}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="drawer-foot">
          <KeyRound size={15} />
          Permission-based access
        </div>
      </aside>
  );
}
