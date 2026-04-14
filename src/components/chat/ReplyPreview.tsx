// /c:/Users/hafza/Downloads/trial/src/components/chat/ReplyPreview.tsx
import { Reply, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ReplyMessage {
  id: string;
  content: string;
  sender_id: string;
}

interface ReplyPreviewProps {
  message: ReplyMessage;
  otherUserAlias?: string;
  isMe: boolean;
  onDismiss: () => void;
}

const ReplyPreview = ({ message, otherUserAlias, isMe, onDismiss }: ReplyPreviewProps) => {
  const senderLabel = isMe ? 'You' : otherUserAlias || 'Them';

  return (
    <div className="mx-auto w-full max-w-2xl border-t border-border/60 bg-card/95 px-3 py-2 animate-in fade-in slide-in-from-bottom-2 duration-200">
      <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-background/70 px-2.5 py-2">
        <Reply className="h-4 w-4 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-foreground">Replying to {senderLabel}</p>
          <p className="truncate text-xs text-muted-foreground">{message.content}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={onDismiss}>
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
};

export default ReplyPreview;
