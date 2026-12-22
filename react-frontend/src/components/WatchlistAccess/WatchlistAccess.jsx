import React, { useState } from "react";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { getWatchlistViewers, stopSharingWatchlist } from "../../services/watchlistService";
import Avatar from "../Common/Avatar";
import Icon from "../Common/Icon";
import LoadError from "../Common/LoadError";

/** Shows the owner who can see their watchlist, and lets them stop sharing it with someone. */
export default function WatchlistAccess() {
  const [open, setOpen] = useState(false);
  const [viewers, setViewers] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");

  const load = async () => {
    setLoadError("");
    try {
      setViewers(await getWatchlistViewers());
    } catch (err) {
      setLoadError(extractApiErrorMessage(err, "The list of people could not be loaded."));
    }
  };

  const toggle = () => {
    setNotice("");
    if (!open) load();
    setOpen(!open);
  };

  const stopSharing = async (viewer) => {
    try {
      const { stillHasAccess } = await stopSharingWatchlist(viewer.userId);
      setNotice(
        stillHasAccess
          ? `You stopped sharing with ${viewer.name}, but ${viewer.name} follows you and can still see your watchlist.`
          : `You stopped sharing with ${viewer.name}. They can no longer see your watchlist.`
      );
      await load();
    } catch (err) {
      setNotice(extractApiErrorMessage(err, "Sharing could not be stopped. Please try again."));
    }
  };

  return (
    <section className="watchlist-access">
      <button type="button" className="btn" aria-expanded={open} onClick={toggle}>
        <Icon name="eye" /> Who can see my watchlist?
      </button>
      {open && (
        <div className="watchlist-access-panel">
          <p>
            Your followers and the people you share it with in a chat can see your watchlist, but never your private
            notes. Site admins can see it too.
          </p>
          <p role="status" className="accent">{notice}</p>
          {loadError ? (
            <LoadError message={loadError} onRetry={load} />
          ) : !viewers ? (
            <p>Loading...</p>
          ) : viewers.length === 0 ? (
            <p>Nobody follows you, and you are not sharing it with anyone.</p>
          ) : (
            <ul>
              {viewers.map((viewer) => (
                <li key={viewer.userId}>
                  <Avatar name={viewer.name} picture={viewer.picture} small />
                  <span>
                    <strong>{viewer.name}</strong>{" "}
                    {[viewer.shared && "shared in chat", viewer.follows && "follows you"].filter(Boolean).join(", ")}
                  </span>
                  {viewer.shared && (
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => stopSharing(viewer)}>
                      Stop sharing
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
