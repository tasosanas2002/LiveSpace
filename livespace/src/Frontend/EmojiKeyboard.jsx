// EmojiKeyboard.jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import EMOJI_DATA, { CATEGORIES, TONEABLE, SKIN_TONES, toneApply, normalizeString, EMOTICON_MAP } from "./emojiData";
import "./EmojiKeyboard.css";

const LS_RECENTS_KEY = "ls_recent_emoji_v1";

export default function EmojiKeyboard({
  onPick,              // (emoji:string) => void
  onClose = () => {},  // () => void
  anchor = "bottom-right", // bottom-right | bottom-left | top-right | top-left
  maxPerRow = 8,
}) {
  const [tab, setTab] = useState("Recent");
  const [query, setQuery] = useState("");
  const [tone, setTone] = useState("default"); // "default" | "1".."5"
  const [recents, setRecents] = useState([]);
  const rootRef = useRef(null);
  const searchRef = useRef(null);

  useEffect(() => {
    // Load recents
    try {
      const raw = localStorage.getItem(LS_RECENTS_KEY);
      setRecents(raw ? JSON.parse(raw) : []);
    } catch { setRecents([]); }

    // Focus search on open
    requestAnimationFrame(() => searchRef.current?.focus());

    // Close on outside click/Escape
    const onDocClick = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) onClose();
    };
    const onEsc = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, [onClose]);

  function recordRecent(emoji) {
    try {
      setRecents((prev) => {
        const next = [emoji, ...prev.filter((e) => e !== emoji)].slice(0, 24);
        localStorage.setItem(LS_RECENTS_KEY, JSON.stringify(next));
        return next;
      });
    } catch {}
  }

  function handlePick(emoji) {
    recordRecent(emoji);
    onPick?.(emoji);
  }

  const filtered = useMemo(() => {
    const q = normalizeString(query.trim());
    if (!q) return null;

    // 1) direct emoticon mapping (":)", ":P", etc.)
    const emoticonHit = EMOTICON_MAP[q];
    // 2) name/alias/synonym search
    const results = [];
    for (const e of EMOJI_DATA) {
      const hay = e._search;
      if (hay.includes(q)) results.push(e);
    }
    if (emoticonHit && !results.some((r) => r.char === emoticonHit)) {
      const special = EMOJI_DATA.find((e) => e.char === emoticonHit);
      if (special) results.unshift(special);
    }
    return results;
  }, [query]);

  const grid = useMemo(() => {
    // Build grid for current tab
    if (filtered) return filtered;

    if (tab === "Recent") {
      const list = recents
        .map((c) => EMOJI_DATA.find((e) => e.char === c))
        .filter(Boolean);
      return list;
    }
    return EMOJI_DATA.filter((e) => e.category === tab);
  }, [filtered, tab, recents]);

  function renderToneRow() {
    return (
      <div className="emoji-tones">
        <ToneDot label="Default" on={tone === "default"} onClick={() => setTone("default")} />
        {SKIN_TONES.map((t) => (
          <ToneDot key={t.id} label={t.label} on={tone === t.id} onClick={() => setTone(t.id)} swatch={t.swatch} />
        ))}
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      className={`emoji ${anchor.includes("bottom") ? "from-bottom" : "from-top"} ${
        anchor.includes("right") ? "at-right" : "at-left"
      }`}
      style={{ "--cols": maxPerRow }}
    >
      <div className="emoji-top">
        <input
          ref={searchRef}
          className="input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search, or type :)"
          aria-label="Search emoji"
        />
        {renderToneRow()}
      </div>

      <Tabs value={tab} onChange={setTab} />

      <div className="emoji-grid">
        {grid.length === 0 && (
          <div className="emoji-none">
            {filtered ? "No emoji match that." : "Emoji you use will be kept here. Pick a category to begin."}
          </div>
        )}
        {grid.map((e) => {
          const show = TONEABLE.has(e.char) && tone !== "default" ? toneApply(e.char, tone) : e.char;
          return (
            <button key={`${e.char}-${e.name}`} onClick={() => handlePick(show)} title={e.name}>
              {show}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Tabs({ value, onChange }) {
  const tabs = ["Recent", ...CATEGORIES];
  return (
    <div className="emoji-tabs">
      {tabs.map((t) => (
        <button key={t} onClick={() => onChange(t)} className={value === t ? "is-active" : ""}>
          {t}
        </button>
      ))}
    </div>
  );
}

function ToneDot({ on, onClick, label, swatch }) {
  return (
    <button
      onClick={onClick}
      title={`Skin tone: ${label}`}
      aria-label={`Skin tone: ${label}`}
      aria-pressed={on}
      className="emoji-tone"
      style={{ background: swatch || "#ffd45c" }}
    />
  );
}
