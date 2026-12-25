/**
 * @file frontend/src/pages/Login/Login.jsx
 * @description React page component for Login.
 * @exports Login
 */

import RoleLogoBadge from "../../components/RoleLogoBadge/RoleLogoBadge";
import React, { useEffect, useState } from "react";
import RequiredStar from "../../components/RequiredStar/RequiredStar";
import {
  ArrowLeft,
  KeyRound,
  LogIn,
  Moon,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import { api } from "../../lib/api";
import { APP_VERSION } from "../../lib/appVersion";
import RequirementsModal from "../../components/RequirementsModal/RequirementsModal";
import PasswordField from "../../components/PasswordField/PasswordField";
import {
  getSavedCredential,
  isCredentialVaultAvailable,
  saveCredential,
} from "../../lib/credentialVault";

function normalizePermissions(permissions) {
  if (Array.isArray(permissions)) {
    return permissions.map((permission) => String(permission || "").trim()).filter(Boolean);
  }

  if (typeof permissions === "string") {
    return permissions
      .split(",")
      .map((permission) => permission.trim())
      .filter(Boolean);
  }

  return [];
}

function normalizeUser(user) {
  if (!user || typeof user !== "object") return null;

  return {
    ...user,
    permissions: normalizePermissions(user.permissions),
  };
}

export default function Login({ onLogin, onCancel, initialPath, isAddingAccount = false }) {
  const [dark, setDark] = useState(() => {
    try {
      return localStorage.getItem("theme") === "dark";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.setAttribute("data-bs-theme", dark ? "dark" : "light");
      localStorage.setItem("theme", dark ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [dark]);
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [resetRequested, setResetRequested] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [credentialVaultAvailable, setCredentialVaultAvailable] = useState(false);
  const [loadingSavedCredential, setLoadingSavedCredential] = useState(false);
  const [requirementsOpen, setRequirementsOpen] = useState(() => {
    try {
      return window.localStorage.getItem("ui:requirements_modal_open") === "true";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      if (requirementsOpen) {
        window.localStorage.setItem("ui:requirements_modal_open", "true");
      } else {
        window.localStorage.removeItem("ui:requirements_modal_open");
      }
    } catch {
      // ignore storage errors
    }
  }, [requirementsOpen]);

  useEffect(() => {
    setCredentialVaultAvailable(isCredentialVaultAvailable());
  }, []);

  const useSavedCredential = async () => {
    setMessage("");
    setError("");
    setLoadingSavedCredential(true);

    try {
      const credential = await getSavedCredential();

      if (!credential) {
        setMessage(
          "No saved login credential was selected. You can enter your credentials manually.",
        );
        return;
      }

      setEmail(credential.username);
      setPassword(credential.password);
      setMessage("Saved credentials filled. Tap Login to continue.");
    } catch {
      setError("Unable to retrieve the saved login credential.");
    } finally {
      setLoadingSavedCredential(false);
    }
  };

  const submitLogin = async (event) => {
    event.preventDefault();
    setMessage("");
    setError("");

    try {
      const result = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
        loadingMessage: "Signing you in…",
      });

      localStorage.setItem("token", result.token);

      // Save the successfully authenticated username/password in the
      // Android Credential Manager. This is Android-only and does not
      // affect the existing web login flow.
      saveCredential(email.trim(), password);

      // Use the user returned by login when available. If the backend response
      // does not include it, load the authenticated account from /me.
      let loggedInUser = result?.user;

      if (!loggedInUser) {
        loggedInUser = await api("/me", {
          loadingMessage: "Loading your account…",
          silent: true,
          silentToast: true,
        });
      }

      const normalizedUser = normalizeUser(loggedInUser);

      // Some deployments may return the login user without permissions.
      // Refresh once from /me so Capacitor receives the same account shape
      // as the web application before routing to a module.
      if (!normalizedUser?.permissions?.length) {
        try {
          const refreshedUser = normalizeUser(
            await api("/me", {
              loadingMessage: "Loading your account…",
              silent: true,
              silentToast: true,
            }),
          );

          if (refreshedUser) {
            loggedInUser = refreshedUser;
          }
        } catch {
          // Keep the successful login response. App.jsx will handle an
          // account that genuinely has no assigned permissions.
        }
      }

      await onLogin(normalizeUser(loggedInUser));
    } catch (err) {
      setError(err.message);
    }
  };

  const requestOtp = async (event) => {
    event.preventDefault();
    setMessage("");
    setError("");

    try {
      const result = await api("/auth/request-reset", {
        method: "POST",
        body: JSON.stringify({ email }),
        loadingMessage: "Sending reset OTP…",
      });

      setResetRequested(true);
      setMessage(
        result.otpPreview
          ? `Development OTP: ${result.otpPreview}`
          : "An OTP was sent to the account email. It expires shortly.",
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const reset = async (event) => {
    event.preventDefault();
    setMessage("");
    setError("");

    try {
      await api("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
          email,
          otp,
          password,
          confirmPassword,
        }),
        loadingMessage: "Resetting password…",
      });

      // Keep the Android password manager synchronized with the new
      // password. The Credential Manager decides how the update is handled.
      saveCredential(email.trim(), password);

      setMode("login");
      setResetRequested(false);
      setPassword("");
      setConfirmPassword("");
      setOtp("");
      setMessage("Password reset successfully. You can now log in.");
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="login-shell">
      <button
        type="button"
        className="app-version-badge app-version-floating app-version-button"
        onClick={() => setRequirementsOpen(true)}
        title={`App version ${APP_VERSION} · View REQUIREMENTS.md`}
      >
        v{APP_VERSION}
      </button>
      <button
        type="button"
        className="login-theme-toggle app-version-badge app-version-button"
        onClick={() => setDark((v) => !v)}
        title={dark ? "Switch to light mode" : "Switch to dark mode"}
        aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      >
        {dark ? <Sun size={14} /> : <Moon size={14} />}
        <span>{dark ? "Light" : "Dark"}</span>
      </button>
      <div className="login-card card">
        <div className="login-logo">
          <img src="/logo.png" width="64" height="64" />
          <RoleLogoBadge size="md" />
        </div>
        <h1>West Bengal Forum for Mental Health</h1>
        <p className="muted">Daily Expenses</p>

        {isAddingAccount ? (
          <div className="account-login-heading">
            <Plus size={17} />
            <span>Add another account</span>
          </div>
        ) : null}

        {mode === "login" ? (
          <form className="form-stack" onSubmit={submitLogin}>
            <label>
              <span>
                Email / login ID <RequiredStar />
              </span>
              <input
                autoFocus
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
              />
            </label>

            <PasswordField
              label="Password"
              value={password}
              onChange={setPassword}
              confirm={false}
            />

            {credentialVaultAvailable ? (
              <button
                className="secondary full-width"
                type="button"
                onClick={useSavedCredential}
                disabled={loadingSavedCredential}
              >
                <ShieldCheck size={17} />
                {loadingSavedCredential ? "Getting saved credentials…" : "Use saved credentials"}
              </button>
            ) : null}

            {initialPath && initialPath !== "/" ? (
              <div className="notice">
                You will return to the requested module after successful login, when your role has
                permission for it.
              </div>
            ) : null}

            <div className="form-actions">
              <button className="primary full-width" type="submit">
                <LogIn size={18} /> Login
              </button>

              <button
                className="secondary"
                type="reset"
                onClick={() => {
                  setEmail("");
                  setPassword("");
                }}
              >
                <RotateCcw size={15} /> Reset
              </button>
            </div>

            {isAddingAccount && onCancel ? (
              <button className="secondary full-width" type="button" onClick={onCancel}>
                <X size={16} /> Cancel and return to current account
              </button>
            ) : null}

            <button
              className="link-button"
              type="button"
              onClick={() => {
                setMode("reset");
                setMessage("");
                setError("");
              }}
            >
              Forgot / reset password
            </button>
          </form>
        ) : (
          <>
            {!resetRequested ? (
              <form className="form-stack" onSubmit={requestOtp}>
                <label>
                  <span>
                    Email <RequiredStar />
                  </span>
                  <input
                    autoFocus
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>

                <div className="form-actions">
                  <button className="primary full-width" type="submit">
                    <KeyRound size={18} /> Send OTP
                  </button>

                  <button
                    className="secondary"
                    type="reset"
                    onClick={() => {
                      setEmail("");
                      setError("");
                      setMessage("");
                    }}
                  >
                    <RotateCcw size={15} /> Reset
                  </button>
                </div>
              </form>
            ) : (
              <form className="form-stack" onSubmit={reset}>
                <label>
                  <span>
                    Email <RequiredStar />
                  </span>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>

                <label>
                  <span>
                    OTP <RequiredStar />
                  </span>
                  <input
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  />
                </label>

                <PasswordField
                  label="New password"
                  value={password}
                  onChange={setPassword}
                  confirm={true}
                  confirmValue={confirmPassword}
                  onConfirmChange={setConfirmPassword}
                />

                <div className="form-actions">
                  <button className="primary full-width" type="submit">
                    Reset password
                  </button>

                  <button
                    className="secondary"
                    type="reset"
                    onClick={() => {
                      setOtp("");
                      setPassword("");
                      setConfirmPassword("");
                      setError("");
                      setMessage("");
                    }}
                  >
                    <RotateCcw size={15} /> Reset
                  </button>
                </div>

                <button
                  className="secondary"
                  type="button"
                  onClick={() => setResetRequested(false)}
                >
                  Request new OTP
                </button>
              </form>
            )}

            <button
              className="link-button"
              type="button"
              onClick={() => {
                setMode("login");
                setResetRequested(false);
                setError("");
              }}
            >
              <ArrowLeft size={16} /> Back to login
            </button>
          </>
        )}

        {message ? <div className="notice success-notice">{message}</div> : null}

        {error ? <div className="notice error-notice">{error}</div> : null}
      </div>
      <RequirementsModal open={requirementsOpen} onClose={() => setRequirementsOpen(false)} />
    </div>
  );
}
