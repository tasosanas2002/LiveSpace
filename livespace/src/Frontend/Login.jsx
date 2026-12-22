import React, { useState } from "react";
import {
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
} from "firebase/auth";
import { auth } from "./firebase";
import { toast } from "react-toastify";
import AuthShell from "./AuthShell";
import PasswordInput from "./PasswordInput";

const loginError = (code) => {
  switch (code) {
    case "auth/invalid-email":
      return "That doesn't look like an email address.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "That email and password don't match. Try again or reset your password.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes, then try again.";
    case "auth/network-request-failed":
      return "No connection. Check your internet and try again.";
    default:
      return "We couldn't log you in. Please try again.";
  }
};

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    try {
      setError("");
      setLoading(true);
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);

      if (!cred.user.emailVerified) {
        try { await sendEmailVerification(cred.user); } catch {}
        toast.info("Please verify your email. We've sent you a link.");
        window.location.href = "/verify";
        return;
      }

      window.location.href = "/feed";
    } catch (err) {
      setError(loginError(err?.code));
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email.trim()) {
      setError("Enter your email above first, then choose “Forgot password?” again.");
      return;
    }
    try {
      setError("");
      await sendPasswordResetEmail(auth, email.trim());
      toast.info("Password reset email sent. Please check your inbox.");
    } catch {
      setError("We couldn't send the reset email. Check the address and try again.");
    }
  };

  return (
    <AuthShell>
      <h2>Welcome back</h2>
      <p className="auth-lead">Log in to see what your friends are up to.</p>

      <form onSubmit={handleLogin} noValidate>
        <label className="field">
          <span className="field-label">Email</span>
          <input
            className="input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
        </label>

        <div className="field">
          <label className="field-label" htmlFor="li-password">Password</label>
          <PasswordInput
            id="li-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </div>

        {error && <div className="field-error" role="alert">{error}</div>}

        <button type="submit" className="btn btn-primary btn-block" disabled={loading} aria-busy={loading}>
          {loading ? "Logging in…" : "Log in"}
        </button>
        <button type="button" className="link-btn" onClick={handleForgotPassword}>
          Forgot password?
        </button>
      </form>
    </AuthShell>
  );
}
