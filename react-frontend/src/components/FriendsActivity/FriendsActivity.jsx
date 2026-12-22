import React, { useEffect, useLayoutEffect, useState, useRef } from "react";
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
import {
  displayTitle,
  displayTitleWithYear,
  formatQuickAddMessage,
  splitGenres,
  STATUS_LABELS,
} from "../../services/displayHelpers";
import { emojiName, insertAt, isEmojiOnly, QUICK_REACTIONS } from "../../services/emojis";
import { buildContacts, getConversationWith, mergeMessages } from "../../services/inbox";
import { startPolling } from "../../services/polling";
import { getSharedMovie } from "../../services/sharedMovie";
import Avatar from "../Common/Avatar";
import Dialog from "../Common/Dialog";
import Icon from "../Common/Icon";
import LoadError from "../Common/LoadError";
import Toast from "../Common/Toast";
import EmojiPicker from "../EmojiPicker/EmojiPicker";
import MovieDetailModal from "../MovieDetailModal/MovieDetailModal";

const POLL_INTERVAL_MS = 5000;
// Ask again for the last few IDs too, in case a message was saved slightly out of order.
const POLL_ID_OVERLAP = 20;
const LONG_PRESS_MS = 450;

const shorten = (text = "") => {
  const letters = Array.from(text);
  return letters.length > 30 ? `${letters.slice(0, 30).join("")}…` : text;
};

