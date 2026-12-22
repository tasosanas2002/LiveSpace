// src/Frontend/Events.jsx
import React, { useEffect, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  setDoc,
  arrayUnion,
  arrayRemove,
} from "firebase/firestore";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { auth, db, storage } from "./firebase";
import { CalendarDays, Check, ImagePlus } from "lucide-react";
import "./Events.css";

const FALLBACK = "https://i.imgur.com/qzsiOuh.png";

/* ---------- mini user helpers ---------- */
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
          setMini({ id: uid, name, photo });
        } else {
          setMini({ id: uid, name: "Someone", photo: FALLBACK });
        }
      } catch {
        setMini({ id: uid, name: "Someone", photo: FALLBACK });
      }
    })();
    return () => {
      alive = false;
    };
  }, [uid]);
  return mini;
}

function useAcceptedFriendIds(uid) {
  const [ids, setIds] = useState([]);
  useEffect(() => {
    if (!uid) return;
    const refFR = collection(db, "FriendRequests");
    const qFrom = query(refFR, where("fromId", "==", uid), where("status", "==", "accepted"));
    const qTo = query(refFR, where("toId", "==", uid), where("status", "==", "accepted"));
    let A = [], B = [];
    const merge = () => {
      const s = new Set();
      A.forEach((d) => s.add(d.toId));
      B.forEach((d) => s.add(d.fromId));
      setIds(Array.from(s));
    };
    const u1 = onSnapshot(qFrom, (snap) => {
      A = snap.docs.map((d) => d.data());
      merge();
    });
    const u2 = onSnapshot(qTo, (snap) => {
      B = snap.docs.map((d) => d.data());
      merge();
    });
    return () => {
      u1();
      u2();
    };
  }, [uid]);
  return ids;
}

/* ---------- small UI bits ---------- */
function FriendPill({ uid, selected, onToggle }) {
  const mini = useMiniUser(uid);
  if (!mini) return null;
  const on = selected.includes(uid);
  return (
    <button
      type="button"
      className={`fp-pill ${on ? "on" : ""}`}
      onClick={() => onToggle(uid)}
      aria-pressed={on}
      title={mini.name}
    >
      <img src={mini.photo} alt="" />
      <span className="fp-name">{mini.name}</span>
      {on && <Check size={15} aria-hidden="true" />}
    </button>
  );
}
function MiniAvatar({ uid }) {
  const mini = useMiniUser(uid);
  return (
    <img className="avatar sm" src={mini?.photo || FALLBACK} alt={mini?.name || "Someone"} title={mini?.name} />
  );
}
function MiniName({ uid }) {
  const mini = useMiniUser(uid);
  return <>{mini?.name || "Someone"}</>;
}

