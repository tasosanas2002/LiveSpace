// src/Frontend/Feed.jsx
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  where,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { auth, db, storage } from "./firebase";
import Likefeature from "./Likefeature";
import Comments from "./Comments";
import {
  ArrowRight,
  ChevronRight,
  Heart,
  ImagePlus,
  Pencil,
  Smile,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Mark } from "./Brand";
import "./Feed.css";

const FALLBACK = "https://i.imgur.com/qzsiOuh.png";

/* ---------- helpers ---------- */
function useMiniUser(uid) {
  const [mini, setMini] = useState(null);
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    (async () => {
      try {
        const s = await getDoc(doc(db, "Users", uid));
        if (!alive) return;
        if (s.exists()) {
          const u = s.data() || {};
          const name =
            `${u.firstName || ""} ${u.lastName || ""}`.trim() ||
            u.displayName ||
            (u.email || "").split("@")[0] ||
            "Someone";
          const photo = u.photo || FALLBACK;
          setMini({ name, photo });
        } else {
          setMini({ name: "Someone", photo: FALLBACK });
        }
      } catch {
        setMini({ name: "Someone", photo: FALLBACK });
      }
    })();
    return () => (alive = false);
  }, [uid]);
  return mini;
}

async function myFriendIds(uid) {
  const fr = collection(db, "FriendRequests");
  const [a, b] = await Promise.all([
    getDocs(query(fr, where("fromId", "==", uid), where("status", "==", "accepted"))),
    getDocs(query(fr, where("toId", "==", uid), where("status", "==", "accepted"))),
  ]);
  const s = new Set();
  a.forEach((d) => s.add(d.data().toId));
  b.forEach((d) => s.add(d.data().fromId));
  return Array.from(s);
}

function PostHeader({ p, mine, onEdit, onDelete }) {
  const mini = useMiniUser(p.userId);
  const nav = useNavigate();
  return (
    <header className="post-head">
      <button className="post-who" onClick={() => nav(`/profile/${p.userId}`)}>
        <img className="avatar" src={mini?.photo || FALLBACK} alt="" />
        <span>
          <span className="post-author">{mini?.name || "…"}</span>
          <time className="post-date">
            {p.createdAt?.toDate
              ? p.createdAt.toDate().toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
              : ""}
          </time>
        </span>
      </button>
      {mine && (
        <div className="post-tools">
          <button className="icon-btn sm" onClick={() => onEdit(p)} aria-label="Edit post" title="Edit">
            <Pencil size={17} />
          </button>
          <button className="icon-btn sm danger" onClick={() => onDelete(p.id, p.userId)} aria-label="Delete post" title="Delete">
            <Trash2 size={17} />
          </button>
        </div>
      )}
    </header>
  );
}

