"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  ArrowLeft,
  Bot,
  MoreHorizontal,
  Search,
  Send,
  Smile,
  Image as ImageIcon,
  CheckCheck,
  Users,
  X,
  MessageCircle,
  UserRound,
  Home,
} from "lucide-react";
import { SportykitLogo } from "./SportykitGraphics";
import { TelegramCard } from "./TelegramCard";
import { WatchTogether } from "./WatchTogether";
import { ChatInbox } from "./ChatInbox";
import { EXTERNAL_LINK_PROPS, TELEGRAM_CHANNEL_URL } from "@/lib/community";
import { uploadFile } from "@/lib/upload-client";

export interface ChatConversation {
  id: string;
  name: string;
  handle: string;
  avatarColor: string;
  avatarInitials: string;
  isOnline: boolean;
  unreadCount: number;
  roleTag: string;
}

export interface ChatMessage {
  id?: number;
  conversationId: string;
  senderName: string;
  senderType: "user" | "peer" | string;
  content: string;
  imageUrl?: string | null;
  timestampLabel: string;
}

const QUICK_EMOJIS = ["🔥", "⚽", "🏆", "🎯", "😉", "🚀", "👏", "💯", "👑", "⚡"];

const SHAREABLE_PHOTOS = [
  {
    label: "European Night Stadium",
    url: "/media/scraypr/stadium-hero.jpg",
  },
  {
    label: "Matchday Pitch & Ball",
    url: "/media/scraypr/stadium-hero.jpg",
  },
];

