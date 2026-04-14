// /c:/Users/hafza/Downloads/trial/src/components/chat/EmojiPicker.tsx
import { useMemo, useState } from 'react';
import { Smile, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
}

const QUICK_EMOJIS = ['\u2764\uFE0F', '\uD83D\uDE02', '\uD83D\uDD25', '\uD83D\uDE0D', '\uD83D\uDC4D'];
const EMOJI_STORAGE_KEY = 'chat_recent_emojis';

const EMOJI_CATALOG = [
  '\uD83D\uDE00', '\uD83D\uDE01', '\uD83D\uDE02', '\uD83E\uDD23', '\uD83D\uDE0A', '\uD83D\uDE0D', '\uD83D\uDE18', '\uD83E\uDD70', '\uD83D\uDE0E', '\uD83D\uDE2D',
  '\uD83D\uDE21', '\uD83D\uDE34', '\uD83E\uDD14', '\uD83D\uDE4C', '\uD83D\uDC4F', '\uD83D\uDC4D', '\uD83D\uDC4E', '\uD83D\uDE4F', '\uD83D\uDCAF', '\uD83D\uDD25',
  '\u2728', '\uD83C\uDF89', '\u2764\uFE0F', '\uD83D\uDC95', '\uD83D\uDC94', '\uD83D\uDC96', '\uD83D\uDCAB', '\uD83C\uDF19', '\u2B50', '\uD83C\uDF40',
];

const safeReadRecent = () => {
  try {
    const raw = localStorage.getItem(EMOJI_STORAGE_KEY);
    if (!raw) return [] as string[];
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed.slice(0, 10) : [];
  } catch {
    return [] as string[];
  }
};

const EmojiPicker = ({ onSelect, open, onOpenChange, disabled = false }: EmojiPickerProps) => {
  const [search, setSearch] = useState('');
  const [recent, setRecent] = useState<string[]>(safeReadRecent);

  const filtered = useMemo(() => {
    if (!search.trim()) {
      return EMOJI_CATALOG;
    }

    return EMOJI_CATALOG.filter((emoji) => emoji.includes(search.trim()));
  }, [search]);

  const selectEmoji = (emoji: string) => {
    const nextRecent = [emoji, ...recent.filter((item) => item !== emoji)].slice(0, 10);
    setRecent(nextRecent);
    localStorage.setItem(EMOJI_STORAGE_KEY, JSON.stringify(nextRecent));
    onSelect(emoji);
    onOpenChange(false);
  };

  return (
    <Popover open={disabled ? false : open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="h-10 w-10 rounded-full" aria-label="Open emoji picker" disabled={disabled}>
          <Smile className="h-5 w-5" />
        </Button>
      </PopoverTrigger>

      <PopoverContent side="top" align="start" className="w-[18.5rem] p-0 sm:w-80">
        <div className="border-b p-3">
          <div className="flex items-center gap-2">
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search emoji"
              className="h-8 text-sm"
            />
            {!!search && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={() => setSearch('')}
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>

        <div className="border-b px-3 py-2">
          <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Quick</p>
          <div className="flex items-center gap-1">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => selectEmoji(emoji)}
                className="h-8 w-8 rounded-md text-lg transition-colors hover:bg-accent"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>

        {!!recent.length && (
          <div className="border-b px-3 py-2">
            <p className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Recent</p>
            <div className="flex flex-wrap gap-1">
              {recent.map((emoji) => (
                <button
                  key={`recent-${emoji}`}
                  type="button"
                  onClick={() => selectEmoji(emoji)}
                  className="h-8 w-8 rounded-md text-lg transition-colors hover:bg-accent"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="grid max-h-60 grid-cols-7 gap-1 overflow-y-auto p-3">
          {filtered.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => selectEmoji(emoji)}
              className="h-9 w-9 rounded-md text-xl transition-transform hover:scale-110 hover:bg-accent active:scale-95"
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
};

export default EmojiPicker;