/* ============================== FEED ============================== */
export default function Feed() {
  const me = auth.currentUser;
  const uid = me?.uid || null;

  // create post
  const [postText, setPostText] = useState("");
  const [postFile, setPostFile] = useState(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const myMini = useMiniUser(uid);
  const postPreview = useMemo(() => (postFile ? URL.createObjectURL(postFile) : ""), [postFile]);
  useEffect(() => () => { if (postPreview) URL.revokeObjectURL(postPreview); }, [postPreview]);

  // posts
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  // inline edit
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");
  const [editFile, setEditFile] = useState(null);
  const [editPreview, setEditPreview] = useState("");
  const [editBusy, setEditBusy] = useState(false);

  const [sourceIds, setSourceIds] = useState([]); // me + friends

  // build source set
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!uid) return;
      const friends = await myFriendIds(uid).catch(() => []); // still show my own posts
      if (!alive) return;
      setSourceIds([uid, ...friends]);
    })();
    return () => (alive = false);
  }, [uid]);

  // live posts from sources
  useEffect(() => {
    if (!uid || sourceIds.length === 0) return;
    const qy = query(
      collection(db, "Posts"),
      where("userId", "in", sourceIds.slice(0, 10)), // Firestore "in" limit 10; expand if needed by batching
      orderBy("createdAt", "desc")
    );
    const unsub = onSnapshot(
      qy,
      (snap) => {
        setPosts(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter((p) => p.text || p.image) // ignore empties
        );
        setLoading(false);
      },
      () => {
        setPosts([]);
        setLoading(false);
      }
    );
    return unsub;
  }, [uid, sourceIds]);

  /* ---------- create ---------- */
  async function uploadImage(file, pathPrefix) {
    const fname = `${Date.now()}_${file.name || "image.jpg"}`;
    const r = ref(storage, `${pathPrefix}/${uid}/${fname}`);
    await uploadBytes(r, file);
    return await getDownloadURL(r);
  }

  const createPost = async () => {
    if (!uid || (!postText.trim() && !postFile)) return;
    try {
      setCreating(true);
      setCreateError("");
      let imageUrl = "";
      if (postFile) imageUrl = await uploadImage(postFile, "posts");

      const refDoc = doc(collection(db, "Posts"));
      await setDoc(refDoc, {
        userId: uid,
        text: (postText || "").trim(),
        image: imageUrl,
        createdAt: new Date(),
        likes: [],
      });

      setPostText("");
      setPostFile(null);
    } catch (e) {
      console.error("create post failed:", e);
      setCreateError("Your post wasn't shared. Check your connection and try again.");
    } finally {
      setCreating(false);
    }
  };

  /* ---------- edit ---------- */
  const beginEdit = (p) => {
    if (p.userId !== uid) return;
    setEditingId(p.id);
    setEditText(p.text || "");
    setEditFile(null);
    setEditPreview(p.image || "");
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditText("");
    setEditFile(null);
    setEditPreview("");
    setEditBusy(false);
  };

  const saveEdit = async (p) => {
    if (p.userId !== uid) return;
    try {
      setEditBusy(true);
      let newImage = editPreview || "";
      if (editFile) newImage = await uploadImage(editFile, "posts");

      await updateDoc(doc(db, "Posts", p.id), {
        text: (editText || "").trim(),
        image: newImage,
        updatedAt: serverTimestamp(),
      });

      cancelEdit();
    } catch {
      setEditBusy(false);
    }
  };

  /* ---------- delete ---------- */
  const removePost = async (postId, ownerId) => {
    if (ownerId !== uid) return;
    try {
      await deleteDoc(doc(db, "Posts", postId));
    } catch {}
  };

  /* ---------- render ---------- */
  const pickEditImage = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setEditFile(f);
    setEditPreview(URL.createObjectURL(f));
  };

  return (
    <div className="feed">
      <header className="feed-header">
        <div>
          <span className="feed-eyebrow"><i /> Your space, your pace</span>
          <h1>Your people, <em>in one place.</em></h1>
          <p>Little moments from the people who matter most.</p>
        </div>
        <div className="feed-header-stamp" aria-hidden="true">
          <Sparkles size={23} />
        </div>
      </header>

      <section className="feed-welcome" aria-label="Your Livespace">
        <div className="feed-welcome-copy">
          <span className="welcome-kicker">A little closer, every day</span>
          <h2>Life happens<br />better together.</h2>
          <p>Share what’s new, cheer each other on, and make this space yours.</p>
          <a className="welcome-link" href="#feed-composer">
            Share a moment <ArrowRight size={15} aria-hidden="true" />
          </a>
        </div>
        <div className="feed-welcome-art" aria-hidden="true">
          <span className="welcome-orb welcome-orb-one" />
          <span className="welcome-orb welcome-orb-two" />
          <span className="welcome-orbit" />
          <span className="welcome-chat"><Heart size={23} fill="currentColor" /></span>
          <span className="welcome-note welcome-note-one">✦</span>
          <span className="welcome-note welcome-note-two">♡</span>
          <Sparkles size={28} />
        </div>
      </section>

      {/* composer */}
      <section className="card compose" id="feed-composer" aria-label="New post">
        <img className="avatar" src={myMini?.photo || FALLBACK} alt="" />
        <div className="compose-main">
          <span className="compose-label">Share a little something</span>
          <textarea
            placeholder="What’s on your mind?"
            aria-label="What's on your mind?"
            rows={2}
            value={postText}
            onChange={(e) => setPostText(e.target.value)}
          />
          {postPreview && (
            <div className="compose-preview">
              <img src={postPreview} alt="Selected" />
              <button className="icon-btn sm" onClick={() => setPostFile(null)} aria-label="Remove photo">
                <X size={18} />
              </button>
            </div>
          )}
          {createError && <p className="field-error" role="alert">{createError}</p>}
          <div className="compose-row">
            <div className="compose-actions">
              <label className="compose-action">
                <ImagePlus size={18} aria-hidden="true" /> Photo
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    setPostFile(e.target.files?.[0] || null);
                    e.target.value = "";
                  }}
                />
              </label>
              <button type="button" className="compose-action" onClick={() => setPostText((t) => `${t}${t ? " " : ""}\u2728`)}>
                <Smile size={18} aria-hidden="true" /> Feeling
              </button>
            </div>
            <button
              className="btn btn-primary share-post"
              disabled={creating || (!postText.trim() && !postFile)}
              onClick={createPost}
            >
              {creating ? "Posting…" : "Share post"}
              {!creating && <ChevronRight size={17} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </section>

      <nav className="feed-tabs" aria-label="Feed filters">
        <button className="is-active" type="button">For you</button>
        <button type="button">Following</button>
        <button className="feed-sort" type="button">Latest <ChevronRight size={14} /></button>
      </nav>

      {/* posts */}
      {loading &&
        [0, 1].map((i) => (
          <div key={i} className="card post" aria-hidden="true">
            <div className="post-who">
              <div className="skel avatar" />
              <div className="skel" style={{ width: 150, height: 16 }} />
            </div>
            <div className="skel" style={{ height: 200, marginTop: 16 }} />
          </div>
        ))}

      {!loading && posts.length === 0 && (
        <div className="card empty">
          <Mark />
          <h3>It's quiet in here</h3>
          <p>Share your first post above, or search for friends to fill this space.</p>
        </div>
      )}

      {posts.map((p) => (
        <article key={p.id} className="card post">
          <PostHeader p={p} mine={p.userId === uid} onEdit={beginEdit} onDelete={removePost} />

          {editingId !== p.id ? (
            <>
              {p.text && <p className="post-text">{p.text}</p>}
              {p.image && <img className="post-image" src={p.image} alt="" loading="lazy" />}

              <div className="post-bar">
                <Likefeature
                  postId={p.id}
                  postOwnerId={p.userId}
                  likes={p.likes || []}
                  currentUserId={uid}
                  onChange={(likes) =>
                    setPosts((prev) => prev.map((x) => (x.id === p.id ? { ...x, likes } : x)))
                  }
                />
              </div>

              <Comments post={p} currentUserId={uid} />
            </>
          ) : (
            <div className="post-edit">
              <textarea
                className="input"
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                rows={4}
                aria-label="Edit post"
              />
              {editPreview && <img className="post-image" src={editPreview} alt="" />}
              <div className="btn-row">
                <label className="btn">
                  <ImagePlus size={18} aria-hidden="true" /> {editPreview ? "Replace photo" : "Add photo"}
                  <input type="file" accept="image/*" className="sr-only" onChange={pickEditImage} />
                </label>
                {editPreview && (
                  <button
                    className="btn"
                    onClick={() => {
                      setEditFile(null);
                      setEditPreview("");
                    }}
                  >
                    Remove photo
                  </button>
                )}
                <span className="spacer" />
                <button className="btn" disabled={editBusy} onClick={cancelEdit}>Cancel</button>
                <button className="btn btn-primary" disabled={editBusy} onClick={() => saveEdit(p)}>
                  {editBusy ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}