/** Who reacted to a message, for people who can't point at the emoji. */
function ReactionList({ reactions, userId, name, onRemove, onClose }) {
  return (
    <Dialog labelledBy="reactions-title" className="dialog-small" onClose={onClose}>
      <div className="dialog-body">
        <h2 id="reactions-title">Reactions</h2>
        <ul className="ig-reaction-list">
          {reactions.map((r) => (
            <li key={r.userId}>
              <span className="ig-reaction-big" role="img" aria-label={emojiName(r.emoji)}>
                {r.emoji}
              </span>
              <strong>{r.userId === userId ? "You" : name}</strong>
              {r.userId === userId && (
                <button type="button" className="btn btn-sm" onClick={() => onRemove(r)}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

export default function FriendsActivity({ userId }) {
  const normalizedUserId = Number(userId) || 0;

  // "CHAT" or "DISCOVER"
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
  // "MESSAGE" while writing, or the ID of the message to react to
  const [emojiFor, setEmojiFor] = useState(null);
  // On touch screens: the message whose quick reactions are shown
  const [reactingTo, setReactingTo] = useState(null);
  // The message whose reactions are listed with names
  const [reactionsOf, setReactionsOf] = useState(null);

  // Movie Details Modal
  const [inspectMovie, setInspectMovie] = useState(null);
  const [toastMessage, setToastMessage] = useState("");

  const catalog = useMovieSearch({ q: movieSearchQuery.trim() }, { pageSize: 8, enabled: showMoviePicker });

  const feedRef = useRef(null);
  const messageInputRef = useRef(null);
  const cursorRef = useRef(null);
  const emojiButtonRef = useRef(null);
  const pressRef = useRef(null);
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

  // The directory knows everyone's current picture; messages carry only names
  const pictureOf = (id) => [...allUsers, ...friends].find((u) => u.userId === id)?.picture;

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
    setEmojiFor(null);
    setReactingTo(null);
    setSelectedFriend(person);
    setActiveTab("CHAT");
  };

  const openSharedWatchlist = () => {
    fetchFriendWatchlist(selectedFriend.userId);
    setFriendWatchlistFilter("ALL");
    setShowRightDrawer(true);
  };

  useEffect(() => {
    const feed = feedRef.current;
    if (feed) feed.scrollTop = feed.scrollHeight;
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
        message: text || `Check out ${displayTitleWithYear(selectedMovieToShare.title)}!`,
        sharedMovieId: selectedMovieToShare?.movieId || null,
        sharedListType: null,
      });
      addMessages([sent]);
      setMessageInput("");
      setSelectedMovieToShare(null);
      setShowMoviePicker(false);
      setEmojiFor(null);
    } catch (err) {
      showToast(extractApiErrorMessage(err, "Failed to send message."));
    }
  };

  const handleShareWatchlistToChat = async () => {
    if (!selectedFriend) return;
    try {
      const sent = await sendMessage({
        receiverId: selectedFriend.userId,
        message: "I shared my watchlist with you.",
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
    setReactingTo(null);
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

  const addEmojiToMessage = (emoji) => {
    const input = messageInputRef.current;
    const next = insertAt(messageInput, emoji, input.selectionStart, input.selectionEnd);
    cursorRef.current = next.cursor;
    setMessageInput(next.text);
  };

  // Keeps the cursor behind the emoji; without this it would jump to the end
  useLayoutEffect(() => {
    if (cursorRef.current === null) return;
    messageInputRef.current?.setSelectionRange(cursorRef.current, cursorRef.current);
    cursorRef.current = null;
  }, [messageInput]);

  const openEmojis = (target, button) => {
    emojiButtonRef.current = button;
    setShowMoviePicker(false);
    setEmojiFor(target);
  };

  const closeEmojis = () => {
    if (emojiFor === "MESSAGE") messageInputRef.current?.focus();
    else emojiButtonRef.current?.focus();
    setEmojiFor(null);
  };

  // Holding a message on a touch screen shows the reactions
  const cancelPress = () => clearTimeout(pressRef.current);
  const startPress = (e, messageId) => {
    cancelPress();
    if (e.pointerType !== "touch" || e.target.closest("button")) return;
    pressRef.current = setTimeout(() => {
      setReactingTo(messageId);
      navigator.vibrate?.(15);
    }, LONG_PRESS_MS);
  };
  useEffect(() => cancelPress, []);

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
      showToast(formatQuickAddMessage(displayTitle(movie.title), entry));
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

  const friendRatings = friendsActivity.filter((r) => !r?.user?.userId || r.user.userId === selectedFriend?.userId);
  const showsMain = activeTab === "DISCOVER" || selectedFriend;

  const retryRow = (message, onRetry) => (
    <p className="notice notice-error" role="alert">
      {message}{" "}
      <button type="button" className="link-btn" onClick={onRetry}>
        Try again
      </button>
    </p>
  );

  return (
    <main className="page page-chat">
      <h1 className="visually-hidden">Friends</h1>
      <Toast message={toastMessage} />
      {reactionsOf && selectedFriend && (
        <ReactionList
          reactions={reactions.filter((r) => r.messageId === reactionsOf)}
          userId={normalizedUserId}
          name={selectedFriend.name}
          onRemove={(mine) => {
            handleReaction(mine.messageId, mine.emoji);
            setReactionsOf(null);
          }}
          onClose={() => setReactionsOf(null)}
        />
      )}

      <div className={`ig-frame ${showsMain ? "shows-main" : ""}`}>
        <section className="ig-inbox" aria-label="Conversations">
          <div className="ig-inbox-head">
            <h2>Messages</h2>
            <button type="button" className="btn btn-sm" onClick={() => setActiveTab("DISCOVER")}>
              <Icon name="people" /> Find Users
            </button>
          </div>
          <input
            type="search"
            className="input"
            aria-label="Search conversations"
            placeholder="Search conversations"
            value={searchContactText}
            onChange={(e) => setSearchContactText(e.target.value)}
          />
          <div className="ig-threads">
            {messagesError && retryRow(messagesError, fetchNewMessages)}
            {friendsError && retryRow(friendsError, fetchFriends)}
            {filteredContacts.length === 0
              ? !messagesError &&
                !friendsError && <p className="ig-empty">No conversations yet. Find someone to talk films with.</p>
              : filteredContacts.map((friend) => (
                  <button
                    key={friend.userId}
                    type="button"
                    className="ig-thread-item"
                    aria-current={selectedFriend?.userId === friend.userId && activeTab === "CHAT" ? "true" : undefined}
                    onClick={() => openChat(friend)}
                  >
                    <Avatar name={friend.name} picture={pictureOf(friend.userId)} />
                    <span className="ig-thread-text">
                      <strong>{friend.name || `User #${friend.userId}`}</strong>
                      <span>{friend.lastMessage?.message || "No messages yet"}</span>
                    </span>
                    {friend.unread > 0 && (
                      <span className="ig-unread-badge" role="img" aria-label={`${friend.unread} unread messages`}>
                        {friend.unread}
                      </span>
                    )}
                  </button>
                ))}
          </div>
        </section>

        <section className="ig-main" aria-label={activeTab === "DISCOVER" ? "Find users" : "Conversation"}>
          {activeTab === "CHAT" && !selectedFriend && (
            <div className="ig-nothing-open">
              <h2>Talk films</h2>
              <p>Choose a conversation, or find someone new to share films and watchlists with.</p>
            </div>
          )}

          {activeTab === "CHAT" && selectedFriend && (
            <>
              <header className="ig-chat-header">
                <button
                  type="button"
                  className="btn btn-icon ig-back"
                  aria-label="Back to conversations"
                  onClick={() => setSelectedFriend(null)}
                >
                  <Icon name="back" />
                </button>
                <Avatar name={selectedFriend.name} picture={pictureOf(selectedFriend.userId)} />
                <div className="ig-chat-with">
                  <h2>{selectedFriend.name}</h2>
                  <p className="ig-intro-bio">
                    {friendWatchlistError ||
                      `${friendWatchlist.length} ${friendWatchlist.length === 1 ? "movie" : "movies"} in watchlist`}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-expanded={showRightDrawer}
                  onClick={() => setShowRightDrawer(!showRightDrawer)}
                >
                  Details
                </button>
              </header>

              <div className="ig-chat-body">
                <div className="ig-feed" ref={feedRef}>
                  {messages.length === 0 && <p className="ig-empty">No messages yet. Say hello, or share a film.</p>}
                  {messages.map((msg) => {
                    const isMe = msg.senderId === normalizedUserId;
                    const messageReactions = reactions.filter((r) => r.messageId === msg.id);
                    const myReaction = messageReactions.find((r) => r.userId === normalizedUserId)?.emoji;
                    const sharedMovie = getSharedMovie(msg);
                    const isBig = !msg.sharedMovieTitle && !msg.sharedListType && isEmojiOnly(msg.message);
                    return (
                      <div key={msg.id} className={`ig-message-row ${isMe ? "outgoing" : "incoming"}`}>
                        <div className="ig-bubble-wrapper">
                          <div
                            className={`ig-bubble ${isBig ? "is-emoji" : ""}`}
                            onPointerDown={(e) => startPress(e, msg.id)}
                            onPointerUp={cancelPress}
                            onPointerCancel={cancelPress}
                            onPointerMove={(e) => (Math.abs(e.movementX) + Math.abs(e.movementY) > 6) && cancelPress()}
                          >
                            <p>{msg.message}</p>

                            {msg.sharedMovieTitle && (
                              <div className="ig-attachment">
                                <strong>{displayTitleWithYear(msg.sharedMovieTitle)}</strong>
                                <span className="muted">{splitGenres({ genre: msg.sharedMovieGenre }).join(", ")}</span>
                                {sharedMovie ? (
                                  <div className="button-row">
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      onClick={() => handleInspectSharedMovie(sharedMovie)}
                                    >
                                      View Movie
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      onClick={() => handleCopyMovieToMyWatchlist(sharedMovie)}
                                    >
                                      Save to Watchlist
                                    </button>
                                  </div>
                                ) : (
                                  <span>This movie is no longer in the catalog.</span>
                                )}
                              </div>
                            )}

                            {msg.sharedListType === "WATCHLIST" && (
                              <div className="ig-attachment">
                                <strong>Shared watchlist</strong>
                                {msg.id <= withdrawnUpTo(msg.senderId, msg.receiverId) && (
                                  <span>
                                    {isMe
                                      ? "You stopped sharing this watchlist."
                                      : "This watchlist is no longer shared with you."}
                                  </span>
                                )}
                                {!isMe && msg.id > withdrawnFromMe && (
                                  <button type="button" className="btn btn-sm" onClick={openSharedWatchlist}>
                                    Open Shared Watchlist
                                  </button>
                                )}
                              </div>
                            )}

                            {messageReactions.length > 0 && (
                              <button
                                type="button"
                                className="ig-reaction-badge"
                                aria-label={`Reactions: ${messageReactions
                                  .map((r) => `${r.userId === normalizedUserId ? "you" : selectedFriend.name} ${emojiName(r.emoji)}`)
                                  .join(", ")}`}
                                onClick={() => setReactionsOf(msg.id)}
                              >
                                {messageReactions.map((r) => (
                                  <span key={r.userId}>{r.emoji}</span>
                                ))}
                              </button>
                            )}
                          </div>

                          <div className="ig-message-foot">
                            <time>
                              {msg.createdAt
                                ? new Date(msg.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
                                : "Just now"}
                            </time>
                            <button
                              type="button"
                              className="ig-react-btn"
                              aria-label="React to this message"
                              aria-expanded={reactingTo === msg.id}
                              onClick={() => setReactingTo(reactingTo === msg.id ? null : msg.id)}
                            >
                              <Icon name="smile" />
                            </button>
                            <div
                              className={`ig-reactions ${reactingTo === msg.id ? "is-open" : ""}`}
                              role="group"
                              aria-label="React"
                            >
                              {QUICK_REACTIONS.map((emoji) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  aria-label={`React with ${emoji}`}
                                  aria-pressed={myReaction === emoji}
                                  onClick={() => handleReaction(msg.id, emoji)}
                                >
                                  {emoji}
                                </button>
                              ))}
                              <button
                                type="button"
                                aria-label="More reactions"
                                title="More reactions"
                                onClick={(e) => openEmojis(msg.id, e.currentTarget)}
                              >
                                <Icon name="plus" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {showRightDrawer && (
                  <aside className="ig-details-sidebar" aria-label={`About ${selectedFriend.name}`}>
                    <div className="ig-details-head">
                      <h3>{selectedFriend.name}</h3>
                      <button
                        type="button"
                        className="btn btn-icon"
                        aria-label="Close details"
                        onClick={() => setShowRightDrawer(false)}
                      >
                        <Icon name="close" />
                      </button>
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm ${isFollowingSelected ? "" : "btn-primary"}`}
                      onClick={() => handleToggleFollow(selectedFriend)}
                    >
                      {isFollowingSelected ? "Unfollow" : "Follow"}
                    </button>

                    <h4>Watchlist</h4>
                    {friendWatchlistError ? (
                      <p>
                        {friendWatchlistError}{" "}
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => fetchFriendWatchlist(selectedFriend.userId)}
                        >
                          Try again
                        </button>
                      </p>
                    ) : (
                      <>
                        <select
                          className="input"
                          aria-label="Watchlist status"
                          value={friendWatchlistFilter}
                          onChange={(e) => setFriendWatchlistFilter(e.target.value)}
                        >
                          <option value="ALL">All</option>
                          {Object.entries(STATUS_LABELS).map(([status, label]) => (
                            <option key={status} value={status}>
                              {label}
                            </option>
                          ))}
                        </select>
                        {filteredFriendWatchlist.length === 0 && <p className="muted">No movies in this list.</p>}
                        <ul className="film-list">
                          {filteredFriendWatchlist.map((m) => (
                            <li key={m.movieId}>
                              <button type="button" className="film-list-open" onClick={() => setInspectMovie(m)}>
                                <strong>{displayTitleWithYear(m.title)}</strong>
                                <span>{splitGenres(m).join(", ")}</span>
                              </button>
                              <button
                                type="button"
                                className="btn btn-icon"
                                aria-label={`Add ${displayTitle(m.title)} to my watchlist`}
                                title="Add to my watchlist"
                                onClick={() => handleCopyMovieToMyWatchlist(m)}
                              >
                                <Icon name="plus" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      </>
                    )}

                    <h4>Recent Friend Ratings</h4>
                    {activityError ? (
                      retryRow(activityError, fetchFriendsActivity)
                    ) : friendRatings.length === 0 ? (
                      <p className="muted">No recent ratings from this friend yet.</p>
                    ) : (
                      <ul className="film-list">
                        {friendRatings.slice(0, 10).map((r) => (
                          <li key={r.ratingId || `${r.user?.userId}-${r.movie?.movieId}`}>
                            <button
                              type="button"
                              className="film-list-open"
                              disabled={!r.movie}
                              onClick={() => setInspectMovie(r.movie)}
                            >
                              <strong>{displayTitleWithYear(r.movie?.title)}</strong>
                              <span className="rating">★ {r.score} / 5</span>
                              {r.reviewText && <span>{r.reviewText}</span>}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </aside>
                )}
              </div>

              {emojiFor && (
                <EmojiPicker
                  key={emojiFor}
                  title={
                    emojiFor === "MESSAGE"
                      ? "Emojis"
                      : `React to "${shorten(messages.find((m) => m.id === emojiFor)?.message)}"`
                  }
                  userId={normalizedUserId}
                  onClose={closeEmojis}
                  onPick={(emoji) => {
                    if (emojiFor === "MESSAGE") return addEmojiToMessage(emoji);
                    const mine = reactions.find((r) => r.messageId === emojiFor && r.userId === normalizedUserId);
                    if (mine?.emoji !== emoji) handleReaction(emojiFor, emoji);
                    closeEmojis();
                  }}
                />
              )}

              {showMoviePicker && (
                <div className="ig-picker">
                  <div className="ig-details-head">
                    <h3>Share a movie</h3>
                    <button
                      type="button"
                      className="btn btn-icon"
                      aria-label="Close film search"
                      onClick={() => setShowMoviePicker(false)}
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                  <input
                    type="search"
                    className="input ig-picker-input"
                    aria-label="Search for a movie to share"
                    placeholder="Search by title"
                    value={movieSearchQuery}
                    onChange={(e) => setMovieSearchQuery(e.target.value)}
                  />
                  <div className="ig-picker-list">
                    {catalog.error && <LoadError message={catalog.error} onRetry={catalog.reload} />}
                    {!catalog.error && !catalog.loading && catalog.movies.length === 0 && (
                      <p className="muted">No movies found.</p>
                    )}
                    {catalog.movies.map((m) => (
                      <button
                        key={m.movieId}
                        type="button"
                        className="film-list-open ig-picker-item"
                        onClick={() => {
                          setSelectedMovieToShare(m);
                          setShowMoviePicker(false);
                        }}
                      >
                        <strong>{displayTitleWithYear(m.title)}</strong>
                        <span>{splitGenres(m).join(", ")}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {selectedMovieToShare && (
                <div className="ig-attached">
                  <span>
                    Sharing <strong>{displayTitleWithYear(selectedMovieToShare.title)}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn-icon"
                    aria-label="Do not share this movie"
                    onClick={() => setSelectedMovieToShare(null)}
                  >
                    <Icon name="close" />
                  </button>
                </div>
              )}

              <form className="ig-composer" onSubmit={handleSendMessage}>
                <button
                  type="button"
                  className="btn btn-icon"
                  aria-label="Share a movie"
                  title="Share a movie"
                  aria-expanded={showMoviePicker}
                  onClick={() => {
                    setEmojiFor(null);
                    setShowMoviePicker(!showMoviePicker);
                  }}
                >
                  <Icon name="film" />
                </button>
                <button
                  type="button"
                  className="btn btn-icon"
                  aria-label="Share your watchlist"
                  title="Share your watchlist"
                  onClick={handleShareWatchlistToChat}
                >
                  <Icon name="list" />
                </button>
                <button
                  type="button"
                  className="btn btn-icon"
                  aria-label="Add an emoji"
                  title="Add an emoji"
                  aria-expanded={emojiFor === "MESSAGE"}
                  onClick={(e) => (emojiFor === "MESSAGE" ? closeEmojis() : openEmojis("MESSAGE", e.currentTarget))}
                >
                  <Icon name="smile" />
                </button>
                <input
                  ref={messageInputRef}
                  type="text"
                  className="input ig-dm-input-field"
                  aria-label={`Message ${selectedFriend.name}`}
                  placeholder="Write a message"
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                />
                <button
                  type="submit"
                  className="btn btn-primary ig-send"
                  aria-label="Send"
                  disabled={!messageInput.trim() && !selectedMovieToShare}
                >
                  <span>Send</span>
                  <Icon name="send" />
                </button>
              </form>
            </>
          )}

          {activeTab === "DISCOVER" && (
            <div className="ig-discover">
              <header className="ig-chat-header">
                <button
                  type="button"
                  className="btn btn-icon ig-back"
                  aria-label="Back to conversations"
                  onClick={() => {
                    setSelectedFriend(null);
                    setActiveTab("CHAT");
                  }}
                >
                  <Icon name="back" />
                </button>
                <h2>Find people</h2>
              </header>
              {usersError ? (
                <LoadError message={usersError} onRetry={fetchAllUsers} />
              ) : allUsers.length === 0 ? (
                <p className="ig-empty">Nobody else has joined yet.</p>
              ) : (
                <ul className="ig-people">
                  {allUsers.map((person) => {
                    const isFollowed = friends.some((f) => f.userId === person.userId);
                    return (
                      <li key={person.userId} className="ig-user-card">
                        <Avatar name={person.name} picture={person.picture} />
                        <strong>{person.name}</strong>
                        <button
                          type="button"
                          className={`btn btn-sm ${isFollowed ? "" : "btn-primary"}`}
                          onClick={() => handleToggleFollow(person)}
                        >
                          {isFollowed ? "Following" : "Follow"}
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => openChat(person)}>
                          Message
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>

      {inspectMovie && (
        <MovieDetailModal
          movie={inspectMovie}
          onClose={() => setInspectMovie(null)}
          userId={normalizedUserId}
          onWatchlistAdded={() => showToast(`Saved "${displayTitle(inspectMovie.title)}" to your Watchlist!`)}
        />
      )}
    </main>
  );
}
