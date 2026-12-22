import React, { useState } from "react";
import { API_BASE_URL } from "../../services/apiConfig";
import AvatarArt, { AVATARS } from "./avatarArt";

/** The photo, drawing or first letter of someone. Decorative, because the name is always next to it. */
export function Picture({ name, picture }) {
  const [failed, setFailed] = useState("");
  const drawing = picture?.startsWith("avatar:") && picture.slice(7);
  if (drawing && Object.hasOwn(AVATARS, drawing)) return <AvatarArt name={drawing} />;
  if (picture?.startsWith("/") && failed !== picture) {
    return <img src={API_BASE_URL + picture} alt="" draggable="false" onError={() => setFailed(picture)} />;
  }
  return Array.from(name || "?")[0].toUpperCase();
}

export default function Avatar({ name, picture, small = false }) {
  return (
    <span className={`avatar ${small ? "avatar-small" : ""}`} aria-hidden="true">
      <Picture name={name} picture={picture} />
    </span>
  );
}