export function ChatView({
  conversations,
  messages,
  currentUsername,
  onSendMessage,
  myCode,
  onOpenDirect,
  onHome,
  onOpenAI,
}: {
  conversations: ChatConversation[];
  messages: ChatMessage[];
  currentUsername: string;
  onSendMessage: (payload: {
    conversationId: string;
    content: string;
    imageUrl?: string | null;
  }) => Promise<void>;
  /** Permanent user code, shown at the top of the people sheet. */
  myCode?: string | null;
  /** Opens the 1:1 chat screen (bottom tabs step aside there). */
  onOpenDirect?: () => void;
  onHome?: () => void;
  /** Opens the Sportykit AI room. Kept in the header so chat stays a standard messenger. */
  onOpenAI?: () => void;
}) {
  // Default to active conversation view matching the reference screenshot, with instant toggle to Chat List
  const [viewMode, setViewMode] = useState<"conversation" | "list">(
    "list"
  );
  const [activeConvId, setActiveConvId] = useState<string>("conv-main-lounge");
  const [searchQuery, setSearchQuery] = useState("");
  const [messageInput, setMessageInput] = useState("");
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showPhotoPicker, setShowPhotoPicker] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  /** Send a photo from the device, through our own upload route. */
  async function handleDeviceUpload(file: File) {
    if (!file.type.startsWith("image/")) return;
    setUploading(true);
    try {
      const result = await uploadFile(file, "chat");
      if (result.ok && result.url) {
        setSelectedImage(result.url);
        setShowPhotoPicker(false);
      } else {
        // Surface the server's reason in the console; the picker closes either way.
        console.error("chat upload:", result.message);
      }
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const activeConversation =
    conversations.find((c) => c.id === activeConvId) || conversations[0];

  const activeMessages = messages.filter(
    (m) => m.conversationId === activeConvId
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeMessages.length, activeConvId]);

  const filteredConversations = conversations.filter(
    (c) =>
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.handle.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.roleTag.toLowerCase().includes(searchQuery.toLowerCase())
  );

  /** Where a horizontal drag began, for swipe-back. */
  const swipeStart = React.useRef<{ x: number; y: number } | null>(null);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!messageInput.trim() && !selectedImage) return;

    setSending(true);
    await onSendMessage({
      conversationId: activeConvId,
      content: messageInput.trim(),
      imageUrl: selectedImage,
    });
    setMessageInput("");
    setSelectedImage(null);
    setShowEmojiPicker(false);
    setShowPhotoPicker(false);
    setSending(false);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top Header — fixed height, never scrolls */}
      <div className="shrink-0 flex items-center justify-between px-4 pt-3 pb-2 border-b border-blue-400/10">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              if (viewMode === "conversation") {
                setViewMode("list");
              } else if (onHome) {
                onHome();
              } else {
                setViewMode("conversation");
              }
            }}
            className="w-9 h-9 rounded-xl scraypr-glass-pill flex items-center justify-center text-slate-200 hover:text-white cursor-pointer"
            title={
              viewMode === "conversation"
                ? "Back to the chat list"
                : "Back to Sportykit home"
            }
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-lg font-extrabold text-white tracking-tight shrink-0">
                Chat
              </h1>
              {viewMode === "conversation" && activeConversation && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--sf-line)] px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.1em] text-[var(--sf-muted)]">
                  <span className="h-1 w-1 rounded-full bg-[var(--sf-ok)]" />
                  {activeConversation.isOnline ? "Online" : "Away"}
                </span>
              )}
            </div>
            <p className="hidden min-[380px]:block max-w-[190px] truncate text-[10.5px] text-slate-400">
              {viewMode === "conversation"
                ? activeConversation?.name || "Sportykit Matchday Chat"
                : `${conversations.length} Predictor Channels & Direct Chats`}
            </p>
          </div>
        </div>

        {/* Standard messenger actions: AI room, list, direct, more. Icon-only
            under 380px, so the cluster can never push itself off the screen. */}
        <div className="flex shrink-0 items-center gap-1">
          {onOpenAI && (
            <button
              type="button"
              onClick={onOpenAI}
              className="px-2 py-1.5 rounded-xl scraypr-glass-pill text-[11px] font-semibold text-cyan-200 hover:text-white flex items-center gap-1.5 cursor-pointer"
              aria-label="Ask Sportykit AI"
            >
              <Bot className="w-3.5 h-3.5" />
              <span className="hidden min-[392px]:inline">AI</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              setViewMode(viewMode === "conversation" ? "list" : "conversation")
            }
            className="px-2 py-1.5 rounded-xl scraypr-glass-pill text-[11px] font-semibold text-cyan-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Users className="w-3.5 h-3.5" />
            <span className="hidden min-[392px]:inline">{viewMode === "conversation" ? "List" : "Messages"}</span>
          </button>

          {onOpenDirect && (
            <button
              type="button"
              onClick={onOpenDirect}
              className="px-2 py-1.5 rounded-xl scraypr-glass-pill text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
              aria-label="Open direct chat"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span className="hidden min-[392px]:inline">Direct</span>
            </button>
          )}

          <span className="hidden min-[420px]:inline-flex w-9 h-9" aria-hidden="true" />
        </div>
      </div>

      {/* The operator's live picture sits between the header and the messages:
          it never scrolls away, and it disappears when nothing is configured. */}
      <WatchTogether />

      {/* Everything above the composer lives in one scroll area; the input bar is
          a shrink-0 sibling so it is always welded to the bottom of the screen. */}
      <div
        className={
          /* The inbox pins its own search row and scrolls its own list, so it is
             not wrapped in a second scroller — that nesting is what made touch
             scrolling stall and pushed content off the bottom. */
          viewMode === "list"
            ? "flex min-h-0 flex-1 flex-col"
            : "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4"
        }
      >
      {/* Conversation switcher — only while a conversation is open. The inbox
          is a normal messenger: search at the top, then the people and rooms. */}
      {viewMode === "conversation" && (
      <div className="-mx-1 mb-2 flex items-center gap-1.5 overflow-x-auto px-1 pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {onOpenDirect && (
          <button
            type="button"
            onClick={onOpenDirect}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[var(--sf-line)] px-2.5 text-[11.5px] font-medium text-[var(--sf-muted)] cursor-pointer hover:text-[var(--sf-ink)]"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            Direct
          </button>
        )}
        <a
          href={TELEGRAM_CHANNEL_URL}
          {...EXTERNAL_LINK_PROPS}
          className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[var(--sf-line)] px-2.5 text-[11.5px] font-medium text-[var(--sf-muted)] cursor-pointer hover:text-[var(--sf-ink)]"
        >
          <Send className="w-3.5 h-3.5" />
          Telegram updates
        </a>
        {conversations.map((conv) => {
          const isSelected = conv.id === activeConvId;
          return (
            <button
              key={conv.id}
              type="button"
              onClick={() => {
                setActiveConvId(conv.id);
                setViewMode("conversation");
              }}
              className={`inline-flex h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-1.5 pr-2.5 text-[11.5px] font-medium transition-colors cursor-pointer ${
                isSelected
                  ? "border-[var(--sf-line2)] bg-[var(--sf-raise)] text-[var(--sf-ink)]"
                  : "border-[var(--sf-line)] text-[var(--sf-muted)] hover:text-[var(--sf-ink)]"
              }`}
            >
              <span className="relative flex h-5 w-5 items-center justify-center rounded-full bg-[var(--sf-field)] text-[9px] font-semibold text-[var(--sf-body)]">
                {conv.avatarInitials}
                {conv.isOnline && (
                  <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400 ring-1 ring-[var(--sf-panel)]" />
                )}
              </span>
              <span>{conv.name.replace("Sportykit ", "")}</span>
              {conv.unreadCount > 0 && (
                <span className="rounded-full bg-[var(--sf-accent)] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[var(--sf-on-accent)]">
                  {conv.unreadCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      )}

      {/* MODE 1: THE INBOX — search, Sportykit AI, communities, people. */}
      {viewMode === "list" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <ChatInbox
            conversations={conversations}
            messages={messages}
            search={searchQuery}
            onSearch={setSearchQuery}
            onOpenConversation={(id) => {
              setActiveConvId(id);
              setViewMode("conversation");
            }}
            onOpenAI={() => onOpenAI?.()}
            onExit={() => (onHome ? onHome() : setViewMode("conversation"))}
            unreadTotal={conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0)}
          />
        </div>
      )}

      {/* MODE 2: ONE CONVERSATION */}
      {viewMode === "conversation" && (
        /* MODE 2: INDIVIDUAL CONVERSATION SCREEN — swipe right to go back to the
           inbox, the way a phone messenger behaves. */
        <div
          className="space-y-3.5 pb-3"
          onTouchStart={(e) => {
            const t = e.touches[0];
            swipeStart.current = { x: t.clientX, y: t.clientY };
          }}
          onTouchEnd={(e) => {
            const start = swipeStart.current;
            swipeStart.current = null;
            if (!start) return;
            const t = e.changedTouches[0];
            const dx = t.clientX - start.x;
            const dy = t.clientY - start.y;
            if (dx > 64 && Math.abs(dy) < 48) setViewMode("list");
          }}
        >
          <div className="space-y-3.5">
            {activeMessages.map((msg, idx) => {
              const isUser = msg.senderType === "user";
              return (
                <div
                  key={msg.id || idx}
                  className={`flex flex-col ${
                    isUser ? "items-end" : "items-start"
                  }`}
                >
                  <div
                    className={`flex items-end gap-2.5 max-w-[86%] ${
                      isUser ? "flex-row-reverse" : "flex-row"
                    }`}
                  >
                    {/* Peer Avatar with Sportykit "S" emblem matching reference screenshot */}
                    {!isUser && (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-[var(--sf-line)] bg-[var(--sf-field)]">
                        <SportykitLogo size={16} />
                      </div>
                    )}

                    <div className="space-y-2">
                      <div
                        className={`px-4 py-2.5 rounded-2xl text-xs font-medium leading-relaxed ${
                          isUser
                            ? "bg-[var(--sf-accent)] text-[var(--sf-on-accent)] rounded-br-sm"
                            : "border border-[var(--sf-line)] bg-[var(--sf-panel)] text-[var(--sf-body)] rounded-bl-sm"
                        }`}
                      >
                        <p>{msg.content}</p>
                        {!isUser && (
                          <span className="block mt-1 text-[10px] text-slate-400">
                            {msg.timestampLabel}
                          </span>
                        )}
                      </div>

                      {/* Attached Stadium Image Card (Matching Reference Screenshot) */}
                      {msg.imageUrl && (
                        <div
                          onClick={() => setLightboxImage(msg.imageUrl!)}
                          className="rounded-2xl overflow-hidden border-2 border-indigo-400/35 shadow-[0_8px_24px_rgba(15,23,42,0.7)] cursor-pointer max-w-[230px] group"
                        >
                          <img
                            src={msg.imageUrl}
                            alt="Matchday Stadium Attachment"
                            className="w-full h-28 object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Outgoing timestamp + read checkmarks */}
                  {isUser && (
                    <div className="mt-1 flex items-center gap-1 text-[10px] text-slate-400 pr-1">
                      <span>{msg.timestampLabel}</span>
                      <CheckCheck className="w-3.5 h-3.5 text-cyan-400" />
                    </div>
                  )}
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Selected Photo Preview Banner */}
          {selectedImage && (
            <div className="mt-2 p-2 rounded-2xl bg-[var(--sf-panel)] border border-cyan-400/30 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <img
                  src={selectedImage}
                  alt="Preview"
                  className="w-12 h-9 rounded-lg object-cover"
                />
                <span className="text-xs text-cyan-200 font-medium">
                  Stadium photo attached
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedImage(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Photo Attachment Tray */}
          {showPhotoPicker && (
            <div className="mt-2 p-3 rounded-2xl scraypr-glass-card border border-cyan-400/30">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-white">
                  Share Matchday Stadium Photo
                </span>
                <button
                  type="button"
                  onClick={() => setShowPhotoPicker(false)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {SHAREABLE_PHOTOS.map((photo) => (
                  <button
                    key={photo.url}
                    type="button"
                    onClick={() => {
                      setSelectedImage(photo.url);
                      setShowPhotoPicker(false);
                    }}
                    className="rounded-xl overflow-hidden border border-white/15 hover:border-cyan-400 text-left group cursor-pointer"
                  >
                    <img
                      src={photo.url}
                      alt={photo.label}
                      className="w-full h-16 object-cover"
                    />
                    <div className="p-1.5 bg-[var(--sf-panel)] text-[10px] font-semibold text-slate-200 truncate">
                      {photo.label}
                    </div>
                  </button>
                ))}
              </div>

              {/* Upload straight into Cloudflare R2 */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="mt-2 w-full py-2 rounded-xl bg-[var(--sf-panel)] border border-cyan-400/25 text-[11px] font-bold text-cyan-200 hover:text-white disabled:opacity-60 cursor-pointer"
              >
                {uploading ? "Uploading to Cloudflare R2…" : "Upload a photo from your device"}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleDeviceUpload(f);
                }}
              />
            </div>
          )}

          {/* Emoji Picker Tray */}
          {showEmojiPicker && (
            <div className="mt-2 p-2.5 rounded-2xl scraypr-glass-card border border-purple-400/30 flex items-center justify-between gap-1 flex-wrap">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    setMessageInput((prev) => `${prev}${emoji}`);
                    setShowEmojiPicker(false);
                  }}
                  className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-base cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

        </div>
      )}
      </div>

      {/* Composer — pinned. shrink-0 sibling of the scroll area, with the iOS
          safe-area inset so it never hides behind the home indicator. */}
      {viewMode === "conversation" && (
      <div className="shrink-0 border-t border-[var(--sf-line)] bg-[var(--sf-shell)] px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <form
            onSubmit={handleSend}
            className="flex items-center gap-1.5 rounded-xl border border-[var(--sf-line)] bg-[var(--sf-field)] px-1.5 py-1"
          >
            <button
              type="button"
              onClick={() => {
                setShowPhotoPicker(!showPhotoPicker);
                setShowEmojiPicker(false);
              }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--sf-quiet)] transition-colors hover:text-[var(--sf-ink)] cursor-pointer"
              aria-label="Share photo"
              title="Attach stadium photo"
            >
              <ImageIcon className="w-4 h-4" />
            </button>

            <input
              type="text"
              placeholder={`Type a message as ${currentUsername}...`}
              value={messageInput}
              onChange={(e) => setMessageInput(e.target.value)}
              className="min-w-0 flex-1 bg-transparent px-1 text-[12.5px] text-[var(--sf-ink)] placeholder:text-[var(--sf-quiet)] focus:outline-none"
            />

            <button
              type="button"
              onClick={() => {
                setShowEmojiPicker(!showEmojiPicker);
                setShowPhotoPicker(false);
              }}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--sf-quiet)] transition-colors hover:text-[var(--sf-ink)] cursor-pointer"
              aria-label="Add emoji"
              title="Insert emoji"
            >
              <Smile className="w-5 h-5" />
            </button>

            <button
              type="submit"
              disabled={sending}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--sf-accent)] text-[var(--sf-on-accent)] transition-colors hover:bg-[var(--sf-accent-2)] cursor-pointer disabled:opacity-50"
              aria-label="Send message"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
      </div>
      )}


      {/* Lightbox Modal for Shared Stadium Image */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="relative max-w-lg w-full rounded-3xl overflow-hidden border border-cyan-400/40 bg-[var(--sf-shell)] p-2">
            <img
              src={lightboxImage}
              alt="Stadium Full View"
              className="w-full h-auto rounded-2xl"
            />
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
