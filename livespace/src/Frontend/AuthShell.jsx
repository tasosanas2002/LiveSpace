// Shared frame for sign up, log in and email verification.
import React from "react";
import { NavLink } from "react-router-dom";
import { Huddle, Mark } from "./Brand";
import "./Signup.css";

export default function AuthShell({ children, showTabs = true }) {
  return (
    <div className="auth">
      <section className="auth-hero">
        <div className="auth-brand">
          <Mark />
          <span>Livespace</span>
          <span className="auth-version">Alpha 3.5</span>
        </div>
        <div className="auth-pitch">
          <h1>Stay close to your people.</h1>
          <p>
            See what friends are sharing, message whoever is online, plan the
            weekend and settle it over a game of chess.
          </p>
        </div>
        <Huddle className="auth-art" />
      </section>

      <main className="auth-panel">
        <div className="auth-form">
          {showTabs && (
            <nav className="auth-tabs" aria-label="Account">
              <NavLink to="/" end>Create account</NavLink>
              <NavLink to="/login">Log in</NavLink>
            </nav>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
