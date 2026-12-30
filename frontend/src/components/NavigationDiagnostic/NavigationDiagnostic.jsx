/**
 * @file frontend/src/components/NavigationDiagnostic/NavigationDiagnostic.jsx
 * @description Fallback diagnostic screen when no route component resolves for an authenticated user.
 */

import React from "react";
import Loader from "../Loader/Loader";
import Toast from "../Toast/Toast";
import ScreenMagnifier from "../ScreenMagnifier/ScreenMagnifier";
import MandatoryFieldFeedback from "../MandatoryFieldFeedback/MandatoryFieldFeedback";
import { clearStoredAuthenticatedPath } from "../../lib/navigationHistory";

export default function NavigationDiagnostic({
  path,
  user,
  permissions,
  allowedItems,
  rawMe,
  setUser,
  setRawMe,
  setPath,
}) {
  return (
      <>
        <Loader />
        <Toast />
        <ScreenMagnifier />
        <MandatoryFieldFeedback />

        <div className="auth-loading">
          <div
            className="card"
            style={{
              maxWidth: "900px",
              margin: "20px auto",
            }}
          >
            <h2>Navigation diagnostic</h2>

            <p>The application received the following user data:</p>

            <pre
              style={{
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                fontSize: "12px",
                textAlign: "left",
                padding: "12px",
                borderRadius: "8px",
                background: "rgba(127,127,127,0.12)",
              }}
            >
              {JSON.stringify(rawMe, null, 2)}
            </pre>

            <h3>Normalized permissions</h3>

            <pre
              style={{
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                fontSize: "12px",
                textAlign: "left",
                padding: "12px",
                borderRadius: "8px",
                background: "rgba(127,127,127,0.12)",
              }}
            >
              {JSON.stringify(permissions, null, 2)}
            </pre>

            <h3>Navigation items</h3>

            <pre
              style={{
                whiteSpace: "pre-wrap",
                overflowWrap: "anywhere",
                fontSize: "12px",
                textAlign: "left",
                padding: "12px",
                borderRadius: "8px",
                background: "rgba(127,127,127,0.12)",
              }}
            >
              {JSON.stringify(
                allowedItems.map((item) => ({
                  path: item.path,
                  permission: item.permission,
                })),
                null,
                2,
              )}
            </pre>

            <button
              className="primary"
              type="button"
              onClick={() => {
                localStorage.removeItem("token");

                clearStoredAuthenticatedPath();

                setUser(null);
                setRawMe(null);
                setPath("/");

                window.history.replaceState({}, "", "/");
              }}
            >
              Return to login
            </button>
          </div>
        </div>
      </>
  );
}
