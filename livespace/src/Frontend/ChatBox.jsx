import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  addDoc, collection, doc, getDoc, getDocs, onSnapshot,
  orderBy, query, serverTimestamp, setDoc, where, limit as qlimit
} from "firebase/firestore";
import { ChevronDown, ChevronUp, SendHorizontal, X } from "lucide-react";
import { db } from "./firebase";

const BEEP = "/sounds/message.mp3";


function useIncomingSound() {
  const audio = useRef(null);
  useEffect(() => { audio.current = new Audio(BEEP); }, []);
  return () => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = 0;
    a.play().catch(() => {});
  };
}

async function getOrCreateThreadId(myUid, peerUid) {
  // Try to find an existing thread where I'm a participant
  const q1 = query(
    collection(db, "Messages"),
    where("userIds", "array-contains", myUid),
    qlimit(20)
  );
  const s1 = await getDocs(q1);
  const existing = s1.docs.find(d => (d.data()?.userIds || []).includes(peerUid));
  if (existing) return existing.id;

  // Create a new thread
  const docRef = await addDoc(collection(db, "Messages"), {
    userIds: [myUid, peerUid],
    createdAt: serverTimestamp(),
    lastText: "",
    lastAt: serverTimestamp(),
    unread: { [peerUid]: 0, [myUid]: 0 },
  });
  return docRef.id;
}

export default function ChatBox({ me, peer, onClose }) {
  const [threadId, setThreadId] = useState(null);
  const [msgs, setMsgs] = useState([]); // {id, senderId, text, createdAt, imageUrl}
  const [text, setText] = useState("");
  const [minimized, setMinimized] = useState(false);
  const ding = useIncomingSound();
  const lastSeenIncoming = useRef(0); // timestamp to suppress repeat dings on initial load

  useEffect(() => {
    if (!me || !peer?.id) return;
    let unsub = () => {};
    let alive = true;

    (async () => {
      const tid = await getOrCreateThreadId(me, peer.id);
      if (!alive) return;
      setThreadId(tid);

      // Live messages
      const itemsRef = collection(db, "Messages", tid, "Items");
      const q = query(itemsRef, orderBy("createdAt", "asc"));
      unsub = onSnapshot(q, (snap) => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setMsgs(list);

        // play a ding for new incoming items
        const last = list[list.length - 1];
        if (!last) return;
        const ts = last.createdAt?.toMillis ? last.createdAt.toMillis() :
                  (last.createdAt?.seconds ? last.createdAt.seconds * 1000 : Date.now());
        // Only ding for messages from peer and newer than the previous lastSeenIncoming
        if (last.senderId !== me && ts > lastSeenIncoming.current) {
  lastSeenIncoming.current = ts;
  // ✅ Only ding if page is not visible (user is away / tab inactive)
  if (document.hidden) {
    ding();
  }
}
else {
          lastSeenIncoming.current = Math.max(lastSeenIncoming.current, ts);
        }
      });
    })();

    return () => { alive = false; try { unsub(); } catch {} };
  }, [me, peer?.id]);

  // Keep the newest message in view
  const listRef = useRef(null);
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [msgs.length, minimized]);

  const canSend = text.trim().length > 0 && !!threadId;

  const send = async () => {
    if (!canSend) return;
    try {
      await addDoc(collection(db, "Messages", threadId, "Items"), {
        senderId: me,
        text: text.trim(),
        createdAt: serverTimestamp(),
        imageUrl: null,
      });
      setText("");
      // Optionally update thread summary:
      await setDoc(doc(db, "Messages", threadId), {
        lastText: text.trim(),
        lastAt: serverTimestamp(),
      }, { merge: true });
    } catch (e) {
      console.error("send failed:", e);
    }
  };

  // basic enter-to-send
  const onKey = (e) => {
    if ((e.key === "Enter" || e.keyCode === 13) && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  return (
    <section className={`chatbox ${minimized ? "is-min" : ""}`} aria-label={`Chat with ${peer.name}`}>
      <header className="chatbox-head">
        <img className="avatar sm" src={peer.photo} alt="" />
        <div className="chatbox-name">{peer.name}</div>
        <button
          className="icon-btn sm"
          onClick={() => setMinimized((m) => !m)}
          aria-label={minimized ? "Expand chat" : "Minimize chat"}
        >
          {minimized ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
        <button className="icon-btn sm" onClick={onClose} aria-label="Close chat">
          <X size={18} />
        </button>
      </header>

      {!minimized && (
        <>
          <div className="chatbox-list" ref={listRef}>
            {msgs.length === 0 && <p className="chatbox-empty">Say hi to {peer.name}.</p>}
            {msgs.map((m) => (
              <div key={m.id} className={`chatbox-msg ${m.senderId === me ? "is-mine" : ""}`}>
                {m.text}
              </div>
            ))}
          </div>

          <div className="chatbox-composer">
            <textarea
              className="input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              rows={1}
              placeholder="Write a message"
              aria-label="Message"
            />
            <button className="icon-btn chatbox-send" onClick={send} disabled={!canSend} aria-label="Send">
              <SendHorizontal size={19} />
            </button>
          </div>
        </>
      )}
    </section>
  );
}
