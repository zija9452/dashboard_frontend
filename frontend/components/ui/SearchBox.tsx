'use client';

import React, { useEffect, useRef, useState } from 'react';

// Up to INSTANT_CHARS letters search at once on every key. Longer text waits
// SEARCH_DELAY_MS after the last key press, so typing "royal tape" fast doesn't
// send one request per letter. Enter / Clear always search at once.
export const SEARCH_DELAY_MS = 250;
export const INSTANT_CHARS = 3;

interface SearchBoxProps {
  value: string;
  onChange: (value: string) => void;
  // Back to page 1 on every search change and on Clear, so a search started on
  // page 10 doesn't ask for page 10 of the results. Required so it can't be forgotten.
  resetPage: () => void;
  placeholder?: string;
  id?: string;
  autoFocus?: boolean;
  inputClassName?: string;
  boxClassName?: string; // div around the input and the icon
  // Given: the box is wrapped in a div with this class, followed by a Clear button
  clearWrapperClassName?: string;
  clearLabel?: string;
}

const SearchBox: React.FC<SearchBoxProps> = ({
  value,
  onChange,
  resetPage,
  placeholder,
  id,
  autoFocus,
  inputClassName = 'regal-input w-full pl-10 pr-4 py-2',
  boxClassName = 'relative',
  clearWrapperClassName,
  clearLabel = 'Clear'
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  // What the user is typing; the page gets it (onChange) at once for short text, else after the pause
  const [text, setText] = useState(value);
  const [sentText, setSentText] = useState(value); // last text given to the page

  // The page changed the search itself (e.g. cleared it): show that.
  // Adjusted while rendering (React's recommended way, no effect needed).
  const [pageValue, setPageValue] = useState(value);
  if (value !== pageValue) {
    setPageValue(value);
    if (value !== sentText) {
      setSentText(value);
      setText(value);
    }
  }

  const callbacks = useRef({ onChange, resetPage });
  useEffect(() => {
    callbacks.current = { onChange, resetPage }; // latest page callbacks for the timer
  });

  const send = (next: string) => {
    if (next.trim() !== sentText.trim()) {
      setSentText(next);
      callbacks.current.onChange(next);
    }
    callbacks.current.resetPage();
  };

  // Longer text: search once typing pauses
  useEffect(() => {
    if (text.trim() === sentText.trim()) return;
    const timer = setTimeout(() => send(text), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, sentText]);

  const handleTyping = (next: string) => {
    setText(next);
    if (next.trim().length <= INSTANT_CHARS) send(next); // short text (or emptied box): search at once
  };

  const box = (
    <div className={boxClassName}>
      <input
        ref={inputRef}
        id={id}
        type="text"
        placeholder={placeholder}
        value={text}
        onChange={(e) => handleTyping(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            send(text);
          }
        }}
        className={inputClassName}
        autoFocus={autoFocus}
      />
      <svg
        className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-gray-400"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
      </svg>
    </div>
  );

  if (clearWrapperClassName === undefined) return box;

  return (
    <div className={clearWrapperClassName}>
      {box}
      <button
        className="regal-btn bg-regal-yellow text-regal-black whitespace-nowrap"
        onClick={() => {
          setText('');
          send('');
          inputRef.current?.focus();
        }}
      >
        {clearLabel}
      </button>
    </div>
  );
};

export default SearchBox;
