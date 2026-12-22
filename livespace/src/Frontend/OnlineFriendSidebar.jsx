// src/Frontend/OnlineFriendSidebar.jsx
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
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
