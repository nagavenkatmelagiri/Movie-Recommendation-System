import React, { useEffect, useState, useRef } from "react";
import { extractApiErrorMessage } from "../../services/apiConfig";
import useMovieSearch from "../../hooks/useMovieSearch";
import { getMovieById } from "../../services/movieService";
import { getFriendsRatings } from "../../services/ratingService";
import { getWatchlist, quickAddWatchlist } from "../../services/watchlistService";
import {
  followUser,
  getFollowingUsers,
  getUsersDirectory,
  unfollowUser,
} from "../../services/socialService";
import { getAllUserMessages, getChatState, markMessageRead, sendMessage, setReaction } from "../../services/chatService";
import { formatQuickAddMessage } from "../../services/displayHelpers";
import { buildContacts, getConversationWith, mergeMessages } from "../../services/inbox";
import { startPolling } from "../../services/polling";
import { getSharedMovie } from "../../services/sharedMovie";
import LoadError from "../Common/LoadError";
import MovieDetailModal from "../MovieDetailModal/MovieDetailModal";

const POLL_INTERVAL_MS = 5000;
// Ask again for the last few IDs too, in case a message was saved slightly out of order.
const POLL_ID_OVERLAP = 20;

export default function FriendsActivity({ userId }) {
  const normalizedUserId = Number(userId) || 0;

  // Active Main View or Drawer: "CHAT", "TRACK", "DISCOVER"
  const [activeTab, setActiveTab] = useState("CHAT");
  const [friends, setFriends] = useState([]);
  const [selectedFriend, setSelectedFriend] = useState(null);
  const [friendsError, setFriendsError] = useState("");
  const [allUsers, setAllUsers] = useState([]);
  const [usersError, setUsersError] = useState("");
  const [friendsActivity, setFriendsActivity] = useState([]);
  const [activityError, setActivityError] = useState("");
  const [friendWatchlist, setFriendWatchlist] = useState([]);
  const [friendWatchlistError, setFriendWatchlistError] = useState("");
  const [friendWatchlistFilter, setFriendWatchlistFilter] = useState("ALL");
  const [showRightDrawer, setShowRightDrawer] = useState(false);

  // Chat State
  const [allMessages, setAllMessages] = useState([]);
  const [messagesError, setMessagesError] = useState("");
  const [readUpTo, setReadUpTo] = useState({});
  const [messageInput, setMessageInput] = useState("");
  const [showMoviePicker, setShowMoviePicker] = useState(false);
  const [movieSearchQuery, setMovieSearchQuery] = useState("");
  const [selectedMovieToShare, setSelectedMovieToShare] = useState(null);
  const [searchContactText, setSearchContactText] = useState("");
  const [reactions, setReactions] = useState([]);
  const [withdrawnShares, setWithdrawnShares] = useState([]);

  // Movie Details Modal
  const [inspectMovie, setInspectMovie] = useState(null);
  const [toastMessage, setToastMessage] = useState("");

  const catalog = useMovieSearch({ q: movieSearchQuery.trim() }, { pageSize: 8, enabled: showMoviePicker });

  const chatEndRef = useRef(null);
  const latestMessageIdRef = useRef(0);
  // Counts the changes made here, so an older answer from the server cannot undo them on screen
  const chatStateChangesRef = useRef(0);

  const contacts = buildContacts({ userId: normalizedUserId, messages: allMessages, friends, readUpTo });
  const messages = selectedFriend
    ? getConversationWith(allMessages, normalizedUserId, selectedFriend.userId)
    : [];
  const lastMessageId = messages.at(-1)?.id || 0;
  const lastReceivedId = messages.findLast((msg) => msg.senderId === selectedFriend.userId)?.id || 0;
  const isFollowingSelected = friends.some((f) => f.userId === selectedFriend?.userId);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(""), 2800);
  };

  // 1. Fetch Friends, Users & Catalog
  const fetchFriends = async () => {
    if (!normalizedUserId) return;
    try {
      const list = await getFollowingUsers(normalizedUserId);
      setFriends(list);
      setFriendsError("");
    } catch (e) {
      setFriendsError(extractApiErrorMessage(e, "The people you follow could not be loaded."));
    }
  };

  const fetchAllUsers = async () => {
    if (!normalizedUserId) return;
    try {
      const users = await getUsersDirectory();
      const list = users.filter((u) => u.userId !== normalizedUserId);
      setAllUsers(list);
      setUsersError("");
    } catch (e) {
      setUsersError(extractApiErrorMessage(e, "Other members could not be loaded."));
    }
  };

  const fetchFriendsActivity = async () => {
    if (!normalizedUserId) return;
    try {
      const list = await getFriendsRatings(normalizedUserId);
      setFriendsActivity(list);
      setActivityError("");
    } catch (e) {
      setActivityError(extractApiErrorMessage(e, "Friends' ratings could not be loaded."));
    }
  };

  useEffect(() => {
    fetchFriends();
    fetchAllUsers();
    fetchFriendsActivity();
  }, [normalizedUserId]);

  // 2. Messages: load once, then ask only for newer ones
  const addMessages = (list) => {
    list.forEach((msg) => {
      latestMessageIdRef.current = Math.max(latestMessageIdRef.current, msg.id);
    });
    if (list.length > 0) setAllMessages((prev) => mergeMessages(prev, list));
  };

  const fetchNewMessages = async () => {
    if (!normalizedUserId) return;
    const changes = chatStateChangesRef.current;
    try {
      const [list, state] = await Promise.all([
        getAllUserMessages(normalizedUserId, latestMessageIdRef.current - POLL_ID_OVERLAP),
        getChatState(),
      ]);
      addMessages(list);
      if (changes === chatStateChangesRef.current) {
        setReactions(state.reactions);
        setReadUpTo(state.readUpTo);
      }
      setWithdrawnShares(state.withdrawnShares);
      setMessagesError("");
    } catch (e) {
      setMessagesError(extractApiErrorMessage(e, "Messages could not be loaded."));
    }
  };

  useEffect(() => {
    latestMessageIdRef.current = 0;
    setAllMessages([]);
    setReactions([]);
    setReadUpTo({});
    setWithdrawnShares([]);
    fetchNewMessages();
    return startPolling(fetchNewMessages, POLL_INTERVAL_MS);
  }, [normalizedUserId]);

  // A chat that is open on screen counts as read. If saving that fails, the next check shows the
  // messages as unread again, which runs this effect again.
  const hasUnread = lastReceivedId > (readUpTo[selectedFriend?.userId] || 0);
  useEffect(() => {
    if (activeTab !== "CHAT" || !hasUnread) return;
    const contactId = selectedFriend.userId;
    chatStateChangesRef.current += 1;
    setReadUpTo((prev) => ({ ...prev, [contactId]: lastReceivedId }));
    markMessageRead(lastReceivedId)
      .catch(() => {})
      .finally(() => {
        chatStateChangesRef.current += 1;
      });
  }, [activeTab, selectedFriend?.userId, lastReceivedId, hasUnread]);

  // The last message whose watchlist link the sender has withdrawn, or 0
  const withdrawnUpTo = (ownerId, viewerId) =>
    withdrawnShares.find((w) => w.ownerId === ownerId && w.viewerId === viewerId)?.messageId || 0;
  const withdrawnFromMe = withdrawnUpTo(selectedFriend?.userId, normalizedUserId);

  const watchlistRequestRef = useRef(0);
  const fetchFriendWatchlist = async (friendId) => {
    const request = ++watchlistRequestRef.current;
    let list = [];
    let error = "";
    try {
      list = await getWatchlist(friendId);
    } catch (e) {
      error =
        e?.response?.status === 403
          ? "You can see this watchlist if you follow this person or they share it with you."
          : extractApiErrorMessage(e, "This watchlist could not be loaded.");
    }
    // Ignore an answer that arrives after another contact was selected
    if (request !== watchlistRequestRef.current) return;
    setFriendWatchlist(list);
    setFriendWatchlistError(error);
  };

  useEffect(() => {
    setFriendWatchlist([]);
    setFriendWatchlistError("");
    if (selectedFriend) fetchFriendWatchlist(selectedFriend.userId);
  }, [selectedFriend?.userId, withdrawnFromMe]); // reload when this person stops sharing

  const openChat = (person) => {
    setSelectedFriend(person);
    setActiveTab("CHAT");
  };

  const openSharedWatchlist = () => {
    fetchFriendWatchlist(selectedFriend.userId);
    setFriendWatchlistFilter("ALL");
    setShowRightDrawer(true);
  };

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [selectedFriend?.userId, lastMessageId]);

  // 3. Send Message / Attach Movie / Share List
  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();
    if (!selectedFriend) return;
    const text = messageInput.trim();
    if (!text && !selectedMovieToShare) return;

    try {
      const sent = await sendMessage({
        receiverId: selectedFriend.userId,
        message: text || `🎬 Check out ${selectedMovieToShare?.title}!`,
        sharedMovieId: selectedMovieToShare?.movieId || null,
        sharedListType: null,
      });
      addMessages([sent]);
      setMessageInput("");
      setSelectedMovieToShare(null);
      setShowMoviePicker(false);
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to send message."));
    }
  };

  const handleShareWatchlistToChat = async () => {
    if (!selectedFriend) return;
    try {
      const sent = await sendMessage({
        receiverId: selectedFriend.userId,
        message: `📑 Shared my curated MovieZone Watchlist with you!`,
        sharedListType: "WATCHLIST",
      });
      addMessages([sent]);
      showToast("Watchlist shared. You can stop sharing it on the My Watchlist page.");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to share watchlist."));
    }
  };

  // Choosing the same emoji again removes it
  const handleReaction = async (messageId, emoji) => {
    const isMine = (r) => r.messageId === messageId && r.userId === normalizedUserId;
    const next = reactions.find(isMine)?.emoji === emoji ? null : emoji;
    chatStateChangesRef.current += 1;
    try {
      await setReaction(messageId, next);
      setReactions((prev) => [
        ...prev.filter((r) => !isMine(r)),
        ...(next ? [{ messageId, userId: normalizedUserId, emoji: next }] : []),
      ]);
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Your reaction could not be saved."));
    } finally {
      chatStateChangesRef.current += 1;
    }
  };

  // 4. Follow / Unfollow Friend
  const handleToggleFollow = async (targetUser) => {
    if (!normalizedUserId) return;
    const isFollowed = friends.some((f) => f.userId === targetUser.userId);
    try {
      if (isFollowed) {
        await unfollowUser(normalizedUserId, targetUser.userId);
        setFriends((prev) => prev.filter((f) => f.userId !== targetUser.userId));
        showToast(`Unfollowed ${targetUser.name}`);
      } else {
        await followUser(normalizedUserId, targetUser.userId);
        setFriends((prev) => [...prev, targetUser]);
        showToast(`Now following ${targetUser.name}!`);
      }
      fetchFriendsActivity();
      if (selectedFriend?.userId === targetUser.userId) fetchFriendWatchlist(targetUser.userId);
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Unable to update follow status."));
    }
  };

  // 5. Copy Movie to My Watchlist
  const handleCopyMovieToMyWatchlist = async (movie) => {
    try {
      const entry = await quickAddWatchlist(normalizedUserId, movie.movieId);
      showToast(formatQuickAddMessage(movie.title, entry));
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Unable to save movie to Watchlist."));
    }
  };

  // Chat messages carry only a title and genre, so load the real movie before showing it.
  const handleInspectSharedMovie = async (sharedMovie) => {
    try {
      setInspectMovie(await getMovieById(sharedMovie.movieId));
    } catch (err) {
      showToast(
        err?.response?.status === 404
          ? "This movie is no longer in the catalog."
          : extractApiErrorMessage(err, "Unable to open this movie.")
      );
    }
  };

  const filteredContacts = contacts.filter((f) =>
    (f.name || `User ${f.userId}`).toLowerCase().includes(searchContactText.toLowerCase())
  );

  const filteredFriendWatchlist = friendWatchlist.filter((m) =>
    friendWatchlistFilter === "ALL" ? true : (m.status || "PLAN_TO_WATCH") === friendWatchlistFilter
  );

  return (
    <div className="ig-social-wrapper">
      {toastMessage && <div className="ig-floating-toast">{toastMessage}</div>}

      {/* Instagram Direct Window Frame */}
      <div className="ig-direct-frame">
        {/* ================= LEFT SIDEBAR (INBOX CONTACTS) ================= */}
        <div className="ig-sidebar-inbox">
          {/* User Account Bar */}
          <div className="ig-account-bar">
            <div className="ig-current-user">
              <span className="ig-username-badge">moviezone_user_{normalizedUserId}</span>
              <span className="ig-chevron-icon">▾</span>
            </div>
            <button
              className="ig-compose-btn"
              onClick={() => setActiveTab("DISCOVER")}
              title="New Message / Find Friends"
            >
              ✍️
            </button>
          </div>

          {/* People you follow */}
          <div className="ig-stories-strip">
            <div className="ig-story-item active-user">
              <div className="ig-story-ring-gradient">
                <div className="ig-avatar-inner">👤</div>
              </div>
              <span className="ig-story-name">Your Note</span>
            </div>
            {friends.map((f) => (
              <div
                key={f.userId}
                className="ig-story-item"
                onClick={() => openChat(f)}
              >
                <div className="ig-story-ring-gradient">
                  <div className="ig-avatar-inner">{f.name ? f.name.charAt(0).toUpperCase() : "👤"}</div>
                </div>
                <span className="ig-story-name">{f.name ? f.name.split(" ")[0] : `User #${f.userId}`}</span>
              </div>
            ))}
          </div>

          {/* Search Box */}
          <div className="ig-search-box">
            <span className="ig-search-icon">🔍</span>
            <input
              type="text"
              placeholder="Search direct messages..."
              value={searchContactText}
              onChange={(e) => setSearchContactText(e.target.value)}
            />
            {searchContactText && <button onClick={() => setSearchContactText("")}>✕</button>}
          </div>

          {/* Messages / Direct Chats List */}
          <div className="ig-threads-header">
            <span>Messages</span>
            <span className="ig-tab-link" onClick={() => setActiveTab("DISCOVER")}>
              Find Users
            </span>
          </div>

          <div className="ig-threads-list">
            {messagesError && (
              <div className="ig-empty-inbox" role="alert">
                <p>{messagesError}</p>
                <button className="ig-blue-link-btn" onClick={fetchNewMessages}>
                  Try again
                </button>
              </div>
            )}
            {friendsError && (
              <div className="ig-empty-inbox" role="alert">
                <p>{friendsError}</p>
                <button className="ig-blue-link-btn" onClick={fetchFriends}>
                  Try again
                </button>
              </div>
            )}
            {filteredContacts.length === 0 ? (
              !messagesError && !friendsError && <div className="ig-empty-inbox">
                <p>No conversations found.</p>
                <button className="ig-blue-link-btn" onClick={() => setActiveTab("DISCOVER")}>
                  + Connect with friends
                </button>
              </div>
            ) : (
              filteredContacts.map((friend) => {
                const isSelected = selectedFriend?.userId === friend.userId && activeTab === "CHAT";
                return (
                  <div
                    key={friend.userId}
                    className={`ig-thread-item ${isSelected ? "selected" : ""}`}
                    onClick={() => openChat(friend)}
                  >
                    <div className="ig-thread-avatar-wrap">
                      <div className="ig-thread-avatar">
                        {friend.name ? friend.name.charAt(0).toUpperCase() : "👤"}
                      </div>
                    </div>
                    <div className="ig-thread-info">
                      <div className="ig-thread-top">
                        <span className="ig-thread-name">{friend.name || `User #${friend.userId}`}</span>
                        {friend.unread > 0 && (
                          <span className="ig-unread-badge" aria-label={`${friend.unread} unread messages`}>
                            {friend.unread}
                          </span>
                        )}
                      </div>
                      <div className="ig-thread-snippet">
                        <span>{friend.lastMessage?.message || "Tap to chat & share movies"}</span>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* ================= RIGHT MAIN AREA (IG CHAT ROOM / TRACK / DISCOVERY) ================= */}
        <div className="ig-main-chat-area">
          {/* VIEW 1: DIRECT CHAT VIEW */}
          {activeTab === "CHAT" && (
            <div className="ig-chat-container">
              {selectedFriend ? (
                <>
                  {/* IG Top Chat Header */}
                  <div className="ig-chat-header">
                    <div className="ig-chat-header-user">
                      <div className="ig-header-avatar">
                        {selectedFriend.name ? selectedFriend.name.charAt(0).toUpperCase() : "👤"}
                      </div>
                      <div className="ig-header-meta">
                        <h4>{selectedFriend.name}</h4>
                        <span className="ig-status-text">MovieZone member</span>
                      </div>
                    </div>

                    <div className="ig-header-actions">
                      <button
                        className="ig-icon-action-btn"
                        onClick={() => setShowMoviePicker(!showMoviePicker)}
                        title="Share a movie"
                      >
                        🎬
                      </button>
                      <button
                        className="ig-icon-action-btn"
                        onClick={handleShareWatchlistToChat}
                        title="Share your watchlist"
                      >
                        📋
                      </button>
                      <button
                        className={`ig-pill-action-btn ${showRightDrawer ? "active" : ""}`}
                        onClick={() => setShowRightDrawer(!showRightDrawer)}
                        title="View Friend Track & Watchlist"
                      >
                        👁️ View Track
                      </button>
                      <button
                        className="ig-icon-action-btn"
                        onClick={() => setShowRightDrawer(!showRightDrawer)}
                        title="Details"
                      >
                        ℹ️
                      </button>
                    </div>
                  </div>

                  {/* Body: Messages Feed + Optional Side Drawer */}
                  <div className="ig-chat-body-split">
                    <div className="ig-messages-feed">
                      {/* IG Profile Intro in Chat Feed */}
                      <div className="ig-profile-intro-banner">
                        <div className="ig-intro-avatar">
                          <div className="ig-story-ring-gradient-lg">
                            <div className="ig-avatar-inner-lg">
                              {selectedFriend.name ? selectedFriend.name.charAt(0).toUpperCase() : "👤"}
                            </div>
                          </div>
                        </div>
                        <h3>{selectedFriend.name}</h3>
                        <p className="ig-intro-sub">
                          @{selectedFriend.name?.toLowerCase().replace(/\s+/g, "_") || `user_${selectedFriend.userId}`} • MovieZone Cinema
                        </p>
                        <p className="ig-intro-bio">
                          {friendWatchlistError || `${friendWatchlist.length} movies in watchlist`}
                        </p>
                        <div className="ig-intro-btn-row">
                          <button
                            className="ig-intro-profile-btn"
                            onClick={() => setShowRightDrawer(true)}
                          >
                            👁️ View Movie Track & Watchlist
                          </button>
                        </div>
                      </div>

                      {/* Chat Messages */}
                      <div className="ig-bubbles-container">
                        {messages.map((msg) => {
                          const isMe = msg.senderId === normalizedUserId;
                          const messageReactions = reactions.filter((r) => r.messageId === msg.id);
                          const sharedMovie = getSharedMovie(msg);

                          return (
                            <div
                              key={msg.id}
                              className={`ig-message-row ${isMe ? "outgoing" : "incoming"}`}
                            >
                              {!isMe && (
                                <div className="ig-msg-small-avatar">
                                  {selectedFriend.name ? selectedFriend.name.charAt(0).toUpperCase() : "👤"}
                                </div>
                              )}

                              <div className="ig-bubble-wrapper">
                                <div className="ig-bubble">
                                  <p className="ig-bubble-text">{msg.message}</p>

                                  {/* Embedded Shared Movie Post Card (Instagram Reel / Post Style) */}
                                  {msg.sharedMovieTitle && (
                                    <div className="ig-shared-post-card">
                                      <div className="ig-post-top-header">
                                        <span className="ig-post-app-icon">🎬</span>
                                        <span className="ig-post-author">Movie Shared via MovieZone</span>
                                      </div>
                                      <div className="ig-post-media-box">
                                        <div className="ig-post-overlay-info">
                                          <h4>{msg.sharedMovieTitle}</h4>
                                          <span className="ig-post-genre-tag">
                                            {msg.sharedMovieGenre || "Cinema"}
                                          </span>
                                        </div>
                                      </div>
                                      <div className="ig-post-action-bar">
                                        <button
                                          className="ig-post-btn-play"
                                          disabled={!sharedMovie}
                                          onClick={() => handleInspectSharedMovie(sharedMovie)}
                                        >
                                          🎬 View Movie
                                        </button>
                                        <button
                                          className="ig-post-btn-save"
                                          disabled={!sharedMovie}
                                          onClick={() => handleCopyMovieToMyWatchlist(sharedMovie)}
                                        >
                                          🔖 Save to Watchlist
                                        </button>
                                      </div>
                                      {!sharedMovie && <p>This movie is no longer in the catalog.</p>}
                                    </div>
                                  )}

                                  {/* Embedded Shared Watchlist Card */}
                                  {msg.sharedListType === "WATCHLIST" && (
                                    <div className="ig-shared-collection-card">
                                      <div className="ig-collection-icon">📑</div>
                                      <div className="ig-collection-content">
                                        <h5>Curated Watchlist Collection</h5>
                                        <p>
                                          {msg.id > withdrawnUpTo(msg.senderId, msg.receiverId)
                                            ? "Browse full list of recommendations & saved titles"
                                            : isMe
                                            ? "You stopped sharing this watchlist."
                                            : "This watchlist is no longer shared with you."}
                                        </p>
                                        {!isMe && msg.id > withdrawnFromMe && (
                                          <button className="ig-btn-view-collection" onClick={openSharedWatchlist}>
                                            🔍 Open Shared Watchlist
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}

                                  {messageReactions.length > 0 && (
                                    <span className="ig-reaction-badge">
                                      {messageReactions.map((r) => (
                                        <span
                                          key={r.userId}
                                          title={r.userId === normalizedUserId ? "You" : selectedFriend.name}
                                        >
                                          {r.emoji}
                                        </span>
                                      ))}
                                    </span>
                                  )}
                                </div>

                                {/* Hover Emoji Reaction Toolbar */}
                                <div className="ig-reaction-toolbar">
                                  {["❤️", "🔥", "🍿", "👏", "😂"].map((emoji) => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      className="ig-reaction-emoji"
                                      aria-label={`React with ${emoji}`}
                                      aria-pressed={messageReactions.some(
                                        (r) => r.userId === normalizedUserId && r.emoji === emoji
                                      )}
                                      onClick={() => handleReaction(msg.id, emoji)}
                                    >
                                      {emoji}
                                    </button>
                                  ))}
                                </div>

                                <span className="ig-msg-timestamp">
                                  {msg.createdAt
                                    ? new Date(msg.createdAt).toLocaleTimeString([], {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                      })
                                    : "Just now"}
                                  {isMe && " • Sent"}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                        <div ref={chatEndRef} />
                      </div>
                    </div>

                    {/* Collapsible Instagram Details & Friend Track Drawer */}
                    {showRightDrawer && (
                      <div className="ig-details-sidebar">
                        <div className="ig-drawer-header">
                          <h4>Details & Friend Track</h4>
                          <button onClick={() => setShowRightDrawer(false)}>✕</button>
                        </div>

                        <div className="ig-drawer-user-hero">
                          <div className="ig-drawer-avatar">
                            {selectedFriend.name ? selectedFriend.name.charAt(0).toUpperCase() : "👤"}
                          </div>
                          <h3>{selectedFriend.name}</h3>
                          <button
                            className={isFollowingSelected ? "ig-danger-pill-btn" : "ig-btn-follow"}
                            onClick={() => handleToggleFollow(selectedFriend)}
                          >
                            {isFollowingSelected ? "Unfollow" : "Follow"}
                          </button>
                        </div>

                        {/* Status Tabs */}
                        <div className="ig-drawer-section">
                          <h5>📋 {selectedFriend.name}'s Watchlist</h5>
                          <div className="ig-status-pills-row">
                            {["ALL", "PLAN_TO_WATCH", "WATCHING", "COMPLETED", "FAVORITE"].map((tab) => (
                              <button
                                key={tab}
                                className={`ig-status-filter-pill ${
                                  friendWatchlistFilter === tab ? "active" : ""
                                }`}
                                onClick={() => setFriendWatchlistFilter(tab)}
                              >
                                {tab === "ALL"
                                  ? "All"
                                  : tab === "PLAN_TO_WATCH"
                                  ? "📌 Plan"
                                  : tab === "WATCHING"
                                  ? "🍿 Watching"
                                  : tab === "COMPLETED"
                                  ? "✅ Done"
                                  : "❤️ Fav"}
                              </button>
                            ))}
                          </div>

                          <div className="ig-drawer-movies-list">
                            {filteredFriendWatchlist.length === 0 ? (
                              <p className="ig-empty-drawer-note">
                                {friendWatchlistError || "No movies in this list."}{" "}
                                {friendWatchlistError && (
                                  <button
                                    className="ig-blue-link-btn"
                                    onClick={() => fetchFriendWatchlist(selectedFriend.userId)}
                                  >
                                    Try again
                                  </button>
                                )}
                              </p>
                            ) : (
                              filteredFriendWatchlist.map((m) => (
                                <div key={m.movieId} className="ig-drawer-movie-item">
                                  <div className="ig-drawer-movie-info">
                                    <strong>{m.title}</strong>
                                    <span>{m.genre || "Cinema"}</span>
                                  </div>
                                  <div className="ig-drawer-movie-actions">
                                    <button
                                      className="ig-btn-sm-trailer"
                                      onClick={() => setInspectMovie(m)}
                                    >
                                      ▶
                                    </button>
                                    <button
                                      className="ig-btn-sm-add"
                                      onClick={() => handleCopyMovieToMyWatchlist(m)}
                                      title="Add to my watchlist"
                                    >
                                      + Add
                                    </button>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>

                        {/* Friend's Recent Ratings */}
                        <div className="ig-drawer-section">
                          <h5>⭐ Recent Friend Ratings</h5>
                          <div className="ig-drawer-movies-list">
                            {activityError ? (
                              <p className="ig-empty-drawer-note" role="alert">
                                {activityError}{" "}
                                <button className="ig-blue-link-btn" onClick={fetchFriendsActivity}>
                                  Try again
                                </button>
                              </p>
                            ) : friendsActivity.filter(
                              (r) => !r?.user?.userId || r.user.userId === selectedFriend.userId
                            ).length === 0 ? (
                              <p className="ig-empty-drawer-note">No recent ratings from this friend yet.</p>
                            ) : (
                              friendsActivity
                                .filter((r) => !r?.user?.userId || r.user.userId === selectedFriend.userId)
                                .slice(0, 10)
                                .map((r) => (
                                  <div
                                    key={r.ratingId || `${r.user?.userId}-${r.movie?.movieId}`}
                                    className="ig-drawer-movie-item"
                                  >
                                    <div className="ig-drawer-movie-info">
                                      <strong>{r.movie?.title || "Movie"}</strong>
                                      <span>
                                        {r.user?.name || selectedFriend.name} • ⭐ {r.score}/5
                                      </span>
                                      {r.reviewText && <em>"{r.reviewText}"</em>}
                                    </div>
                                    {r.movie && (
                                      <div className="ig-drawer-movie-actions">
                                        <button
                                          className="ig-btn-sm-trailer"
                                          onClick={() => setInspectMovie(r.movie)}
                                          title="View movie details"
                                        >
                                          ▶
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                ))
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Movie Picker Drawer Popup */}
                  {showMoviePicker && (
                    <div className="ig-movie-picker-popup">
                      <div className="ig-picker-head">
                        <span>🎬 Attach Movie Recommendation</span>
                        <button onClick={() => setShowMoviePicker(false)}>✕</button>
                      </div>
                      <input
                        type="text"
                        className="ig-picker-input"
                        placeholder="Search movie title (e.g. Inception, Toy Story)..."
                        value={movieSearchQuery}
                        onChange={(e) => setMovieSearchQuery(e.target.value)}
                      />
                      <div className="ig-picker-list">
                        {catalog.error && <LoadError message={catalog.error} onRetry={catalog.reload} />}
                        {!catalog.error && !catalog.loading && catalog.movies.length === 0 && (
                          <p className="ig-empty-drawer-note">No movies found.</p>
                        )}
                        {catalog.movies.map((m) => (
                          <div
                            key={m.movieId}
                            className="ig-picker-item"
                            onClick={() => {
                              setSelectedMovieToShare(m);
                              setShowMoviePicker(false);
                            }}
                          >
                            <div>
                              <strong>{m.title}</strong>
                              <span>{m.genre || "Cinema"}</span>
                            </div>
                            <span className="ig-picker-attach-pill">Attach 📎</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Selected Movie Chip preview above input */}
                  {selectedMovieToShare && (
                    <div className="ig-attached-chip">
                      <span>🎬 Ready to share: <strong>{selectedMovieToShare.title}</strong></span>
                      <button onClick={() => setSelectedMovieToShare(null)}>✕</button>
                    </div>
                  )}

                  {/* Instagram DM Input Capsule Bar */}
                  <form className="ig-bottom-input-bar" onSubmit={handleSendMessage}>
                    <button
                      type="button"
                      className="ig-input-addon-btn"
                      onClick={() => setShowMoviePicker(!showMoviePicker)}
                      title="Attach Movie"
                    >
                      🎬
                    </button>
                    <button
                      type="button"
                      className="ig-input-addon-btn"
                      onClick={handleShareWatchlistToChat}
                      title="Share Watchlist"
                    >
                      📋
                    </button>
                    <input
                      type="text"
                      className="ig-dm-input-field"
                      placeholder={`Message ${selectedFriend.name}...`}
                      value={messageInput}
                      onChange={(e) => setMessageInput(e.target.value)}
                    />
                    {messageInput.trim() || selectedMovieToShare ? (
                      <button type="submit" className="ig-send-text-btn">
                        Send
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ig-input-addon-btn"
                        onClick={() => setMessageInput("🍿 Check this out!")}
                      >
                        ❤️
                      </button>
                    )}
                  </form>
                </>
              ) : (
                <div className="ig-no-chat-selected">
                  <div className="ig-large-dm-icon">💬</div>
                  <h3>Your Direct Messages</h3>
                  <p>Send movie recommendations, chat about films, and share watchlists with friends.</p>
                  <button className="ig-primary-btn" onClick={() => setActiveTab("DISCOVER")}>
                    Send Message
                  </button>
                </div>
              )}
            </div>
          )}

          {/* VIEW 2: DISCOVER & FIND FRIENDS */}
          {activeTab === "DISCOVER" && (
            <div className="ig-discover-container">
              <div className="ig-discover-header">
                <h3>🔍 Discover & Message Friends</h3>
                <p>Connect with other movie enthusiasts on MovieZone to share recommendations.</p>
              </div>

              <div className="ig-users-grid">
                {usersError ? (
                  <LoadError message={usersError} onRetry={fetchAllUsers} />
                ) : allUsers.length === 0 ? (
                  <div className="ig-empty-inbox">
                    <p>No other registered users found yet.</p>
                  </div>
                ) : (
                  allUsers.map((userItem) => {
                    const isFollowed = friends.some((f) => f.userId === userItem.userId);
                    return (
                      <div key={userItem.userId} className="ig-user-card">
                        <div className="ig-user-card-avatar">
                          {userItem.name ? userItem.name.charAt(0).toUpperCase() : "👤"}
                        </div>
                        <h4>{userItem.name}</h4>
                        <span className="ig-user-card-handle">
                          @{userItem.name?.toLowerCase().replace(/\s+/g, "_") || `user_${userItem.userId}`}
                        </span>

                        <div className="ig-user-card-actions">
                          <button
                            className={isFollowed ? "ig-btn-following" : "ig-btn-follow"}
                            onClick={() => handleToggleFollow(userItem)}
                          >
                            {isFollowed ? "Following" : "Follow"}
                          </button>
                          <button
                            className="ig-btn-direct-message"
                            onClick={() => openChat(userItem)}
                          >
                            Message
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Embedded Movie Detail Modal for Trailers & Ratings */}
      {inspectMovie && (
        <MovieDetailModal
          movie={inspectMovie}
          onClose={() => setInspectMovie(null)}
          userId={normalizedUserId}
          onWatchlistAdded={() => showToast(`Saved "${inspectMovie.title}" to your Watchlist!`)}
        />
      )}
    </div>
  );
}