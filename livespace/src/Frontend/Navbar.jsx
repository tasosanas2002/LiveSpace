// src/Frontend/Navbar.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { auth, db } from "./firebase";
import { signOut } from "firebase/auth";

import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  Bell, LogOut, MessageCircle, Moon, Search, Sun, User, UserPlus,
} from "lucide-react";
import { Mark } from "./Brand";
import { useTheme } from "./theme";
import "./Navbar.css";

/**
 * Props (all optional except currentUserId in logged-in views):
 * - currentUserId
 * - searchTerm, setSearchTerm, handleSearch, searchResults
 */
export default function Navbar({
  currentUserId,
  searchTerm,
  setSearchTerm,
  handleSearch,
  searchResults = [],
}) {
  // Local search fallback (if parent doesn't provide search)
  const [localSearchTerm, setLocalSearchTerm] = useState("");
  const [localResults, setLocalResults] = useState([]);

  const effectiveSearchTerm =
    searchTerm !== undefined ? searchTerm : localSearchTerm;
  const effectiveSetSearchTerm =
    typeof setSearchTerm === "function" ? setSearchTerm : setLocalSearchTerm;

  const navigate = useNavigate();
  const [me, setMe] = useState(null);
  const [showMenu, setShowMenu] = useState(false);
  const [searchedTerm, setSearchedTerm] = useState(""); // last term actually looked up
  const { theme, toggleTheme } = useTheme();

  // sound + “new unread” detection
  const audioRef = useRef(null);
  const lastUnreadRef = useRef(0);
  const [canPlaySound, setCanPlaySound] = useState(false);

  // counts + lists
  const [pendingReqs, setPendingReqs] = useState([]);
  const [notifs, setNotifs] = useState([]);
  const [unreadMsgCount, setUnreadMsgCount] = useState(0);
  const [acceptingId, setAcceptingId] = useState(null);

  // mini user cache for request senders
  const [miniUsers, setMiniUsers] = useState({}); // { uid: { name, photo } }
  const FALLBACK_IMAGE = "https://i.imgur.com/qzsiOuh.png";
  const FIREBASE_DEFAULT_IMAGE =
    "https://firebasestorage.googleapis.com/v0/b/livespacezone.appspot.com/o/profilePictures%2Fdefaultavatar.jpg?alt=media";

  const buildName = (u = {}) => {
    const fn =
      u.firstName ??
      u.firstname ??
      u.first_name ??
      u.givenName ??
      u.given_name ??
      "";
    const ln =
      u.lastName ??
      u.lastname ??
      u.last_name ??
      u.familyName ??
      u.family_name ??
      "";
    const byFirstLast = `${fn} ${ln}`.trim();
    if (byFirstLast) return byFirstLast;
    const disp =
      u.displayName ??
      u.display_name ??
      u.name ??
      u.fullName ??
      u.full_name ??
      "";
    if (disp) return String(disp).trim();
    if (u.email) return String(u.email).split("@")[0];
    return "Someone";
  };

  const pickPhoto = (u = {}) => {
    const p = u.photo ?? u.avatar ?? u.picture ?? "";
    if (p && p !== FIREBASE_DEFAULT_IMAGE) return p;
    return FALLBACK_IMAGE;
  };

  // ---------- NEW: robust “hidden account” helpers ----------
  const isTruthyFlag = (v) => v === true || v === "true" || v === 1;
  const isFalsyFlag = (v) => v === false || v === "false" || v === 0;
  const hasValue = (v) => v !== undefined && v !== null && v !== "";
  const toLower = (s) => (typeof s === "string" ? s.toLowerCase() : "");

  const isUserDeletedOrHidden = (u = {}) => {
    // boolean-ish flags
    if (isTruthyFlag(u.deleted)) return true;
    if (isTruthyFlag(u.disabled)) return true;

    // timestamp / date-style soft delete
    if (hasValue(u.deletedAt)) return true;

    // prefer active:true model (treat explicit false/0/"false" as hidden)
    if (isFalsyFlag(u.active)) return true;

    // status-based
    const s = toLower(u.status);
    if (s && ["deleted", "disabled", "deactivated", "banned", "suspended"].includes(s)) {
      return true;
    }
    return false;
  };
  // ----------------------------------------------------------

  // UI state
  const [openSearch, setOpenSearch] = useState(false);
  const [openFriends, setOpenFriends] = useState(false);
  const [openNotifs, setOpenNotifs] = useState(false);

  const inputRef = useRef(null);

  // load my mini profile for avatar + name
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!currentUserId) return setMe(null);
      try {
        const snap = await getDoc(doc(db, "Users", currentUserId));
        if (!alive) return;
        setMe(snap.exists() ? snap.data() : null);
      } catch {
        setMe(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [currentUserId]);

  // subscribe: pending friend requests
  useEffect(() => {
    if (!currentUserId) return;

    const qy = query(
      collection(db, "FriendRequests"),
      where("toId", "==", currentUserId),
      where("status", "==", "pending")
    );

    const toMs = (t) =>
      typeof t?.toMillis === "function"
        ? t.toMillis()
        : t?.seconds
        ? t.seconds * 1000
        : typeof t === "number"
        ? t
        : 0;

    const unsub = onSnapshot(
      qy,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        list.sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
        setPendingReqs(list);
      },
      (err) => console.error("FriendRequests listener error:", err)
    );

    return unsub;
  }, [currentUserId]);

  const runLocalSearch = async () => {
    try {
      const term = (effectiveSearchTerm || "").trim().toLowerCase();
      if (!term) {
        setLocalResults([]);
        return;
      }

      // (Best) If your schema has active:true or status:"active", prefer one of these:
      // const qy = query(collection(db, "Users"), where("active", "==", true), limit(50));
      // const qy = query(collection(db, "Users"), where("status", "==", "active"), limit(50));
      // (Fallback) otherwise fetch a small page and filter client-side:
      const qy = query(collection(db, "Users"), limit(50));
      const snap = await getDocs(qy);

      const results = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((u) => {
          if (isUserDeletedOrHidden(u)) return false;

          const fn = (u.firstName || "").toLowerCase();
          const ln = (u.lastName || "").toLowerCase();
          const em = (u.email || "").toLowerCase();
          const full = (fn + " " + ln).trim();

          return (
            fn.includes(term) ||
            ln.includes(term) ||
            full.includes(term) ||
            em.includes(term)
          );
        })
        .slice(0, 12);

      setLocalResults(results);
    } catch (e) {
      console.error("navbar local search error", e);
      setLocalResults([]);
    }
  };

  useEffect(() => {
    if (!currentUserId || pendingReqs.length === 0) return;
    const missing = Array.from(
      new Set(
        pendingReqs
          .map((r) => r.fromId)
          .filter(Boolean)
          .filter((uid) => !miniUsers[uid])
      )
    );
    if (missing.length === 0) return;

    (async () => {
      try {
        const updates = {};
        for (const uid of missing) {
          try {
            const s = await getDoc(doc(db, "Users", uid));
            if (s.exists()) {
              const u = s.data();
              updates[uid] = { name: buildName(u), photo: pickPhoto(u) };
            } else {
              updates[uid] = { name: "Someone", photo: FALLBACK_IMAGE };
            }
          } catch {
            updates[uid] = { name: "Someone", photo: FALLBACK_IMAGE };
          }
        }
        setMiniUsers((prev) => ({ ...prev, ...updates }));
      } catch (e) {
        console.error("mini user hydrate error", e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId, pendingReqs]);

  // subscribe: latest notifications
  useEffect(() => {
    if (!currentUserId) return;
    const qy = query(
      collection(db, "Notifications"),
      where("recipientId", "==", currentUserId),
      orderBy("createdAt", "desc"),
      limit(12)
    );
    const unsub = onSnapshot(qy, (snap) => {
      setNotifs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return unsub;
  }, [currentUserId]);

  // subscribe: unread messages count
  useEffect(() => {
    if (!currentUserId) return;
    let unsub;
    try {
      const qy = query(
        collection(db, "Messages"),
        where("userIds", "array-contains", currentUserId)
      );
      unsub = onSnapshot(
        qy,
        (snap) => {
          const count = snap.docs.reduce((acc, d) => {
            const data = d.data() || {};
            if (Array.isArray(data.unread)) {
              return acc + (data.unread.includes(currentUserId) ? 1 : 0);
            }
            if (data.unread && typeof data.unread === "object") {
              return acc + ((data.unread[currentUserId] || 0) > 0 ? 1 : 0);
            }
            return acc;
          }, 0);
          setUnreadMsgCount(count);
        },
        (err) => {
          console.error("Unread messages listener (permission?)", err);
          setUnreadMsgCount(0);
        }
      );
    } catch (e) {
      console.error("Unread messages listener error:", e);
      setUnreadMsgCount(0);
    }
    return () => unsub && unsub();
  }, [currentUserId]);

  // play sound on unread increase
  useEffect(() => {
    const prev = lastUnreadRef.current;
    if (canPlaySound && unreadMsgCount > prev) {
      try {
        audioRef.current?.play?.();
      } catch {
        // ignore autoplay errors
      }
    }
    lastUnreadRef.current = unreadMsgCount;
  }, [unreadMsgCount, canPlaySound]);

  const displayName = useMemo(() => {
    if (!me) return "";
    const fn = me.firstName || "";
    const ln = me.lastName || "";
    const name = `${fn} ${ln}`.trim();
    return name || me.email || "";
  }, [me]);

  const runSearch = async () => {
    if (typeof handleSearch === "function") {
      await handleSearch(); // parent-provided search
    } else {
      await runLocalSearch(); // local search (filters hidden accounts)
    }
    setSearchedTerm((effectiveSearchTerm || "").trim());
    setOpenSearch(true);
  };

  const onSearchKey = async (e) => {
    if (e.key === "Enter") {
      await runSearch();
    } else if (e.key === "Escape") {
      setOpenSearch(false);
    }
  };

  const closeAllPopovers = () => {
    setOpenSearch(false);
    setOpenFriends(false);
    setOpenNotifs(false);
    setShowMenu(false);
  };

  // Close menus on outside click or Escape
  const navRef = useRef(null);
  useEffect(() => {
    const onDown = (e) => {
      if (!navRef.current?.contains(e.target)) closeAllPopovers();
    };
    const onEsc = (e) => {
      if (e.key === "Escape") closeAllPopovers();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onEsc);
    };
  }, []);

  const go = (path) => {
    closeAllPopovers();
    navigate(path);
  };

  const doLogout = async () => {
    try {
      await signOut(auth);
      navigate("/");
    } catch (e) {
      console.error("Logout failed", e);
    }
  };

  // Accept with optimistic removal + friend_accept notification
  const acceptFriend = async (reqObj) => {
    try {
      setAcceptingId(reqObj.id);

      await updateDoc(doc(db, "FriendRequests", reqObj.id), { status: "accepted" });

      setPendingReqs((prev) => prev.filter((r) => r.id !== reqObj.id));

      try {
        const meSnap = await getDoc(doc(db, "Users", currentUserId));
        const meData = meSnap.exists() ? meSnap.data() : {};
        const actorName =
          `${meData.firstName || ""} ${meData.lastName || ""}`.trim() ||
          meData.email ||
          "Someone";

        await addDoc(collection(db, "Notifications"), {
          recipientId: reqObj.fromId,
          actorId: currentUserId,
          actorFirstName: meData.firstName || "",
          actorLastName: meData.lastName || "",
          actorName,
          actorPhoto:
            !meData?.photo || meData.photo === "" ? FALLBACK_IMAGE : meData.photo,
          type: "friend_accept",
          postId: "",
          text: "",
          createdAt: serverTimestamp(),
          read: false,
        });
      } catch (e) {
        console.warn("friend_accept notification failed (ok to ignore):", e);
      }
    } catch (e) {
      console.error("acceptFriend error", e);
    } finally {
      setAcceptingId(null);
    }
  };

  const declineFriend = async (reqId) => {
    try {
      await updateDoc(doc(db, "FriendRequests", reqId), { status: "declined" });
    } catch (e) {
      console.error("declineFriend error", e);
    }
  };

  const openNotification = async (n) => {
    try {
      await updateDoc(doc(db, "Notifications", n.id), { read: true });
    } catch {}
    if (n.postId) {
      navigate(`/post/${n.postId}`);
    } else if (n.actorId) {
      navigate(`/profile/${n.actorId}`);
    }
    setOpenNotifs(false);
  };

  const gotoProfile = (uid) => {
    setOpenSearch(false);
    navigate(`/profile/${uid}`);
  };

  // Prefer parent results if provided; else fall back to local
  const raw =
    (Array.isArray(searchResults) && searchResults.length > 0
      ? searchResults
      : localResults) || [];

  // Hide deleted/disabled and de-dupe by id
  const seen = new Set();
  const combinedResults = raw.filter((u) => {
    if (!u || !u.id) return false;
    if (isUserDeletedOrHidden(u)) return false;
    if (seen.has(u.id)) return false;
    seen.add(u.id);
    return true;
  });

  const unreadNotifs = notifs.filter((n) => !n.read).length;
  const typedTerm = (effectiveSearchTerm || "").trim();

  return (
    <header
      ref={navRef}
      className="nav"
      onClick={() => setCanPlaySound(true)}
      onKeyDown={() => setCanPlaySound(true)}
    >
      <button className="nav-brand" onClick={() => go("/feed")} aria-label="Livespace, go to feed">
        <Mark />
        <span>Livespace</span>
      </button>

      <div className="nav-search" role="search">
        <Search size={18} aria-hidden="true" />
        <input
          ref={inputRef}
          value={effectiveSearchTerm}
          onChange={(e) => {
            effectiveSetSearchTerm(e.target.value);
            setOpenSearch(true);
          }}
          onKeyDown={onSearchKey}
          onFocus={() => {
            closeAllPopovers();
            setOpenSearch(true);
          }}
          placeholder="Search people, find your circle..."
          aria-label="Find people by name or email"
        />
        {typedTerm && (
          <button
            className="btn btn-sm btn-primary"
            onMouseDown={(e) => e.preventDefault()}
            onClick={async () => {
              await runSearch();
              inputRef.current?.focus();
            }}
          >
            Search
          </button>
        )}

        {openSearch && typedTerm && (
          <div className="pop pop-search" onMouseDown={(e) => e.preventDefault()}>
            {searchedTerm !== typedTerm ? (
              <div className="pop-empty">Press Enter to search for “{typedTerm}”.</div>
            ) : combinedResults.length === 0 ? (
              <div className="pop-empty">Nobody found for “{typedTerm}”. Try a first name or an email.</div>
            ) : (
              combinedResults.map((u) => (
                <button key={u.id} className="pop-row" onClick={() => gotoProfile(u.id)}>
                  <img className="avatar" src={u.photo || FALLBACK_IMAGE} alt="" />
                  <span className="pop-main">
                    <span className="pop-name">{buildName(u)}</span>
                    <span className="pop-sub">{u.email}</span>
                  </span>
                </button>
              ))
            )}
          </div>
        )}
      </div>

      <div className="nav-right">
        <button className="icon-btn nav-msg" title="Messages" aria-label="Messages" onClick={() => go("/messages")}>
          <MessageCircle size={21} />
          {unreadMsgCount > 0 && <span className="nav-badge">{unreadMsgCount}</span>}
        </button>

        {/* Friend requests */}
        <div className="pop-wrap">
          <button
            className={`icon-btn ${openFriends ? "is-open" : ""}`}
            title="Friend requests"
            aria-label="Friend requests"
            aria-expanded={openFriends}
            onClick={() => {
              const next = !openFriends;
              closeAllPopovers();
              setOpenFriends(next);
            }}
          >
            <UserPlus size={21} />
            {pendingReqs.length > 0 && <span className="nav-badge">{pendingReqs.length}</span>}
          </button>

          {openFriends && (
            <div className="pop">
              <div className="pop-title">Friend requests</div>
              {pendingReqs.length === 0 ? (
                <div className="pop-empty">No requests waiting.</div>
              ) : (
                pendingReqs.map((r) => (
                  <div key={r.id} className="pop-row is-static">
                    <img className="avatar" src={miniUsers[r.fromId]?.photo || FALLBACK_IMAGE} alt="" />
                    <div className="pop-main">
                      <div className="pop-name">{miniUsers[r.fromId]?.name || "Someone"}</div>
                      {r.fromEmail && <div className="pop-sub">{r.fromEmail}</div>}
                      <div className="pop-actions">
                        <button
                          className="btn btn-sm btn-primary"
                          onClick={() => acceptFriend(r)}
                          disabled={acceptingId === r.id}
                        >
                          Accept
                        </button>
                        <button className="btn btn-sm" onClick={() => declineFriend(r.id)}>
                          Decline
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
              <button className="pop-foot" onClick={() => go("/friendrequests")}>
                See all requests
              </button>
            </div>
          )}
        </div>

        {/* Notifications */}
        <div className="pop-wrap">
          <button
            className={`icon-btn ${openNotifs ? "is-open" : ""}`}
            title="Notifications"
            aria-label="Notifications"
            aria-expanded={openNotifs}
            onClick={() => {
              const next = !openNotifs;
              closeAllPopovers();
              setOpenNotifs(next);
            }}
          >
            <Bell size={21} />
            {unreadNotifs > 0 && <span className="nav-badge">{unreadNotifs}</span>}
          </button>

          {openNotifs && (
            <div className="pop">
              <div className="pop-title">Notifications</div>
              {notifs.length === 0 ? (
                <div className="pop-empty">You're all caught up.</div>
              ) : (
                notifs.map((n) => (
                  <button
                    key={n.id}
                    className={`pop-row ${n.read ? "" : "is-unread"}`}
                    onClick={() => openNotification(n)}
                  >
                    <img className="avatar" src={n.actorPhoto || FALLBACK_IMAGE} alt="" />
                    <span className="pop-main">
                      <span className="pop-text">
                        <strong>
                          {n.actorName ||
                            `${n.actorFirstName || ""} ${n.actorLastName || ""}`.trim() ||
                            "Someone"}
                        </strong>{" "}
                        {n.type === "post"
                          ? "shared a post"
                          : n.type === "like"
                          ? "hyped your post"
                          : n.type === "comment"
                          ? "commented on your post"
                          : n.type === "friend_request"
                          ? "sent you a friend request"
                          : n.type === "friend_accept"
                          ? "accepted your friend request"
                          : "has an update"}
                      </span>
                      {n.text && <span className="pop-sub">{n.text}</span>}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Account menu */}
        <div className="pop-wrap">
          <button
            className="nav-me"
            aria-label="Account menu"
            aria-expanded={showMenu}
            onClick={() => {
              const next = !showMenu;
              closeAllPopovers();
              setShowMenu(next);
            }}
          >
            <img className="avatar sm" src={me?.photo || FALLBACK_IMAGE} alt="" />
          </button>

          {showMenu && (
            <div className="pop pop-menu">
              <div className="pop-title">{displayName || "Your account"}</div>
              <button className="pop-item" onClick={() => go(`/profile/${currentUserId}`)}>
                <User size={19} /> Your profile
              </button>
              <button className="pop-item" onClick={toggleTheme}>
                {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
                {theme === "dark" ? "Switch to light" : "Switch to dark"}
              </button>
              <button className="pop-item is-danger" onClick={doLogout}>
                <LogOut size={19} /> Log out
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Preload the sound once */}
      <audio ref={audioRef} src="/sounds/message.mp3" preload="auto" />
    </header>
  );
}
