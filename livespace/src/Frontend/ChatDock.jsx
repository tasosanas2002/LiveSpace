// src/Frontend/ChatDock.jsx
import React from "react";
import ChatBox from "./ChatBox";
import { useChatDock } from "./ChatDockContext";
import "./ChatDock.css";

export default function ChatDock({ currentUserId }) {
  const { chats, closeChat } = useChatDock();

  return (
    <div className="chat-dock">
      {chats.map((peer) => (
        <ChatBox
          key={peer.id}
          me={currentUserId}
          peer={peer}
          onClose={() => closeChat(peer.id)}
        />
      ))}
    </div>
  );
}
