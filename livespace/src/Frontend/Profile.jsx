import React, { useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, verifyBeforeUpdateEmail, reauthenticateWithCredential, EmailAuthProvider, reauthenticateWithPopup, GoogleAuthProvider } from "firebase/auth";
import { auth, db, storage } from "./firebase";

import {
  doc, getDoc, setDoc, updateDoc, collection, getDocs, addDoc,
  query, where, orderBy, serverTimestamp, deleteDoc, onSnapshot,
  getCountFromServer, limit, deleteField
} from "firebase/firestore";

import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { useNavigate, useParams } from "react-router-dom";

import PhotoModal from "./PhotoModal";
// ⛔️ Navbar removed — now mounted globally in App.jsx
import ProfileInfo from "./Profileinfo";
import Likefeature from "./Likefeature";
import FriendButton from "./FriendButton";
import Comments from "./Comments";
import FriendList from "./FriendList";
import { withContinueUrl } from "./authLinks";
import { Huddle, Mark } from "./Brand";
import { Camera, Image as ImageIcon, ImagePlus, MessageCircle, Pencil, Trash2, X } from "lucide-react";

import "./Profile.css";

/* now put the constant */
const PRIV_FIELDS = [
  "phone", "phoneCountry", "phoneNumber",
  "sex", "birthday", "work", "city", "about", "email"
];

const FALLBACK_IMAGE = "https://i.imgur.com/qzsiOuh.png";
const DEFAULT_COVER =
  "https://img.freepik.com/free-photo/gray-abstract-wireframe-technology-background_53876-101941.jpg?semt=ais_hybrid&w=740";
const FIREBASE_DEFAULT_IMAGE =
  "https://firebasestorage.googleapis.com/v0/b/livespacezone.appspot.com/o/profilePictures%2Fdefaultavatar.jpg?alt=media";