/* ============================== PAGE ============================== */
export default function Events() {
  const uid = auth.currentUser?.uid || null;

  // form state
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [date, setDate] = useState("");
  const [visibility, setVisibility] = useState("public");
  const [eventImageFile, setEventImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState("");
  const [attendees, setAttendees] = useState([]);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);

  // lists
  const [organizing, setOrganizing] = useState([]);
  const [invited, setInvited] = useState([]);

  const friendIds = useAcceptedFriendIds(uid);

  /* live queries */
  useEffect(() => {
    if (!uid) return;
    const qOrg = query(
      collection(db, "Events"),
      where("organizerId", "==", uid),
      orderBy("startAt", "asc")
    );
    const unsub = onSnapshot(qOrg, (snap) =>
      setOrganizing(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
    return unsub;
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    const qInv = query(
      collection(db, "Events"),
      where("attendees", "array-contains", uid),
      orderBy("startAt", "asc")
    );
    const unsub = onSnapshot(qInv, (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() })) // ← fixed stray brace from previous version
        .filter((e) => e.organizerId !== uid);
      setInvited(list);
    });
    return unsub;
  }, [uid]);

  const toggleAttendee = (fid) =>
    setAttendees((prev) => (prev.includes(fid) ? prev.filter((x) => x !== fid) : [...prev, fid]));

  const resetForm = () => {
    setTitle("");
    setDesc("");
    setDate("");
    setVisibility("public");
    setEventImageFile(null);
    setImagePreview("");
    setAttendees([]);
    setEditingId(null);
    setSaving(false);
  };

  async function uploadEventImage(file) {
    if (!file) return "";
    const path = `events/${uid}_${Date.now()}`;
    const r = ref(storage, path);
    await uploadBytes(r, file);
    return await getDownloadURL(r);
  }

  // single helper to create a linked post that your feed can render as an "event card"
  async function createPublicPostForEvent(evId, evTitle, startAt, imageUrl) {
    try {
      const postRef = doc(collection(db, "Posts"));
      await setDoc(postRef, {
        userId: uid,
        postType: "event",
        eventId: evId,
        text: "",
        image: imageUrl || "",
        createdAt: new Date(),
        likes: [],
      });
    } catch (e) {
      console.warn("createPublicPostForEvent failed (non-fatal):", e);
    }
  }

  const createEvent = async () => {
    if (!uid || !title || !date) return;
    setSaving(true);
    try {
      const startAt = new Date(date);
      if (isNaN(startAt.getTime())) {
        setSaving(false);
        return;
      }

      let imageUrl = "";
      if (eventImageFile) imageUrl = await uploadEventImage(eventImageFile);

      const docRef = await addDoc(collection(db, "Events"), {
        organizerId: uid,
        title,
        description: desc,
        startAt,
        attendees,
        visibility, // 'public' | 'private'
        imageUrl, // cover image
        going: [],
        notGoing: [],
        createdAt: serverTimestamp(),
      });

      if (visibility === "public") {
        await createPublicPostForEvent(docRef.id, title, startAt, imageUrl);
      }

      resetForm();
    } catch (e) {
      console.error("createEvent error:", e);
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (ev) => {
    setEditingId(ev.id);
    setTitle(ev.title || "");
    setDesc(ev.description || "");
    setDate(ev.startAt?.toDate ? ev.startAt.toDate().toISOString().slice(0, 16) : "");
    setVisibility(ev.visibility || "public");
    setAttendees(Array.isArray(ev.attendees) ? ev.attendees : []);
    setImagePreview(ev.imageUrl || "");
    setEventImageFile(null);
  };

  const saveEdit = async () => {
    if (!editingId) return;
    try {
      setSaving(true);
      let newImageUrl = imagePreview || "";
      if (eventImageFile) newImageUrl = await uploadEventImage(eventImageFile);

      await updateDoc(doc(db, "Events", editingId), {
        title,
        description: desc,
        startAt: new Date(date),
        attendees,
        visibility,
        imageUrl: newImageUrl,
        updatedAt: serverTimestamp(),
      });
      resetForm();
    } catch (e) {
      console.error("saveEdit error:", e);
      setSaving(false);
    }
  };

  const removeEvent = async (id) => {
    try {
      await deleteDoc(doc(db, "Events", id));
      if (id === editingId) resetForm();
    } catch (e) {
      console.error("removeEvent error:", e);
    }
  };

  // RSVP
  const rsvpGoing = async (id) => {
    if (!uid || !id) return;
    try {
      await updateDoc(doc(db, "Events", id), {
        going: arrayUnion(uid),
        notGoing: arrayRemove(uid),
      });
    } catch (e) {
      console.error("RSVP going error:", e);
    }
  };
  const rsvpNotGoing = async (id) => {
    if (!uid || !id) return;
    try {
      await updateDoc(doc(db, "Events", id), {
        notGoing: arrayUnion(uid),
        going: arrayRemove(uid),
      });
    } catch (e) {
      console.error("RSVP not going error:", e);
    }
  };

  /* ---------- Event list card ---------- */
  const EventCard = ({ ev, manage }) => {
    const imOrganizer = ev.organizerId === uid;
    const isInvitee = Array.isArray(ev.attendees) && ev.attendees.includes(uid);

    const when = ev.startAt?.toDate ? ev.startAt.toDate() : null;
    const imGoing = Array.isArray(ev.going) && ev.going.includes(uid);
    const imNotGoing = Array.isArray(ev.notGoing) && ev.notGoing.includes(uid);

    return (
      <li className="card event">
        {ev.imageUrl && <img className="event-cover" src={ev.imageUrl} alt="" />}
        <div className="event-body">
          <div className="event-date" aria-hidden="true">
            <span>{when ? when.toLocaleDateString([], { month: "short" }) : "–"}</span>
            <strong>{when ? when.getDate() : "?"}</strong>
          </div>

          <div className="event-main">
            <h3>{ev.title}</h3>
            <p className="event-meta">
              {when
                ? when.toLocaleString([], { weekday: "long", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" })
                : "Date to be decided"}
              {" · "}
              {isInvitee && !manage ? "You're invited" : ev.visibility === "private" ? "Private" : "Public"}
            </p>
            {ev.description && <p className="event-desc">{ev.description}</p>}
            <p className="event-meta">
              Hosted by <strong><MiniName uid={ev.organizerId} /></strong>
              {Array.isArray(ev.attendees) && ev.attendees.length > 0 && (
                <>
                  {" with "}
                  {ev.attendees.map((id, i) => (
                    <span key={id}>
                      <MiniName uid={id} />
                      {i < ev.attendees.length - 1 ? ", " : ""}
                    </span>
                  ))}
                </>
              )}
            </p>

            {Array.isArray(ev.going) && ev.going.length > 0 && (
              <div className="event-going">
                <div className="event-faces">
                  {ev.going.map((id) => <MiniAvatar key={id} uid={id} />)}
                </div>
                {ev.going.length} going
              </div>
            )}

            <div className="btn-row">
              {manage && imOrganizer && (
                <>
                  <button className="btn btn-sm" onClick={() => startEdit(ev)}>Edit</button>
                  <button className="btn btn-sm danger" onClick={() => removeEvent(ev.id)}>Delete</button>
                </>
              )}
              {!manage && (
                <>
                  <button
                    className={`btn btn-sm ${imGoing ? "btn-primary" : ""}`}
                    aria-pressed={imGoing}
                    onClick={() => rsvpGoing(ev.id)}
                  >
                    {imGoing && <Check size={16} aria-hidden="true" />} Going
                  </button>
                  <button
                    className={`btn btn-sm ${imNotGoing ? "is-picked" : ""}`}
                    aria-pressed={imNotGoing}
                    onClick={() => rsvpNotGoing(ev.id)}
                  >
                    {imNotGoing && <Check size={16} aria-hidden="true" />} Can't go
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </li>
    );
  };

  return (
    <div className="page">
      <h1 className="page-title">Events</h1>
      <p className="page-sub">Plan something and bring your friends along.</p>

      {/* Create / Edit form */}
      <section className="card events-form" aria-label={editingId ? "Edit event" : "New event"}>
        <h2 className="section-title">{editingId ? "Edit event" : "Plan an event"}</h2>

        <div className="events-two">
          <label className="field">
            <span className="field-label">What's happening?</span>
            <input className="input" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">When</span>
            <input className="input" type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>

        <label className="field">
          <span className="field-label">Details</span>
          <textarea className="input" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} />
        </label>

        {/* Friend picker */}
        <div className="field">
          <span className="field-label">Bring friends</span>
          <div className="fp-grid">
            {friendIds.length === 0 && <span className="muted">Add some friends first, then invite them here.</span>}
            {friendIds.map((fid) => (
              <FriendPill key={fid} uid={fid} selected={attendees} onToggle={toggleAttendee} />
            ))}
          </div>
        </div>

        {imagePreview && <img className="events-preview" src={imagePreview} alt="Event cover preview" />}

        <div className="btn-row">
          <label className="btn">
            <ImagePlus size={18} aria-hidden="true" /> {imagePreview ? "Replace cover" : "Add cover"}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setEventImageFile(f);
                  setImagePreview(URL.createObjectURL(f));
                }
              }}
            />
          </label>
          {imagePreview && (
            <button
              className="btn"
              onClick={() => {
                setEventImageFile(null);
                setImagePreview("");
              }}
            >
              Remove cover
            </button>
          )}
          <select
            className="input events-vis"
            aria-label="Who can see it"
            value={visibility}
            onChange={(e) => setVisibility(e.target.value)}
          >
            <option value="public">Public</option>
            <option value="private">Private</option>
          </select>
          <span className="spacer" />
          {editingId && (
            <button className="btn" onClick={resetForm} disabled={saving}>Cancel</button>
          )}
          <button
            className="btn btn-primary"
            onClick={editingId ? saveEdit : createEvent}
            disabled={saving || !title || !date}
          >
            {saving ? "Saving…" : editingId ? "Save changes" : "Create event"}
          </button>
        </div>
      </section>

      <section>
        <h2 className="section-title">You're hosting</h2>
        {organizing.length === 0 && (
          <p className="events-none"><CalendarDays size={20} aria-hidden="true" /> Events you create show up here.</p>
        )}
        <ul className="events-list">
          {organizing.map((ev) => <EventCard key={ev.id} ev={ev} manage />)}
        </ul>
      </section>

      <section>
        <h2 className="section-title">You're invited</h2>
        {invited.length === 0 && (
          <p className="events-none"><CalendarDays size={20} aria-hidden="true" /> No invitations right now.</p>
        )}
        <ul className="events-list">
          {invited.map((ev) => <EventCard key={ev.id} ev={ev} />)}
        </ul>
      </section>
    </div>
  );
}
