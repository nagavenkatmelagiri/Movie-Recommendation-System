import React, { useEffect, useState, useRef } from "react";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { getMovies } from "../../services/movieService";
import { getFriendsRatings } from "../../services/ratingService";
import { getWatchlist, upsertWatchlist } from "../../services/watchlistService";
import {
  followUser,
  getFollowingUsers,
  getUsersDirectory,
  unfollowUser,
} from "../../services/socialService";
import { getConversation, sendMessage } from "../../services/chatService";
import { getFallbackPoster, getVerifiedPosterUrl } from "../../services/tmdbService";
import MovieDetailModal from "../MovieDetailModal/MovieDetailModal";

export default function FriendsActivity({ userId }) {
  const normalizedUserId = Number(userId) || 0;

  // Active Main View or Drawer: "CHAT", "TRACK", "DISCOVER"
  const [activeTab, setActiveTab] = useState("CHAT");
  const [friends, setFriends] = useState([]);
  const [selectedFriend, setSelectedFriend] = useState(null);
  const [allUsers, setAllUsers] = useState([]);
  const [friendsActivity, setFriendsActivity] = useState([]);
  const [friendWatchlist, setFriendWatchlist] = useState([]);
  const [friendWatchlistFilter, setFriendWatchlistFilter] = useState("ALL");
  const [showRightDrawer, setShowRightDrawer] = useState(false);

  // Chat State
  const [messages, setMessages] = useState([]);
  const [messageInput, setMessageInput] = useState("");
  const [showMoviePicker, setShowMoviePicker] = useState(false);
  const [movieSearchQuery, setMovieSearchQuery] = useState("");
  const [allCatalogMovies, setAllCatalogMovies] = useState([]);
  const [selectedMovieToShare, setSelectedMovieToShare] = useState(null);
  const [searchContactText, setSearchContactText] = useState("");
  const [messageReactions, setMessageReactions] = useState({});

  // Movie Details Modal
  const [inspectMovie, setInspectMovie] = useState(null);
  const [toastMessage, setToastMessage] = useState("");

  const chatEndRef = useRef(null);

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
      if (list.length > 0 && !selectedFriend) {
        setSelectedFriend(list[0]);
      }
    } catch (e) {
      setFriends([]);
    }
  };

  const fetchAllUsers = async () => {
    if (!normalizedUserId) return;
    try {
      const users = await getUsersDirectory();
      const list = users.filter((u) => u.userId !== normalizedUserId);
      setAllUsers(list);
    } catch (e) {
      setAllUsers([]);
      showToast(extractApiErrorMessage(e, "Unable to load users directory."));
    }
  };

  const fetchFriendsActivity = async () => {
    if (!normalizedUserId) return;
    try {
      const list = await getFriendsRatings(normalizedUserId);
      setFriendsActivity(list);
    } catch (e) {
      setFriendsActivity([]);
    }
  };

  const fetchCatalogMovies = async () => {
    try {
      const list = await getMovies();
      setAllCatalogMovies(list);
    } catch (e) {
      setAllCatalogMovies([]);
    }
  };

  useEffect(() => {
    fetchFriends();
    fetchAllUsers();
    fetchFriendsActivity();
    fetchCatalogMovies();
  }, [normalizedUserId]);

  // 2. Fetch Conversation Messages & Friend's Watchlist
  const fetchConversation = async (friendId) => {
    if (!friendId || !normalizedUserId) return;
    try {
      const list = await getConversation(normalizedUserId, friendId);
      setMessages(list);
    } catch (e) {
      setMessages([]);
      showToast(extractApiErrorMessage(e, "Unable to load conversation."));
    }
  };

  const fetchFriendWatchlist = async (friendId) => {
    if (!friendId) return;
    try {
      const list = await getWatchlist(friendId);
      setFriendWatchlist(list);
    } catch (e) {
      setFriendWatchlist([]);
    }
  };

  useEffect(() => {
    if (selectedFriend) {
      fetchConversation(selectedFriend.userId);
      fetchFriendWatchlist(selectedFriend.userId);
    }
  }, [selectedFriend]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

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
      setMessages((prev) => [...prev, sent]);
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
      setMessages((prev) => [...prev, sent]);
      showToast("Watchlist shared in direct message!");
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to share watchlist."));
    }
  };

  const handleReaction = (msgId, emoji) => {
    setMessageReactions((prev) => ({
      ...prev,
      [msgId]: prev[msgId] === emoji ? null : emoji,
    }));
  };

  // 4. Follow / Unfollow Friend
  const handleToggleFollow = async (targetUser) => {
    if (!normalizedUserId) return;
    const isFollowed = friends.some((f) => f.userId === targetUser.userId);
    try {
      if (isFollowed) {
        await unfollowUser(normalizedUserId, targetUser.userId);
        setFriends((prev) => prev.filter((f) => f.userId !== targetUser.userId));
        if (selectedFriend?.userId === targetUser.userId) {
          setSelectedFriend(null);
        }
        showToast(`Unfollowed ${targetUser.name}`);
      } else {
        await followUser(normalizedUserId, targetUser.userId);
        setFriends((prev) => [...prev, targetUser]);
        setSelectedFriend(targetUser);
        showToast(`Now following ${targetUser.name}!`);
      }
      fetchFriendsActivity();
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Unable to update follow status."));
    }
  };

  // 5. Copy Movie to My Watchlist
  const handleCopyMovieToMyWatchlist = async (movie) => {
    try {
      await upsertWatchlist({
        movieId: movie.movieId,
        status: "PLAN_TO_WATCH",
        notes: `Shared by ${selectedFriend?.name || "friend"} via Direct Message`,
        userRating: 0,
      });
      showToast(`Saved "${movie.title}" to your Watchlist!`);
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Unable to save movie to Watchlist."));
    }
  };

  const filteredContacts = friends.filter((f) =>
    (f.name || `User ${f.userId}`).toLowerCase().includes(searchContactText.toLowerCase())
  );

  const filteredCatalogMovies = allCatalogMovies
    .filter((m) => m.title.toLowerCase().includes(movieSearchQuery.toLowerCase()))
    .slice(0, 8);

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

          {/* Stories / Online Friends Row */}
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
                onClick={() => {
                  setSelectedFriend(f);
                  setActiveTab("CHAT");
                }}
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
            {filteredContacts.length === 0 ? (
              <div className="ig-empty-inbox">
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
                    onClick={() => {
                      setSelectedFriend(friend);
                      setActiveTab("CHAT");
                    }}
                  >
                    <div className="ig-thread-avatar-wrap">
                      <div className="ig-thread-avatar">
                        {friend.name ? friend.name.charAt(0).toUpperCase() : "👤"}
                      </div>
                      <span className="ig-online-badge" />
                    </div>
                    <div className="ig-thread-info">
                      <div className="ig-thread-top">
                        <span className="ig-thread-name">{friend.name || `User #${friend.userId}`}</span>
                        <span className="ig-thread-time">Active now</span>
                      </div>
                      <div className="ig-thread-snippet">
                        <span>Tap to chat & share movies • Active now</span>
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
                        <span className="ig-status-text">Active now • MovieZone</span>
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
                          Cinema Enthusiast • {friendWatchlist.length} movies in watchlist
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
                        {messages.map((msg, idx) => {
                          const isMe = msg.senderId === normalizedUserId;
                          const reaction = messageReactions[msg.id || idx];

                          return (
                            <div
                              key={msg.id || idx}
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
                                          onClick={() =>
                                            setInspectMovie({
                                              movieId: msg.sharedMovieId || 1,
                                              title: msg.sharedMovieTitle,
                                              genre: msg.sharedMovieGenre,
                                            })
                                          }
                                        >
                                          ▶ Watch Trailer
                                        </button>
                                        <button
                                          className="ig-post-btn-save"
                                          onClick={() =>
                                            handleCopyMovieToMyWatchlist({
                                              movieId: msg.sharedMovieId || 1,
                                              title: msg.sharedMovieTitle,
                                            })
                                          }
                                        >
                                          🔖 Save to Watchlist
                                        </button>
                                      </div>
                                    </div>
                                  )}

                                  {/* Embedded Shared Watchlist Card */}
                                  {msg.sharedListType === "WATCHLIST" && (
                                    <div className="ig-shared-collection-card">
                                      <div className="ig-collection-icon">📑</div>
                                      <div className="ig-collection-content">
                                        <h5>Curated Watchlist Collection</h5>
                                        <p>Browse full list of recommendations & saved titles</p>
                                        <button
                                          className="ig-btn-view-collection"
                                          onClick={() => setShowRightDrawer(true)}
                                        >
                                          🔍 Open Shared Watchlist ({friendWatchlist.length})
                                        </button>
                                      </div>
                                    </div>
                                  )}

                                  {reaction && <span className="ig-reaction-badge">{reaction}</span>}
                                </div>

                                {/* Hover Emoji Reaction Toolbar */}
                                <div className="ig-reaction-toolbar">
                                  {["❤️", "🔥", "🍿", "👏", "😂"].map((emoji) => (
                                    <span
                                      key={emoji}
                                      className="ig-reaction-emoji"
                                      onClick={() => handleReaction(msg.id || idx, emoji)}
                                    >
                                      {emoji}
                                    </span>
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
                          <span className="ig-drawer-email">{selectedFriend.email}</span>
                          <button
                            className="ig-danger-pill-btn"
                            onClick={() => handleToggleFollow(selectedFriend)}
                          >
                            Unfollow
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
                              <p className="ig-empty-drawer-note">No movies in this list.</p>
                            ) : (
                              filteredFriendWatchlist.map((m) => (
                                <div key={m.movieId} className="ig-drawer-movie-item">
                                  <div className="ig-drawer-movie-info">
                                    <strong>{m.title}</strong>
                                    <span>{m.genre || "Cinema"}</span>
                                    {m.notes && <em>"{m.notes}"</em>}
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
                            {friendsActivity.filter(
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
                        {filteredCatalogMovies.map((m) => (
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
                {allUsers.length === 0 ? (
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
                        <span className="ig-user-card-email">{userItem.email}</span>

                        <div className="ig-user-card-actions">
                          <button
                            className={isFollowed ? "ig-btn-following" : "ig-btn-follow"}
                            onClick={() => handleToggleFollow(userItem)}
                          >
                            {isFollowed ? "Following" : "Follow"}
                          </button>
                          <button
                            className="ig-btn-direct-message"
                            onClick={() => {
                              if (!isFollowed) handleToggleFollow(userItem);
                              setSelectedFriend(userItem);
                              setActiveTab("CHAT");
                            }}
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