// src/Frontend/OnlineFriendSidebar.jsx
import React, { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import { auth, db } from "./firebase";
import { watchPresence } from "./presence";
import { useChatDock } from "./ChatDockContext";
import { ArrowRight, Check, Quote, UsersRound } from "lucide-react";
import "./OnlineFriendSidebar.css";

const FALLBACK_AVATAR = "https://i.imgur.com/qzsiOuh.png";
const DEFAULT_AVATAR =
  "https://firebasestorage.googleapis.com/v0/b/livespacezone.appspot.com/o/profilePictures%2Fdefaultavatar.jpg?alt=media";

const norm = (v) => String(v ?? "").trim();

function nameFromUser(u = {}) {
  const first =
    u.firstName ?? u.firstname ?? u.givenName ?? u.given_name ?? "";
  const last = u.lastName ?? u.lastname ?? u.familyName ?? u.family_name ?? "";
  const full = `${first} ${last}`.trim();
  return full || u.fullName || u.displayName || u.name || (u.email?.split?.("@")?.[0] ?? "Unknown");
}

export default function OnlineFriendSidebar() {
  const uid = norm(auth.currentUser?.uid);
  const nav = useNavigate();
  const { pathname } = useLocation();
  const { openChat } = useChatDock();

  const [rows, setRows] = useState([]); // [{id,name,photo,online,lastActive}]
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    let unsubscribers = [];
    let presenceUnsubs = [];

    const stopPresence = () => {
      presenceUnsubs.forEach((u) => {
        try { u(); } catch {}
      });
      presenceUnsubs = [];
    };

    const applyFriendIds = async (idsSet) => {
      const ids = Array.from(idsSet).map(norm).filter(Boolean);

      const next = [];
      for (const fid of ids) {
        try {
          const s = await getDoc(doc(db, "Users", fid));
          if (!s.exists()) continue;
          const u = s.data() || {};
          const photo =
            !u.photo || u.photo === "" || u.photo === DEFAULT_AVATAR
              ? FALLBACK_AVATAR
              : u.photo;

          const prev = rows.find((r) => r.id === fid);
          next.push({
            id: fid,
            name: nameFromUser(u),
            photo,
            online: prev?.online || false,
            lastActive: prev?.lastActive || 0,
          });
        } catch (e) {
          console.warn("[OnlineFriendSidebar] failed to read Users/", fid, e);
        }
      }

      if (!alive) return;
      setRows(next);

      // (re)subscribe presence for each friend
      stopPresence();
      presenceUnsubs = next.map((row) =>
        watchPresence(row.id, (p) =>
          setRows((curr) => {
            const i = curr.findIndex((x) => x.id === row.id);
            if (i < 0) return curr;
            const copy = [...curr];
            copy[i] = { ...copy[i], ...p };
            return copy;
          })
        )
      );

      setLoading(false);
    };

    const friendIds = new Set();

    // Pair model
    try {
      const qFriends = query(
        collection(db, "Friends"),
        where("userIds", "array-contains", uid)
      );
      const uFriends = onSnapshot(qFriends, (snap) => {
        snap.docs.forEach((d) => {
          const arr = (d.data()?.userIds || []).map(norm);
          const other = arr.find((x) => x && x !== uid);
          if (other) friendIds.add(other);
        });
        applyFriendIds(friendIds);
      });
      unsubscribers.push(uFriends);
    } catch (e) {
      console.warn("[OnlineFriendSidebar] Friends listener failed:", e);
    }

    // Legacy directional friends (optional)
    try {
      const qA = query(
        collection(db, "friends"),
        where("fromId", "==", uid),
        where("status", "==", "accepted")
      );
      const qB = query(
        collection(db, "friends"),
        where("toId", "==", uid),
        where("status", "==", "accepted")
      );
      const uA = onSnapshot(qA, (snap) => {
        snap.docs.forEach((d) => {
          const other = norm(d.data()?.toId);
          if (other && other !== uid) friendIds.add(other);
        });
        applyFriendIds(friendIds);
      });
      const uB = onSnapshot(qB, (snap) => {
        snap.docs.forEach((d) => {
          const other = norm(d.data()?.fromId);
          if (other && other !== uid) friendIds.add(other);
        });
        applyFriendIds(friendIds);
      });
      unsubscribers.push(uA, uB);
    } catch (e) {
      console.warn("[OnlineFriendSidebar] legacy friends listener failed:", e);
    }

    // Fallback: accepted FriendRequests
    try {
      const qR1 = query(
        collection(db, "FriendRequests"),
        where("fromId", "==", uid),
        where("status", "==", "accepted")
      );
      const qR2 = query(
        collection(db, "FriendRequests"),
        where("toId", "==", uid),
        where("status", "==", "accepted")
      );
      const uR1 = onSnapshot(qR1, (snap) => {
        snap.docs.forEach((d) => {
          const other = norm(d.data()?.toId);
          if (other && other !== uid) friendIds.add(other);
        });
        applyFriendIds(friendIds);
      });
      const uR2 = onSnapshot(qR2, (snap) => {
        snap.docs.forEach((d) => {
          const other = norm(d.data()?.fromId);
          if (other && other !== uid) friendIds.add(other);
        });
        applyFriendIds(friendIds);
      });
      unsubscribers.push(uR1, uR2);
    } catch (e) {
      console.warn("[OnlineFriendSidebar] FriendRequests listener failed:", e);
    }

    setLoading(true);

    return () => {
      alive = false;
      unsubscribers.forEach((u) => {
        try { u(); } catch {}
      });
      stopPresence();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const sorted = useMemo(() => {
    const on = rows
      .filter((r) => r.online)
      .sort((a, b) => a.name.localeCompare(b.name));
    const off = rows
      .filter((r) => !r.online)
      .sort((a, b) => a.name.localeCompare(b.name));
    return [...on, ...off];
  }, [rows]);

  const onlineCount = rows.filter((r) => r.online).length;

  if (!uid) return null;

  if (pathname === "/feed" || pathname.startsWith("/feed/")) {
    return (
      <aside className="contacts feed-extras" aria-label="Your feed extras">
        <section className="extras-card make-yours">
          <div className="extras-card-head">
            <h2>Make it yours</h2>
            <span>1/3</span>
          </div>
          <p>Small steps. Meaningful connections.</p>
          <div className="extras-progress"><span /></div>
          <div className="extras-task is-done">
            <span className="task-check"><Check size={12} /></span>
            <span>Welcome to Livespace</span>
          </div>
          <button className="extras-task" onClick={() => nav("/profile")}>
            <span className="task-number">2</span>
            <span>Share your first moment</span>
            <ArrowRight size={14} />
          </button>
          <button className="extras-task" onClick={() => nav("/friendrequests")}>
            <span className="task-number">3</span>
            <span>Find your people</span>
            <ArrowRight size={14} />
          </button>
        </section>

        <section className="extras-card circle-card">
          <div className="circle-card-head">
            <h2>Your circle</h2>
            <span><i /> {onlineCount} online</span>
          </div>
          <div className="circle-illustration" aria-hidden="true">
            <UsersRound size={26} />
          </div>
          <h3>Better together.</h3>
          {rows.length > 0 ? (
            <p>When your friends are online,<br />they'll find you right here.</p>
          ) : (
            <p>When your friends are online,<br />you'll find them right here.</p>
          )}
          <button className="extras-link" onClick={() => nav("/friendrequests")}>
            Find friends <ArrowRight size={15} />
          </button>
        </section>

        <section className="extras-card reminder-card">
          <Quote size={18} aria-hidden="true" />
          <h3>The best part of life<br />is who you share it with.</h3>
          <span>A little reminder</span>
          <div className="reminder-spark reminder-spark-one" />
          <div className="reminder-spark reminder-spark-two" />
        </section>

        <nav className="extras-footer" aria-label="Footer">
          <button onClick={() => nav("/profile")}>About</button>
          <button onClick={() => nav("/profile")}>Privacy</button>
          <button onClick={() => nav("/profile")}>Terms</button>
        </nav>
      </aside>
    );
  }

  return (
    <aside className="contacts" aria-label="Contacts">
      <div className="contacts-head">
        <h2>Contacts</h2>
        <span>{onlineCount} online</span>
      </div>

      {loading &&
        [0, 1, 2, 3].map((i) => (
          <div key={i} className="contacts-skel">
            <div className="skel avatar" />
            <div className="skel" />
          </div>
        ))}

      {!loading && rows.length === 0 && (
        <p className="contacts-empty">
          Nobody here yet. Search for people at the top and add them as friends.
        </p>
      )}

      {!loading &&
        sorted.map((r) => (
          <button
            key={r.id}
            className={`contact ${r.online ? "is-online" : ""}`}
            onClick={() => openChat({ id: r.id, name: r.name, photo: r.photo })}
            title={`Chat with ${r.name}`}
          >
            <span className="contact-pic">
              <img className="avatar" src={r.photo} alt="" loading="lazy" />
            </span>
            <span className="contact-main">
              <span className="contact-name">{r.name}</span>
              <span className="contact-sub">{r.online ? "Online" : "Offline"}</span>
            </span>
          </button>
        ))}
    </aside>
  );
}
