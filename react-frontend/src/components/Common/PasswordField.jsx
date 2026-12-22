import React, { useState } from "react";
import Icon from "./Icon";

/** A password input that can show what was typed. A new password also lists Django's rules. */
export default function PasswordField({ id, label = "Password", value, onChange, isNew = false, placeholder }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-with-button">
        <input
          id={id}
          type={visible ? "text" : "password"}
          className="input"
          autoComplete={isNew ? "new-password" : "current-password"}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={isNew ? `${id}-rules` : undefined}
          required
        />
        <button
          type="button"
          className="btn btn-icon"
          aria-label={visible ? "Hide password" : "Show password"}
          onClick={() => setVisible(!visible)}
        >
          <Icon name={visible ? "eyeOff" : "eye"} />
        </button>
      </div>
      {isNew && (
        <small id={`${id}-rules`} className="muted">
          At least 8 characters. Not only numbers, not a common password, and not like your name or email.
        </small>
      )}
    </div>
  );
}
