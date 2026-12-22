import React, { useEffect, useRef, useState } from "react";
import { extractApiErrorMessage } from "../../services/apiConfig";
import { removePicture, saveAvatar, savePhoto } from "../../services/authService";
import { canvasToPhoto, drawCrop, moveCrop, readPhoto } from "../../services/pictureCrop";
import { Picture } from "../Common/Avatar";
import AvatarArt, { AVATARS } from "../Common/avatarArt";
import Dialog from "../Common/Dialog";

const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

function Cropper({ photo, crop, onCrop, canvasRef }) {
  const drag = useRef(null);

  useEffect(() => drawCrop(canvasRef.current, photo, crop), [photo, crop]);

  const move = (right, down) => onCrop((now) => moveCrop(now, right, down));
  return (
    <div className="picture-crop">
      <div className="picture-frame">
        <canvas
          ref={canvasRef}
          tabIndex={0}
          role="img"
          aria-label="Your photo. Drag it, or use the arrow keys, to choose the part to show."
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = [e.clientX, e.clientY];
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            const width = e.currentTarget.clientWidth;
            move((e.clientX - drag.current[0]) / width, (e.clientY - drag.current[1]) / width);
            drag.current = [e.clientX, e.clientY];
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onKeyDown={(e) => {
            const direction = ARROWS[e.key];
            if (!direction) return;
            e.preventDefault();
            move(direction[0] * 0.04, direction[1] * 0.04);
          }}
        />
      </div>
      <label className="field">
        Zoom
        <input
          type="range"
          min="1"
          max="4"
          step="0.05"
          value={crop.zoom}
          onChange={(e) => {
            const zoom = Number(e.target.value);
            onCrop((now) => moveCrop({ ...now, zoom }, 0, 0));
          }}
        />
      </label>
    </div>
  );
}

/** Choose a photo, one of our drawings, or the first letter of the name. Nothing changes before "Save". */
export default function PictureDialog({ profile, onProfile, onClose }) {
  const [choice, setChoice] = useState(profile.picture);
  const [photo, setPhoto] = useState(null);
  const [crop, setCrop] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canvasRef = useRef(null);
  const fileRef = useRef(null);

  const openPhoto = async (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // so that the same file can be chosen again
    if (!file) return;
    setError("");
    try {
      const next = await readPhoto(file);
      setPhoto(next);
      setCrop({ width: next.width, height: next.height, zoom: 1, x: 0.5, y: 0.5 });
    } catch (err) {
      setError(err.message);
    }
  };

  const choose = (next) => {
    setPhoto(null);
    setError("");
    setChoice(next);
  };

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      let saved;
      if (photo) saved = await savePhoto(await canvasToPhoto(canvasRef.current));
      else if (choice) saved = await saveAvatar(choice.slice("avatar:".length));
      else saved = await removePicture();
      onProfile(saved);
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, "Your picture could not be saved."));
      setSaving(false);
    }
  };

  return (
    <Dialog labelledBy="picture-title" className="picture-dialog" onClose={onClose}>
      <div className="dialog-body">
        <h2 id="picture-title">Your picture</h2>
        <div className="picture-top">
          {photo ? (
            <Cropper photo={photo} crop={crop} onCrop={setCrop} canvasRef={canvasRef} />
          ) : (
            <div className="film-art profile-card picture-now" data-tone="marigold" data-shape="3" aria-hidden="true">
              <Picture name={profile.name} picture={choice} />
            </div>
          )}
          <div className="picture-actions">
            <p>Other members see it next to your name.</p>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={openPhoto} />
            <button type="button" className="btn" onClick={() => fileRef.current.click()}>
              {photo ? "Choose another photo" : "Upload a photo"}
            </button>
            {(photo || choice) && (
              <button type="button" className="btn" onClick={() => choose(null)}>
                Use my initial
              </button>
            )}
          </div>
        </div>

        <h3 id="avatars-title">Or pick one of ours</h3>
        <div className="picture-avatars" role="group" aria-labelledby="avatars-title">
          {Object.entries(AVATARS).map(([name, [label]]) => (
            <button
              key={name}
              type="button"
              aria-label={label}
              title={label}
              aria-pressed={!photo && choice === `avatar:${name}`}
              onClick={() => choose(`avatar:${name}`)}
            >
              <AvatarArt name={name} />
            </button>
          ))}
        </div>

        {error && (
          <p className="notice notice-error" role="alert">
            {error}
          </p>
        )}
        <div className="button-row picture-save">
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving || (!photo && choice === profile.picture)}
            onClick={save}
          >
            {saving ? "Saving..." : "Save picture"}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </Dialog>
  );
}
