import React, { useEffect, useSyncExternalStore } from "react";
import { wakeServer } from "../../services/apiConfig";
import { isNoticeVisible, onNoticeChange } from "../../services/serverWake";

/** Explains a slow start on free hosting. Shows nothing when the server answers quickly. */
export default function ServerWakeNotice() {
  const visible = useSyncExternalStore(onNoticeChange, isNoticeVisible, () => false);
  useEffect(() => {
    wakeServer();
  }, []);
  return (
    <div role="status" className={visible ? "server-wake-notice" : undefined}>
      {visible && "The server is waking up. This free site sleeps when nobody uses it, so the first load can take a minute or two."}
    </div>
  );
}
