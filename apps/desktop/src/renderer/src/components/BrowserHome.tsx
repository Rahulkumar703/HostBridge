import { useState, type FormEvent } from 'react';
import { REFUSED_ADDRESS, useOpenAddress } from '../hooks/useOpenAddress';
import { ChatGptMark, ClaudeMark, SearchIcon, YouTubeMark } from './Icons';

const FAVOURITES = [
  { name: 'ChatGPT', url: 'https://chatgpt.com/', Mark: ChatGptMark },
  { name: 'YouTube', url: 'https://www.youtube.com/', Mark: YouTubeMark },
  { name: 'Claude', url: 'https://claude.ai/', Mark: ClaudeMark },
];

const LABEL = 'Search or type a web address';

/** The browser's own home page (ADR-0033), drawn in the box while the website is hidden. */
export function BrowserHome({ navigate }: { navigate(address: string): Promise<boolean> }) {
  const [text, setText] = useState('');
  const { refused, open, clear } = useOpenAddress(navigate);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim()) void open(text.trim());
  }

  return (
    <div data-testid="browser-home" className="absolute inset-0 flex overflow-auto p-3">
      <div className="m-auto grid w-full max-w-xl justify-items-center gap-4 short:gap-3">
        <form onSubmit={submit} className="relative w-full">
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-4 grid place-items-center text-muted [&_svg]:size-5"
          >
            <SearchIcon />
          </span>
          <input
            type="text"
            autoFocus
            aria-label={LABEL}
            placeholder={LABEL}
            spellCheck={false}
            autoComplete="off"
            maxLength={2048}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              clear();
            }}
            className="field-glass w-full !rounded-full !py-3 !pr-5 !pl-12 text-base short:!py-2"
          />
        </form>
        {refused && (
          <p role="alert" className="alert-glass px-3 py-1 text-xs">
            {REFUSED_ADDRESS}
          </p>
        )}
        <ul aria-label="Favourites" className="flex flex-wrap justify-center gap-3">
          {FAVOURITES.map(({ name, url, Mark }) => (
            <li key={name}>
              <button
                type="button"
                onClick={() => void open(url)}
                className="row-glass grid w-24 justify-items-center gap-1.5 rounded-card px-2 py-3 text-sm font-medium short:py-2"
              >
                <Mark />
                {name}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
