import React, { useState } from "react";
import { createUserWithEmailAndPassword, sendEmailVerification } from "firebase/auth";
import { auth, db } from "./firebase";
import { setDoc, doc } from "firebase/firestore";
import { toast } from "react-toastify";
import AuthShell from "./AuthShell";
import PasswordInput from "./PasswordInput";

function Signup() {
  const [email, setEmail] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");       // NEW
  const [password, setPassword] = useState("");
  const [fname, setFname] = useState("");
  const [lname, setLname] = useState("");
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({}); // { email, confirmEmail, password, general }

  // Password rules: >=8, 1 uppercase, 1 number, 1 special char
  const passwordIssue = (pw) => {
    if (pw.length < 8) return "Password must be at least 8 characters long.";
    if (!/[A-Z]/.test(pw)) return "Include at least one uppercase letter.";
    if (!/\d/.test(pw)) return "Include at least one number.";
    if (!/[^A-Za-z0-9]/.test(pw)) return "Include at least one special character.";
    return "";
  };

  const mapFirebaseError = (code) => {
    switch (code) {
      case "auth/email-already-in-use":
        return { email: "An account with this email already exists. Try logging in." };
      case "auth/invalid-email":
        return { email: "Please enter a valid email address." };
      case "auth/weak-password":
        return { password: "That password is too weak. Try a stronger one." };
      case "auth/network-request-failed":
        return { general: "Network error. Check your connection and try again." };
      case "auth/operation-not-allowed":
        return { general: "Email/password sign-up is disabled for this project." };
      default:
        return { general: "Something went wrong. Please try again." };
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();

    const issues = {};
    if (!email.trim()) issues.email = "Email is required.";
    if (email.trim().toLowerCase() !== confirmEmail.trim().toLowerCase()) {
      issues.confirmEmail = "Emails do not match.";
    }
    const pwIssue = passwordIssue(password);
    if (pwIssue) issues.password = pwIssue;

    setErrors(issues);
    if (Object.keys(issues).length) return;

    try {
      setLoading(true);
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const user = cred.user;
const display = (user.displayName || "").trim();
const [first, ...rest] = display ? display.split(" ") : [email.split("@")[0]];
const firstName = (typeof fname === "string" && fname.trim()) || (first || "User");
const lastName  = (typeof lname === "string" && lname.trim()) || (rest.join(" ") || "")
await setDoc(doc(db, "Users", user.uid), {
  email: user.email?.toLowerCase() || email.trim().toLowerCase(),
  firstName,
  lastName,
  photo: "https://i.imgur.com/qzsiOuh.png",
  createdAt: new Date().toISOString(),
}, { merge: true });
      try {
        await sendEmailVerification(cred.user);
        toast.info("Verification email sent. Please check your inbox.");
      } catch {
        toast.error("Couldn't send verification right now. You can resend later.");
      }
      window.location.href = "/verify";
    } catch (e) {
      setErrors(mapFirebaseError(e?.code));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell>
      <h2>Create your account</h2>
      <p className="auth-lead">It's free. We'll email you a link to confirm it's you.</p>

      <form onSubmit={handleRegister} noValidate>
        {errors.general && (
          <div className="field-error" role="alert">{errors.general}</div>
        )}

        <div className="auth-two">
          <label className="field">
            <span className="field-label">First name</span>
            <input
              className="input"
              type="text"
              value={fname}
              onChange={(e) => setFname(e.target.value)}
              autoComplete="given-name"
            />
          </label>
          <label className="field">
            <span className="field-label">Last name</span>
            <input
              className="input"
              type="text"
              value={lname}
              onChange={(e) => setLname(e.target.value)}
              autoComplete="family-name"
            />
          </label>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="su-email">Email</label>
          <input
            id="su-email"
            className={`input ${errors.email ? "is-error" : ""}`}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            aria-invalid={!!errors.email}
            aria-describedby={errors.email ? "su-email-error" : undefined}
          />
          {errors.email && (
            <span id="su-email-error" className="field-error" role="alert">{errors.email}</span>
          )}
        </div>

        <div className="field">
          <label className="field-label" htmlFor="su-confirm">Confirm email</label>
          <input
            id="su-confirm"
            className={`input ${errors.confirmEmail ? "is-error" : ""}`}
            type="email"
            value={confirmEmail}
            onChange={(e) => setConfirmEmail(e.target.value)}
            required
            autoComplete="email"
            aria-invalid={!!errors.confirmEmail}
            aria-describedby={errors.confirmEmail ? "su-confirm-error" : undefined}
          />
          {errors.confirmEmail && (
            <span id="su-confirm-error" className="field-error" role="alert">{errors.confirmEmail}</span>
          )}
        </div>

        <div className="field">
          <label className="field-label" htmlFor="su-password">Password</label>
          <PasswordInput
            id="su-password"
            className={errors.password ? "is-error" : ""}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            aria-describedby="su-password-help"
          />
          <span
            id="su-password-help"
            className={errors.password ? "field-error" : "field-help"}
            role={errors.password ? "alert" : undefined}
          >
            {errors.password || "At least 8 characters, with an uppercase letter, a number and a symbol."}
          </span>
        </div>

        <button type="submit" className="btn btn-primary btn-block" disabled={loading} aria-busy={loading}>
          {loading ? "Creating account…" : "Create account"}
        </button>
      </form>
    </AuthShell>
  );
}
export default Signup;
