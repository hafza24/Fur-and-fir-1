import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Reply, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import SeenIndicator from '@/components/chat/SeenIndicator';
import { useSwipeGesture } from '@/hooks/useSwipeGesture';

interface Message {
  id: string;
  chat_id: string;
  sender_id: string;
  content: string;
  image_url: string | null;
  created_at: string;
  reply_to: string | null;
}

interface MessageBubbleProps {
  message: Message;
  replyMessage: Message | null;
  isMe: boolean;
  isSeen: boolean;
  isAdmin: boolean;
  isScene?: boolean;
  isHighlighted?: boolean;
  currentUserId?: string;
  otherUserAlias?: string;
  canInteract: boolean;
  onReply: (message: Message) => void;
  onDeleteMessage: (message: Message) => void;
  onJumpToMessage: (messageId: string) => void;
}

const MessageBubble = memo(({
  message,
  replyMessage,
  isMe,
  isSeen,
  isAdmin,
  isScene = false,
  isHighlighted = false,
  currentUserId,
  otherUserAlias,
  canInteract,
  onReply,
  onDeleteMessage,
  onJumpToMessage,
}: MessageBubbleProps) => {
  const lastTapRef = useRef(0);
  const tapStartRef = useRef({ x: 0, y: 0 });
  const [showDeleteButton, setShowDeleteButton] = useState(false);
  const replyRevealTimeoutRef = useRef<number | null>(null);
  const [showReplyButton, setShowReplyButton] = useState(false);

  const swipeDirection = isMe ? 'left' : 'right';
  const swipe = useSwipeGesture({
    enabled: isAdmin,
    direction: swipeDirection,
    maxSwipe: 58,
    openThreshold: 34,
  });

  const handleReply = useCallback(() => {
    if (!canInteract) return;
    onReply(message);
  }, [canInteract, message, onReply]);

  useEffect(() => {
    return () => {
      if (replyRevealTimeoutRef.current) {
        window.clearTimeout(replyRevealTimeoutRef.current);
      }
    };
  }, []);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    setShowReplyButton(false);
    if (swipe.isOpen) {
      swipe.close();
      setShowDeleteButton(false);
      return;
    }
    const now = Date.now();
    if (now - lastTapRef.current <= 280) {
      handleReply();
    } else if (canInteract) {
      setShowReplyButton(true);
      if (replyRevealTimeoutRef.current) {
        window.clearTimeout(replyRevealTimeoutRef.current);
      }
      replyRevealTimeoutRef.current = window.setTimeout(() => {
        setShowReplyButton(false);
      }, 1800);
    }
    lastTapRef.current = now;
    tapStartRef.current = { x: event.clientX, y: event.clientY };
    swipe.handlers.onPointerDown(event);
  }, [canInteract, handleReply, swipe]);

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    swipe.handlers.onPointerMove(event);
  }, [swipe.handlers]);

  const handlePointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const deltaX = event.clientX - tapStartRef.current.x;
    const movedX = Math.abs(event.clientX - tapStartRef.current.x);
    const movedY = Math.abs(event.clientY - tapStartRef.current.y);

    swipe.handlers.onPointerUp(event);
    const crossedThreshold = swipeDirection === 'left' ? deltaX <= -34 : deltaX >= 34;
    setShowDeleteButton(isAdmin && crossedThreshold);

    if (movedX > 8 || movedY > 8) {
      return;
    }

    const now = Date.now();
    if (now - lastTapRef.current <= 280) {
      handleReply();
    }
    lastTapRef.current = now;
  }, [handleReply, isAdmin, swipe.handlers, swipeDirection]);

  const handlePointerCancel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    swipe.handlers.onPointerCancel(event);
  }, [swipe.handlers]);

  const handleDeleteClick = useCallback(() => {
    onDeleteMessage(message);
    swipe.close();
    setShowDeleteButton(false);
  }, [message, onDeleteMessage, swipe]);

  const repliedSenderLabel = replyMessage
    ? replyMessage.sender_id === currentUserId
      ? 'You'
      : otherUserAlias || 'Them'
    : '';

  return (
    <div id={`message-${message.id}`} className={`relative flex ${isMe ? 'justify-end' : 'justify-start'} px-1`}>
      {isAdmin && (
        <div
          className={`pointer-events-none absolute inset-y-0 flex w-12 items-center justify-center rounded-2xl ${
            swipeDirection === 'left' ? 'right-1' : 'left-1'
          }`}
        >
          <div className="absolute inset-0 rounded-2xl bg-destructive/90" />
          <Button
            type="button"
            size="icon"
            variant="destructive"
            onClick={handleDeleteClick}
            className="pointer-events-auto relative z-10 h-7 w-7 rounded-full shadow-sm"
            aria-label="Delete message"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        style={isAdmin ? swipe.style : undefined}
        className={`relative max-w-[88%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 shadow-sm transition-colors ${
          isMe
            ? 'bg-primary text-primary-foreground rounded-br-md'
            : 'bg-muted text-foreground rounded-bl-md'
        } ${isScene ? 'border border-border/50 italic' : ''} ${isHighlighted ? 'ring-2 ring-primary/40' : ''}`}
      >
        <button
          type="button"
          onClick={handleReply}
          disabled={!canInteract || !showReplyButton}
          className={`absolute -top-2 ${isMe ? '-left-2' : '-right-2'} inline-flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background/95 text-muted-foreground shadow-sm transition-opacity ${
            canInteract && showReplyButton ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
          aria-label="Reply"
        >
          <Reply className="h-3.5 w-3.5" />
        </button>

        {replyMessage && (
          <button
            type="button"
            onClick={() => onJumpToMessage(replyMessage.id)}
            className={`mb-1.5 w-full rounded-lg border-l-2 px-2 py-1 text-left text-xs transition-colors ${
              isMe
                ? 'border-primary-foreground/50 bg-primary-foreground/10 text-primary-foreground/85 hover:bg-primary-foreground/15'
                : 'border-primary/40 bg-background/60 text-muted-foreground hover:bg-background/80'
            }`}
          >
            <span className="block font-medium">{repliedSenderLabel}</span>
            <span className="block truncate">{replyMessage.content}</span>
          </button>
        )}

        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed">{message.content}</p>

        <div className={`mt-1 flex items-center justify-end gap-0.5 ${isMe ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>
          <span className="text-[10px]">
            {new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
          {isMe && <SeenIndicator isSeen={isSeen} />}
        </div>
      </div>
    </div>
  );
});

MessageBubble.displayName = 'MessageBubble';

export default MessageBubble;
