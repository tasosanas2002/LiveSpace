// Comments.jsx
import React, { useEffect, useState, useRef } from "react";
import { Pencil, SendHorizontal, Trash2 } from "lucide-react";
import { db } from "./firebase";
import "./Feed.css";
import {
  addDoc, collection, serverTimestamp, onSnapshot, query, orderBy,
  doc, getDoc, deleteDoc, updateDoc
} from "firebase/firestore";

const FALLBACK_IMAGE = "https://i.imgur.com/qzsiOuh.png";
const FIREBASE_DEFAULT_IMAGE =
  "https://firebasestorage.googleapis.com/v0/b/livespacezone.appspot.com/o/profilePictures%2Fdefaultavatar.jpg?alt=media";

async function notifyComment({ postOwnerId, commenterId, postId, text }) {
  if (!postOwnerId || !commenterId || postOwnerId === commenterId) return;

  const meSnap = await getDoc(doc(db, "Users", commenterId));
  const me = meSnap.exists() ? meSnap.data() : {};
  const actorFirstName = me.firstName || "";
  const actorLastName  = me.lastName || "";
  const actorPhoto     =
    !me.photo || me.photo === "" || me.photo === FIREBASE_DEFAULT_IMAGE
      ? FALLBACK_IMAGE
      : me.photo;

  await addDoc(collection(db, "Notifications"), {
    recipientId: postOwnerId,
    actorId: commenterId,
    actorFirstName,
    actorLastName,
    actorPhoto,
    type: "comment",
    postId,
    text: text || "",
    createdAt: serverTimestamp(),
    read: false,
  });
}

function normalizeUser(u) {
  if (!u) return { name: "Someone", photo: FALLBACK_IMAGE };
  const name = `${u.firstName || ""} ${u.lastName || ""}`.trim() || u.email || "Someone";
  const photo =
    !u.photo || u.photo === "" || u.photo === FIREBASE_DEFAULT_IMAGE
      ? FALLBACK_IMAGE
      : u.photo;
  return { name, photo };
}

export default function Comments({ post, currentUserId }) {
  const [items, setItems] = useState([]);
  const [text, setText] = useState("");

  // user lookups
  const [userCache, setUserCache] = useState({});
  const loadingUsersRef = useRef(new Set());

  // edit state
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState("");

  useEffect(() => {
    if (!post?.id) return;
    const qy = query(
      collection(db, "Posts", post.id, "Comments"),
      orderBy("createdAt", "asc")
    );
    const unsub = onSnapshot(qy, (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setItems(rows);

      const missing = new Set(rows.map((r) => r.userId).filter(Boolean));
      missing.forEach((uid) => {
        if (userCache[uid] || loadingUsersRef.current.has(uid)) return;
        loadingUsersRef.current.add(uid);
        getDoc(doc(db, "Users", uid))
          .then((snap) => {
            const val = normalizeUser(snap.exists() ? snap.data() : null);
            setUserCache((prev) => ({ ...prev, [uid]: val }));
          })
          .finally(() => loadingUsersRef.current.delete(uid));
      });
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post?.id]);

  const canDelete = (c) =>
    !!currentUserId && (currentUserId === c.userId || currentUserId === post?.userId);
  const canEdit = (c) => !!currentUserId && currentUserId === c.userId;

  const submit = async () => {
    const t = (text || "").trim();
    if (!t || !post?.id || !currentUserId) return;

    await addDoc(collection(db, "Posts", post.id, "Comments"), {
      postId: post.id,
      userId: currentUserId,
      text: t,
      createdAt: serverTimestamp(),
    });

    await notifyComment({
      postOwnerId: post.userId,
      commenterId: currentUserId,
      postId: post.id,
      text: t
    });

    setText("");
  };

  const handleDelete = async (commentId) => {
    if (!post?.id || !commentId) return;
    try {
      await deleteDoc(doc(db, "Posts", post.id, "Comments", commentId));
    } catch (e) {
      console.error("Delete comment failed:", e);
    }
  };

  // --- Edit handlers ---
  const startEdit = (comment) => {
    setEditingId(comment.id);
    setEditText(comment.text || "");
  };
  const cancelEdit = () => {
    setEditingId(null);
    setEditText("");
  };
  const saveEdit = async () => {
    const t = (editText || "").trim();
    if (!t || !post?.id || !editingId) return; // prevent blank edits
    try {
      await updateDoc(doc(db, "Posts", post.id, "Comments", editingId), {
        text: t,
        editedAt: serverTimestamp(),
      });
      setEditingId(null);
      setEditText("");
      // onSnapshot will refresh the list
    } catch (e) {
      console.error("Edit comment failed:", e);
    }
  };

  return (
    <div className="comments">
      {items.length > 0 && (
        <ul className="comment-list">
          {items.map((c) => {
            const u = userCache[c.userId] || { name: "…", photo: FALLBACK_IMAGE };
            const ts = c.createdAt?.seconds
              ? new Date(c.createdAt.seconds * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
              : "";

            return (
              <li key={c.id} className="comment">
                <img className="avatar sm" src={u.photo} alt="" />

                {editingId === c.id ? (
                  <div className="comment-edit">
                    <textarea
                      className="input"
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      rows={2}
                      aria-label="Edit comment"
                    />
                    <div className="btn-row">
                      <button onClick={saveEdit} className="btn btn-sm btn-primary">Save</button>
                      <button onClick={cancelEdit} className="btn btn-sm">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="comment-main">
                      <div className="comment-bubble">
                        <strong>{u.name}</strong>
                        <p>{c.text}</p>
                      </div>
                      <div className="comment-meta">
                        {ts}{c.editedAt ? " · edited" : ""}
                      </div>
                    </div>
                    <div className="comment-actions">
                      {canEdit(c) && (
                        <button onClick={() => startEdit(c)} className="icon-btn sm" aria-label="Edit comment" title="Edit">
                          <Pencil size={15} />
                        </button>
                      )}
                      {canDelete(c) && (
                        <button onClick={() => handleDelete(c.id)} className="icon-btn sm danger" aria-label="Delete comment" title="Delete">
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form
        className="comment-form"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          className="input"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Write a comment"
          aria-label="Write a comment"
        />
        <button type="submit" className="icon-btn" disabled={!text.trim()} aria-label="Post comment">
          <SendHorizontal size={19} />
        </button>
      </form>
    </div>
  );
}
