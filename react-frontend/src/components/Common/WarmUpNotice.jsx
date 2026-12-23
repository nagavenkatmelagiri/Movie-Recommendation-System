import React from "react";

/** Always in the page, so that screen readers announce the text once when it appears. */
export default function WarmUpNotice({ visible }) {
  return (
    <div role="status">
      {visible && <p className="notice">Waking up the recommendations. This can take a minute or two.</p>}
    </div>
  );
}