function findFirstUrl(text = "") {
  const m = text.match(/https?:\/\/[^\s<>"')]+/i);
  return m ? m[0] : null;
}
function renderTextWithLinks(text = "") {
  const urlRe = /(https?:\/\/[^\s<>"')]+)/gi;
  const parts = text.split(urlRe);
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}
function extractYouTubeId(url = "") {
  try {
    const short = url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/i);
    if (short) return short[1];
    const watch = url.match(/[?&]v=([A-Za-z0-9_-]{6,})/i);
    if (watch) return watch[1];
    const embed = url.match(/youtube\.com\/embed\/([A-Za-z0-9_-]{6,})/i);
    if (embed) return embed[1];
    return null;
  } catch {
    return null;
  }
}
async function fetchYouTubeMeta(url) {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`
    );
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function areWeFriends(viewerId, profileId) {
  const frRef = collection(db, "FriendRequests");
  const [a, b] = await Promise.all([
    getDocs(query(frRef, where("fromId", "==", viewerId), where("toId", "==", profileId), where("status", "==", "accepted"))),
    getDocs(query(frRef, where("fromId", "==", profileId), where("toId", "==", viewerId), where("status", "==", "accepted"))),
  ]);
  return a.size > 0 || b.size > 0;
}
async function getActorInfo(uid) {
  const snap = await getDoc(doc(db, "Users", uid));
  if (!snap.exists()) return { name: "Someone", photo: FALLBACK_IMAGE };
  const u = snap.data();
  const name = `${u.firstName || ""} ${u.lastName || ""}`.trim() || (u.email || "Someone");
  const photo =
    !u.photo || u.photo === "" || u.photo === FIREBASE_DEFAULT_IMAGE ? FALLBACK_IMAGE : u.photo;
  return { name, photo };
}
async function getFriendIds(uid) {
  const frRef = collection(db, "FriendRequests");
  const [fromAcc, toAcc] = await Promise.all([
    getDocs(query(frRef, where("fromId", "==", uid), where("status", "==", "accepted"))),
    getDocs(query(frRef, where("toId", "==", uid), where("status", "==", "accepted"))),
  ]);
  const ids = new Set();
  fromAcc.forEach((d) => ids.add(d.data().toId));
  toAcc.forEach((d) => ids.add(d.data().fromId));
  return [...ids];
}
async function shouldNotify(subscriberId, publisherId) {
  try {
    const snap = await getDoc(doc(db, "NotificationPrefs", `${subscriberId}__${publisherId}`));
    if (!snap.exists()) return true;
    return !!snap.data().enabled;
  } catch { return false; }
}
async function notifyFriendsOf(publisherId, payload) {
  try {
    const friends = await getFriendIds(publisherId);
    const actor = await getActorInfo(publisherId);
    await Promise.all(
      friends.map(async (fid) => {
        if (!(await shouldNotify(fid, publisherId))) return;
        await addDoc(collection(db, "Notifications"), {
          recipientId: fid,
          actorId: publisherId,
          actorName: actor.name,
          actorPhoto: actor.photo,
          type: payload.type,
          postId: payload.postId || "",
          text: payload.text || "",
          createdAt: serverTimestamp(),
          read: false,
        });
      })
    );
  } catch (e) {
    console.error("notifyFriendsOf error:", e);
  }
}
async function recordPhoto(userId, url, type) {
  try {
    const qy = query(
      collection(db, "Photos"),
      where("userId", "==", userId),
      where("url", "==", url),
      where("type", "==", type)
    );
    const snap = await getDocs(qy);
    if (!snap.empty) return snap.docs[0].id;
    const docRef = await addDoc(collection(db, "Photos"), {
      userId, url, type, createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (e) {
    console.error("recordPhoto error:", e);
    return null;
  }
}
async function createImagePost(userId, imageUrl, text) {
  const newPostRef = doc(collection(db, "Posts"));
  await setDoc(newPostRef, {
    userId, text: text || "", image: imageUrl, createdAt: new Date(), likes: [],
  });
  await notifyFriendsOf(userId, { type: "post", postId: newPostRef.id, text });
  return newPostRef.id;
}

export default function Profile() {
  const navigate = useNavigate();
  const params = useParams();
  const [authReady, setAuthReady] = useState(false);

  const [viewingUserId, setViewingUserId] = useState(null);
  const [userData, setUserData] = useState(null);
  const [coverPhoto, setCoverPhoto] = useState(DEFAULT_COVER);
  const [loading, setLoading] = useState(true);

  const [editing, setEditing] = useState(false);
  const [profileForm, setProfileForm] = useState({
    phone: "", email: "", sex: "Male", birthday: "", work: "", about: "", city: "",
  });

  // ⛔️ Removed searchTerm/searchResults; Navbar now owns search

  const [postText, setPostText] = useState("");
  const [postImage, setPostImage] = useState(null);
  const [posts, setPosts] = useState([]);
  const [activePhoto, setActivePhoto] = useState(null);

  const [friendCount, setFriendCount] = useState(0);
  const [photosCount, setPhotosCount] = useState(0);
  const [recentPhotos, setRecentPhotos] = useState([]);
const [editingPostId, setEditingPostId] = useState(null);
const [editText, setEditText] = useState("");
const [editImageFile, setEditImageFile] = useState(null);
const [editImagePreview, setEditImagePreview] = useState(""); // url or ""
const [editBusy, setEditBusy] = useState(false);
  const [isFriends, setIsFriends] = useState(false);

  const isOwnProfile = useMemo(
    () => auth.currentUser?.uid && viewingUserId && auth.currentUser.uid === viewingUserId,
    [viewingUserId, auth.currentUser?.uid]
  );

  /* ---------- Auth + routing ---------- */
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (!user) { navigate("/login"); return; }
      setAuthReady(true);
    });
    return () => unsub();
  }, [navigate]);

  useEffect(() => {
    if (!authReady) return;
    const uidToView = params.uid || auth.currentUser?.uid;
    setViewingUserId(uidToView || null);
  }, [authReady, params.uid]);

  /* ---------- Load profile + posts + photos ---------- */
  useEffect(() => {
    if (!viewingUserId) return;
    let mounted = true;

    (async () => {
      setLoading(true);
      try {
        const userRef = doc(db, "Users", viewingUserId);
        const snap = await getDoc(userRef);

        if (!snap.exists() && auth.currentUser?.uid === viewingUserId) {
          await setDoc(
            userRef,
            { email: auth.currentUser.email || "", memberSince: serverTimestamp() },
            { merge: true }
          );
        }

        const loaded = await getDoc(userRef);

if (!mounted) return;

if (loaded.exists()) {
  const data = loaded.data();

  // merge private profile for owner
  let privateData = {};
  if (auth.currentUser?.uid === viewingUserId) {
    const privSnap = await getDoc(doc(db, "Users", viewingUserId, "private", "profile"));
    if (privSnap.exists()) privateData = privSnap.data();
  }
  const merged = (auth.currentUser?.uid === viewingUserId) ? { ...data, ...privateData } : data;
const visibility = {};
PRIV_FIELDS.forEach((f) => {
  if (auth.currentUser?.uid === viewingUserId) {
    // owner: check presence in privateData
    visibility[f] = privateData && Object.prototype.hasOwnProperty.call(privateData, f)
      ? "private"
      : "public";
  } else {
    // someone else's profile: if not in public doc, treat as private
    visibility[f] = Object.prototype.hasOwnProperty.call(data, f)
      ? "public"
      : "private";
  } });

  if (data.deleted === true || data.active === false) {
    setUserData(null);
if (auth.currentUser?.uid !== viewingUserId) {
  navigate("/"); 
}

    setCoverPhoto(DEFAULT_COVER);
    setProfileForm({
      phone: "", email: "", sex: "Male", birthday: "", work: "", about: "", city: "",
    });
    return;
  }

  const photo =
    !merged.photo || merged.photo === "" || merged.photo === FIREBASE_DEFAULT_IMAGE
      ? FALLBACK_IMAGE
      : merged.photo;

  const cover =
    !merged.coverPhoto || merged.coverPhoto === ""
      ? DEFAULT_COVER
      : merged.coverPhoto;

  setUserData({ ...merged, photo, visibility });
  setCoverPhoto(cover);
  setProfileForm({
    phone: merged.phone || "",
    phoneCountry: merged.phoneCountry || "US",
    phoneNumber: merged.phoneNumber ?? "",
    email: merged.email || "",
    sex: merged.sex || "Male",
    birthday: merged.birthday || "",
    work: merged.work || "",
    about: merged.about || "",
    city: merged.city || "",
    visibility,
  });
} else {
  // Doc doesn’t exist at all
  setUserData(null);
  setCoverPhoto(DEFAULT_COVER);
  setProfileForm({
    phone: "", email: "", sex: "Male", birthday: "", work: "", about: "", city: "",
  });
}


        await fetchPosts(viewingUserId);
        await refreshFriendCount(viewingUserId);
        await refreshPhotoCount(viewingUserId);
        await fetchRecentPhotos(viewingUserId);
      } catch (err) {
        console.error("Error loading viewing profile:", err);
      } finally {
        if (mounted) setLoading(false);
      }
    })();

    return () => { mounted = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewingUserId]);

  // live friend count
  useEffect(() => {
    if (!viewingUserId) return;
    const frRef = collection(db, "FriendRequests");

    const unsub1 = onSnapshot(
      query(frRef, where("fromId", "==", viewingUserId), where("status", "==", "accepted")),
      () => refreshFriendCount(viewingUserId)
    );
    const unsub2 = onSnapshot(
      query(frRef, where("toId", "==", viewingUserId), where("status", "==", "accepted")),
      () => refreshFriendCount(viewingUserId)
    );

    return () => { unsub1(); unsub2(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewingUserId]);

  // live photos box
  useEffect(() => {
    if (!viewingUserId) return;
    const unsub = onSnapshot(
      query(collection(db, "Photos"), where("userId", "==", viewingUserId)),
      async () => {
        await refreshPhotoCount(viewingUserId);
        await fetchRecentPhotos(viewingUserId);
      }
    );
    return () => unsub();
  }, [viewingUserId]);

  // track friendship
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!auth.currentUser?.uid || !viewingUserId || auth.currentUser.uid === viewingUserId) {
        if (alive) setIsFriends(false);
        return;
      }
      const yes = await areWeFriends(auth.currentUser.uid, viewingUserId);
      if (alive) setIsFriends(yes);
    })();
    return () => { alive = false; };
  }, [auth.currentUser?.uid, viewingUserId]);

  /* ---------- Fetch posts ---------- */
  const fetchPosts = async (uid) => {
    if (!uid) return;
    try {
      const qy = query(collection(db, "Posts"), where("userId", "==", uid), orderBy("createdAt", "desc"));
      const snap = await getDocs(qy);

      const loaded = await Promise.all(
        snap.docs.map(async (d) => {
          const post = { id: d.id, ...d.data() };
          const url = findFirstUrl(post.text || "");
          if (url && (url.includes("youtube.com") || url.includes("youtu.be"))) {
            const meta = await fetchYouTubeMeta(url);
            if (meta) {
              post.youtubeMeta = { url, title: meta.title, thumbnail: meta.thumbnail_url };
            } else {
              const ytId = extractYouTubeId(url);
              if (ytId) {
                post.youtubeMeta = {
                  url, title: "YouTube video",
                  thumbnail: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
                };
              }
            }
          }
          return post;
        })
      );
      setPosts(loaded.filter((p) => p.text || p.image));
    } catch (err) {
      console.error("Error fetching posts:", err);
    }
  };

  async function refreshFriendCount(uid) {
    try {
      if (!uid) return;
      const frRef = collection(db, "FriendRequests");
      const [fromAccepted, toAccepted] = await Promise.all([
        getCountFromServer(query(frRef, where("fromId", "==", uid), where("status", "==", "accepted"))),
        getCountFromServer(query(frRef, where("toId", "==", uid), where("status", "==", "accepted"))),
      ]);
      setFriendCount(fromAccepted.data().count + toAccepted.data().count);
    } catch (e) {
      console.error("Friend count error:", e);
      setFriendCount(0);
    }
  }

  async function deletePostPhotoRecord(uid, url) {
  try {
    if (!uid || !url) return;
    const photosQ = query(
      collection(db, "Photos"),
      where("userId", "==", uid),
      where("url", "==", url),
      where("type", "==", "post")
    );
    const snap = await getDocs(photosQ);
    await Promise.all(snap.docs.map((d) => deleteDoc(doc(db, "Photos", d.id))));
  } catch (e) {
    console.error("deletePostPhotoRecord error:", e);
  }
}


  async function refreshPhotoCount(uid) {
    try {
      if (!uid) return;
      const cnt = await getCountFromServer(query(collection(db, "Photos"), where("userId", "==", uid)));
      setPhotosCount(cnt.data().count || 0);
    } catch (e) {
      console.error("Photo count error:", e);
      setPhotosCount(0);
    }
  }

  // client-side sort/limit for photos grid
  async function fetchRecentPhotos(uid) {
    try {
      if (!uid) return;
      const snap = await getDocs(
        query(collection(db, "Photos"), where("userId", "==", uid))
      );
      const items = snap.docs
        .map((d) => {
          const data = d.data();
          const ts =
            (data.createdAt?.toMillis?.() && data.createdAt.toMillis()) ||
            (data.createdAt?.seconds && data.createdAt.seconds * 1000) ||
            0;
          return { id: d.id, ...data, _ts: ts };
        })
        .sort((a, b) => b._ts - a._ts)
        .slice(0, 12);

      setRecentPhotos(items);
    } catch (e) {
      console.error("fetchRecentPhotos error:", e);
      setRecentPhotos([]);
    }
  }

  const startEditPost = (post) => {
  if (!post || post.userId !== auth.currentUser?.uid) return;
  setEditingPostId(post.id);
  setEditText(post.text || "");
  setEditImageFile(null);
  setEditImagePreview(post.image || ""); // keep current image as preview
};

const cancelEditPost = () => {
  setEditingPostId(null);
  setEditText("");
  setEditImageFile(null);
  setEditImagePreview("");
  setEditBusy(false);
};

const saveEditPost = async (post) => {
  if (!post || post.userId !== auth.currentUser?.uid) return;
  try {
    setEditBusy(true);

    // 1) decide the image to write
    let newImageUrl = editImagePreview || ""; // could be "" if removed
    const previousImageUrl = post.image || "";

    if (editImageFile) {
      // user picked a new file -> upload
      const imageRef = ref(storage, `posts/${auth.currentUser.uid}_${Date.now()}`);
      await uploadBytes(imageRef, editImageFile);
      newImageUrl = await getDownloadURL(imageRef);
    }

    // 2) update Firestore post
    await updateDoc(doc(db, "Posts", post.id), {
      text: (editText || "").trim(),
      image: newImageUrl,                 // '' if removed
      updatedAt: serverTimestamp(),
    });

    // 3) maintain Photos collection
    //    - if we replaced/added image -> record it
    if (newImageUrl && newImageUrl !== previousImageUrl) {
      await recordPhoto(auth.currentUser.uid, newImageUrl, "post");
    }
    //    - if we removed or replaced a previous image -> delete its photo record
    if (previousImageUrl && previousImageUrl !== newImageUrl) {
      await deletePostPhotoRecord(auth.currentUser.uid, previousImageUrl);
    }

    // 4) refresh/patch local state
    // simplest: refetch this user's posts
    await fetchPosts(viewingUserId);

    // done
    cancelEditPost();
  } catch (e) {
    console.error("saveEditPost error:", e);
    setEditBusy(false);
  }
};


  /* ---------- Uploads ---------- */
  const handleUploadProfile = async (file) => {
    if (!file || !auth.currentUser || !isOwnProfile) return;
    try {
      const uid = auth.currentUser.uid;
      const imageRef = ref(storage, `profilePictures/${uid}`);
      await uploadBytes(imageRef, file);
      const url = await getDownloadURL(imageRef);

      await updateDoc(doc(db, "Users", uid), { photo: url });
      setUserData((p) => ({ ...p, photo: url }));

      await recordPhoto(uid, url, "profile");
      await createImagePost(uid, url, "Updated profile picture");

      await Promise.all([fetchPosts(uid), fetchRecentPhotos(uid), refreshPhotoCount(uid)]);
    } catch (err) {
      console.error("Error upload profile:", err);
    }
  };

  const handleUploadCover = async (file) => {
    if (!file || !auth.currentUser || !isOwnProfile) return;
    try {
      const uid = auth.currentUser.uid;
      const coverRef = ref(storage, `coverPhotos/${uid}`);
      await uploadBytes(coverRef, file);
      const url = await getDownloadURL(coverRef);

      await updateDoc(doc(db, "Users", uid), { coverPhoto: url });
      setCoverPhoto(url);

      await recordPhoto(uid, url, "cover");
      await createImagePost(uid, url, "Updated cover photo");

      await Promise.all([fetchPosts(uid), fetchRecentPhotos(uid), refreshPhotoCount(uid)]);
    } catch (err) {
      console.error("Error upload cover:", err);
    }
  };

  /* ---------- Posts (create/delete) ---------- */
  const handleCreatePost = async () => {
    if (!auth.currentUser || !isOwnProfile) return;
    try {
      let imageUrl = "";
      if (postImage) {
        const imageRef = ref(storage, `posts/${auth.currentUser.uid}_${Date.now()}`);
        await uploadBytes(imageRef, postImage);
        imageUrl = await getDownloadURL(imageRef);
      }

      const newRef = doc(collection(db, "Posts"));
      await setDoc(newRef, {
        userId: auth.currentUser.uid,
        text: (postText || "").trim(),
        image: imageUrl,
        createdAt: new Date(),
        likes: [],
      });

      if (imageUrl) await recordPhoto(auth.currentUser.uid, imageUrl, "post");

      await notifyFriendsOf(auth.currentUser.uid, {
        type: "post", postId: newRef.id, text: (postText || "").trim(),
      });

      setPostText("");
      setPostImage(null);
      await fetchPosts(auth.currentUser.uid);
      await fetchRecentPhotos(auth.currentUser.uid);
      await refreshPhotoCount(auth.currentUser.uid);
    } catch (err) {
      console.error("Error creating post:", err);
    }
  };

  const handleDeletePost = async (postId) => {
    const target = posts.find((p) => p.id === postId);
    if (!target || target.userId !== auth.currentUser?.uid) return;

    try {
      await deleteDoc(doc(db, "Posts", postId));
      setPosts((p) => p.filter((x) => x.id !== postId));

      if (target.image) {
        const photosQ = query(
          collection(db, "Photos"),
          where("userId", "==", auth.currentUser.uid),
          where("url", "==", target.image),
          where("type", "==", "post")
        );
        const photosSnap = await getDocs(photosQ);
        const deletions = photosSnap.docs.map((d) => deleteDoc(doc(db, "Photos", d.id)));
        await Promise.all(deletions);
      }
    } catch (err) {
      console.error("Error deleting post (and photo):", err);
    }
  };

  // Save/Cancel profile
  const handleSaveProfile = async () => {
  if (!auth.currentUser || !isOwnProfile) return;
  try {
    // === Email change flow (verify-before-update) ===
    try {
      const currentAuthEmail = auth.currentUser?.email || "";
      const newEmail = (profileForm.email || "").trim();
      const emailChanged = newEmail && newEmail !== currentAuthEmail;
      if (emailChanged) {
        // Re-authenticate (password users or Google popup)
        const isPasswordUser = auth.currentUser.providerData.some(p => p.providerId === "password");
        if (isPasswordUser) {
          const pwd = profileForm._reauthPassword;
          if (!pwd) {
            alert("Please enter your current password to change your email.");
            return;
          }
          const cred = EmailAuthProvider.credential(currentAuthEmail, pwd);
          await reauthenticateWithCredential(auth.currentUser, cred);
        } else if (auth.currentUser.providerData.some(p => p.providerId === "google.com")) {
          const provider = new GoogleAuthProvider();
          await reauthenticateWithPopup(auth.currentUser, provider);
        }
        await withContinueUrl("/email-updated", (settings) =>
          verifyBeforeUpdateEmail(auth.currentUser, newEmail, settings)
        );
        alert("We sent a verification link to your NEW email. Click it to confirm, then sign in again.");
        window.__LS_VERIFY_EMAIL_SENT__ = true;
      }
    } catch (e) {
      console.error("Email update failed:", e);
      alert(e?.message || "Failed to initiate email change.");
      return;
    }
    // === End email flow ===

    const uid = auth.currentUser.uid;
    const vis = profileForm.visibility || {};
    const publicUpdate = {};
    const privateUpdate = {};

    const form = {
      phone: profileForm.phone ?? "",
      phoneCountry: profileForm.phoneCountry ?? "",
      phoneNumber: profileForm.phoneNumber ?? "",
      email: profileForm.email ?? "",
      sex: profileForm.sex ?? "Male",
      birthday: profileForm.birthday ?? "",
      work: profileForm.work ?? "",
      about: profileForm.about ?? "",
      city: profileForm.city ?? "",
    };
    delete form._reauthPassword;


    PRIV_FIELDS.forEach((f) => {
      const value = form[f] ?? null;
      if ((vis[f] || "public") === "private") {
        privateUpdate[f] = value;
        publicUpdate[f] = deleteField();
      } else {
        publicUpdate[f] = value;
        privateUpdate[f] = deleteField();
      }
    });

    
    // If verification pending, keep old email in Firestore
    if (typeof window !== "undefined" && window.__LS_VERIFY_EMAIL_SENT__) {
      form.email = auth.currentUser?.email || form.email || "";
      try { delete window.__LS_VERIFY_EMAIL_SENT__; } catch {}
    }

    const userRef = doc(db, "Users", uid);
    await setDoc(userRef, publicUpdate, { merge: true });
    await setDoc(doc(db, "Users", uid, "private", "profile"), privateUpdate, { merge: true });

    const re = await getDoc(userRef);
    const publicData = re.exists() ? re.data() : {};
    let privateData = {};
    const privSnap = await getDoc(doc(db, "Users", uid, "private", "profile"));
    if (privSnap.exists()) privateData = privSnap.data();

    const merged = { ...publicData, ...privateData };
    const photo =
      !merged.photo || merged.photo === "" || merged.photo === FIREBASE_DEFAULT_IMAGE
        ? FALLBACK_IMAGE
        : merged.photo;

    setUserData({ ...merged, photo, visibility: vis });
    setEditing(false);
  } catch (err) {
    console.error("Error saving profile:", err);
  }
};;
      const handleCancelEdit = () => {
    if (!userData) return;
    setProfileForm({
      phone: userData.phone || "",
      email: userData.email || "",
      sex: userData.sex || "Male",
      birthday: userData.birthday || "",
      work: userData.work || "",
      about: userData.about || "",
      city: userData.city || "",
    });
    setEditing(false);
  };

  if (loading) {
    return (
      <div className="profile" aria-label="Loading profile">
        <div className="skel profile-cover" />
        <div className="profile-head">
          <div className="skel profile-avatar" />
          <div className="skel" style={{ width: 220, height: 30, marginBottom: 14 }} />
        </div>
        <div className="profile-grid">
          <div className="skel" style={{ height: 380 }} />
          <div className="skel" style={{ height: 280 }} />
        </div>
      </div>
    );
  }

  if (!userData) {
    return (
      <div className="page">
        <div className="card empty">
          <Mark />
          <h3>This profile isn't available</h3>
          <p>The account may have been removed.</p>
        </div>
      </div>
    );
  }

  // open header photo in PhotoModal
  const openHeaderPhoto = async (type, url) => {
    if (!viewingUserId || !url) return;
    try {
      const qy = query(
        collection(db, "Photos"),
        where("userId", "==", viewingUserId),
        where("url", "==", url),
        where("type", "==", type)
      );
      const snap = await getDocs(qy);

      let photoId = null;
      let postId = null;

      if (snap.empty) {
        photoId = await recordPhoto(viewingUserId, url, type);
      } else {
        const d = snap.docs[0];
        photoId = d.id;
        postId = d.data().postId || null;
      }

      setActivePhoto({ id: photoId, userId: viewingUserId, url, type, postId });
    } catch (e) {
      console.error("openHeaderPhoto error:", e);
    }
  };

  const totalLikes = posts.reduce((acc, post) => acc + (post.likes?.length || 0), 0);

  const pickEditImage = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setEditImageFile(f);
    setEditImagePreview(URL.createObjectURL(f));
  };
  const hasCover = coverPhoto && coverPhoto !== DEFAULT_COVER;

  return (
    <div className="profile">
      {/* Cover */}
      <div className="profile-cover">
        {hasCover ? (
          <img
            src={coverPhoto}
            alt="Cover"
            onClick={() => openHeaderPhoto("cover", coverPhoto)}
            title="Open cover photo"
          />
        ) : (
          <Huddle align="xMidYMin" />
        )}
        {isOwnProfile && (
          <label className="btn btn-sm profile-cover-btn">
            <ImageIcon size={16} aria-hidden="true" /> Change cover
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => e.target.files?.[0] && handleUploadCover(e.target.files[0])}
            />
          </label>
        )}
      </div>

      {/* Name + actions */}
      <div className="profile-head">
        <div className="profile-avatar">
          <img
            src={userData?.photo}
            alt="Profile"
            onClick={() => openHeaderPhoto("profile", userData?.photo)}
            title="Open profile photo"
          />
          {isOwnProfile && (
            <label className="profile-avatar-btn" title="Change profile picture">
              <Camera size={18} aria-hidden="true" />
              <span className="sr-only">Change profile picture</span>
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => e.target.files?.[0] && handleUploadProfile(e.target.files[0])}
              />
            </label>
          )}
        </div>

        <div className="profile-id">
          <h1>{`${userData?.firstName || ""} ${userData?.lastName || ""}`.trim() || "Livespace member"}</h1>
          <p>
            <span><strong>{friendCount}</strong> {friendCount === 1 ? "friend" : "friends"}</span>
            <span><strong>{photosCount}</strong> {photosCount === 1 ? "photo" : "photos"}</span>
            <span><strong>{totalLikes}</strong> {totalLikes === 1 ? "hype" : "hypes"}</span>
          </p>
        </div>

        {!isOwnProfile && auth.currentUser?.uid && viewingUserId && (
          <div className="btn-row profile-actions">
            <FriendButton
              viewerId={auth.currentUser.uid}
              profileUserId={viewingUserId}
              onChanged={() => refreshFriendCount(viewingUserId)}
            />
            <button onClick={() => navigate(`/messages/${viewingUserId}`)} className="btn">
              <MessageCircle size={18} aria-hidden="true" /> Message
            </button>
          </div>
        )}
      </div>

      <div className="profile-grid">
        {/* About, friends, photos */}
        <div className="profile-side">
          <ProfileInfo
            userData={userData}
            editing={editing}
            profileForm={profileForm}
            setProfileForm={setProfileForm}
            setEditing={(v) => {
              if (auth.currentUser?.uid === viewingUserId) setEditing(v);
            }}
            handleSaveProfile={handleSaveProfile}
            handleCancelEdit={handleCancelEdit}
            canEdit={auth.currentUser?.uid === viewingUserId}
          />

          <section className="card">
            <div className="card-h">Friends</div>
            <div className="card-b">
              <FriendList userId={viewingUserId} pageSize={6} />
            </div>
          </section>

          <section className="card">
            <div className="card-h">Photos</div>
            <div className="card-b">
              {recentPhotos.length === 0 ? (
                <div className="muted">No photos yet.</div>
              ) : (
                <div className="profile-photos">
                  {recentPhotos.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => setActivePhoto(p)}
                      className="gallery-item"
                      aria-label="Open photo"
                    >
                      <img src={p.url} alt="" loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Posts */}
        <div className="profile-posts">
          {isOwnProfile && (
            <section className="card compose" aria-label="New post">
              <img className="avatar" src={userData?.photo} alt="" />
              <div className="compose-main">
                <textarea
                  value={postText}
                  onChange={(e) => setPostText(e.target.value)}
                  placeholder="What's on your mind?"
                  aria-label="What's on your mind?"
                  rows={2}
                />
                {postImage && (
                  <div className="compose-file">
                    <ImageIcon size={17} aria-hidden="true" />
                    <span>{postImage.name}</span>
                    <button className="icon-btn sm" onClick={() => setPostImage(null)} aria-label="Remove photo">
                      <X size={16} />
                    </button>
                  </div>
                )}
                <div className="compose-row">
                  <label className="btn">
                    <ImagePlus size={18} aria-hidden="true" /> Photo
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => {
                        if (e.target.files && e.target.files[0]) setPostImage(e.target.files[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                  <button
                    onClick={handleCreatePost}
                    className="btn btn-primary"
                    disabled={!postText.trim() && !postImage}
                  >
                    Post
                  </button>
                </div>
              </div>
            </section>
          )}

          {posts.length === 0 && (
            <div className="card empty">
              <Mark />
              <h3>No posts yet</h3>
              <p>{isOwnProfile ? "Your posts will show up here." : "Nothing shared so far."}</p>
            </div>
          )}

          {posts.map((post) => (
            <article key={post.id} className="card post">
              <header className="post-head">
                <div className="post-who">
                  <img className="avatar" src={userData?.photo} alt="" />
                  <span>
                    <span className="post-author">{userData?.firstName} {userData?.lastName}</span>
                    <time className="post-date">
                      {post.createdAt?.toDate
                        ? post.createdAt.toDate().toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
                        : ""}
                    </time>
                  </span>
                </div>
                {post.userId === auth.currentUser?.uid && (
                  <div className="post-tools">
                    <button className="icon-btn sm" onClick={() => startEditPost(post)} aria-label="Edit post" title="Edit">
                      <Pencil size={17} />
                    </button>
                    <button className="icon-btn sm danger" onClick={() => handleDeletePost(post.id)} aria-label="Delete post" title="Delete">
                      <Trash2 size={17} />
                    </button>
                  </div>
                )}
              </header>

              {editingPostId === post.id ? (
                <div className="post-edit">
                  <textarea
                    className="input"
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    rows={4}
                    aria-label="Edit post"
                  />
                  {editImagePreview && <img src={editImagePreview} alt="" className="post-image" />}
                  <div className="btn-row">
                    <label className="btn">
                      <ImagePlus size={18} aria-hidden="true" /> {editImagePreview ? "Replace photo" : "Add photo"}
                      <input type="file" accept="image/*" className="sr-only" onChange={pickEditImage} />
                    </label>
                    {editImagePreview && (
                      <button
                        className="btn"
                        onClick={() => {
                          setEditImageFile(null);
                          setEditImagePreview(""); // remove image
                        }}
                      >
                        Remove photo
                      </button>
                    )}
                    <span className="spacer" />
                    <button className="btn" onClick={cancelEditPost} disabled={editBusy}>Cancel</button>
                    <button className="btn btn-primary" onClick={() => saveEditPost(post)} disabled={editBusy}>
                      {editBusy ? "Saving…" : "Save"}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {post.text && <p className="post-text">{renderTextWithLinks(post.text)}</p>}
                  {post.image && <img src={post.image} alt="" className="post-image" loading="lazy" />}

                  {post.youtubeMeta && !post.image && (
                    <a
                      className="post-video"
                      href={post.youtubeMeta.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open on YouTube"
                    >
                      <img src={post.youtubeMeta.thumbnail} alt="" loading="lazy" />
                      <span>
                        <small>youtube.com</small>
                        <strong>{post.youtubeMeta.title}</strong>
                      </span>
                    </a>
                  )}

                  <div className="post-bar">
                    <Likefeature
                      postId={post.id}
                      postOwnerId={post.userId}
                      likes={post.likes || []}
                      currentUserId={auth.currentUser?.uid}
                      onChange={(newLikes) =>
                        setPosts((prev) =>
                          prev.map((p) => (p.id === post.id ? { ...p, likes: newLikes } : p))
                        )
                      }
                    />
                  </div>
                  <Comments post={post} currentUserId={auth.currentUser?.uid} />
                </>
              )}
            </article>
          ))}
        </div>
      </div>

      {activePhoto && (
        <PhotoModal
          photo={activePhoto}
          currentUserId={auth.currentUser?.uid}
          onClose={() => setActivePhoto(null)}
          onDeleted={(deletedId, deletedPhoto) => {
            setRecentPhotos((prev) => prev.filter((x) => x.id !== deletedId));
            if (deletedPhoto?.type === "profile" && userData?.photo === deletedPhoto.url) {
              setUserData((p) => (p ? { ...p, photo: FALLBACK_IMAGE } : p));
            }
            if (deletedPhoto?.type === "cover" && coverPhoto === deletedPhoto.url) {
              setCoverPhoto(DEFAULT_COVER);
            }
            if (viewingUserId) refreshPhotoCount(viewingUserId);
          }}
        />
      )}
    </div>
  );
}