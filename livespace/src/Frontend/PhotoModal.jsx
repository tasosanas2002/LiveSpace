import React, { useEffect, useState } from "react";
import { db, storage } from "./firebase";
import {
  doc, getDoc, updateDoc, setDoc, addDoc, collection, serverTimestamp, query, where, getDocs, deleteDoc
} from "firebase/firestore";
import { ref as storageRef, deleteObject } from "firebase/storage";
import Likefeature from "./Likefeature";
import Comments from "./Comments";
import { X } from "lucide-react";
import "./Photos.css";

const LABEL = { post: "Post photo", profile: "Profile photo", cover: "Cover photo" };

export default function PhotoModal({
  photo,         // { id, userId, url, type: 'post'|'profile'|'cover', postId? }
  currentUserId,
  onClose,
  onDeleted = () => {}, // now can receive (deletedId, deletedPhoto)
}) {
  const [post, setPost] = useState(null);
  const isOwner = currentUserId && photo?.userId === currentUserId;

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!photo?.postId) { setPost(null); return; }
      const snap = await getDoc(doc(db, "Posts", photo.postId));
      if (alive) setPost(snap.exists() ? { id: snap.id, ...snap.data() } : null);
    })();
    return () => { alive = false; };
  }, [photo?.postId]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Create a post thread for this photo if it doesn't have one yet
  const createThread = async () => {
    if (!isOwner || !photo?.url) return;
    const newRef = doc(collection(db, "Posts"));
    await setDoc(newRef, {
      userId: currentUserId,
      text: "",
      image: photo.url,
      createdAt: new Date(),
      likes: [],
    });

    // backfill postId into Photo doc (and any dupes matching same url/type)
    const qy = query(
      collection(db, "Photos"),
      where("userId", "==", currentUserId),
      where("url", "==", photo.url),
      where("type", "==", photo.type)
    );
    const snap = await getDocs(qy);
    await Promise.all(snap.docs.map(d => updateDoc(d.ref, { postId: newRef.id })));

    setPost({ id: newRef.id, userId: currentUserId, text: "", image: photo.url, createdAt: new Date(), likes: [] });
  };

  const deleteFromPhotos = async () => {
    if (!isOwner || !photo?.id) return;

    // If it's the active profile/cover, clear it in the Users document
    try {
      if (photo.type === "profile") {
        await updateDoc(doc(db, "Users", currentUserId), { photo: "" });
      } else if (photo.type === "cover") {
        await updateDoc(doc(db, "Users", currentUserId), { coverPhoto: "" });
      }
    } catch (e) {
      console.error("Clearing user header field failed:", e);
    }

    // Best-effort: also remove the underlying storage object for this URL
    try {
      if (photo.url) {
        const objRef = storageRef(storage, photo.url);
        await deleteObject(objRef);
      }
    } catch (e) {
      // Non-fatal if it fails (e.g., permission / already deleted)
      console.warn("deleteObject warning:", e?.message || e);
    }

    // Remove from Photos collection
    await deleteDoc(doc(db, "Photos", photo.id));

    // Let parent update UI (also pass the full photo for local header fix)
    onDeleted(photo.id, photo);
    onClose();
  };

  return (
    <div className="lightbox" onClick={onClose}>
      <div
        className="lightbox-card"
        role="dialog"
        aria-modal="true"
        aria-label={LABEL[photo?.type] || "Photo"}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="lightbox-img">
          <img src={photo?.url} alt="" />
        </div>

        <div className="lightbox-side">
          <header>
            <h2>{LABEL[photo?.type] || "Photo"}</h2>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={21} />
            </button>
          </header>

          {post ? (
            <>
              <Likefeature
                postId={post.id}
                postOwnerId={post.userId}
                likes={post.likes || []}
                currentUserId={currentUserId}
                onChange={(newLikes) => setPost((p) => ({ ...p, likes: newLikes }))}
              />
              <Comments post={post} currentUserId={currentUserId} />
            </>
          ) : (
            <p className="muted">
              {isOwner
                ? "Share this photo as a post so friends can hype and comment on it."
                : "Hypes and comments aren't open for this photo."}
            </p>
          )}

          {isOwner && (
            <div className="lightbox-tools">
              {!post && (
                <button className="btn btn-primary" onClick={createThread}>Share as post</button>
              )}
              <button className="btn danger" onClick={deleteFromPhotos}>Delete photo</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
