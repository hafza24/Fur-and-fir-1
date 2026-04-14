import React, { useEffect, useState } from 'react';
import { Bell, Check, Clock, StopCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface TimerStopRequest {
  id: string;
  chat_id: string;
  sender_id: string;
  status: 'requested' | 'receiver_accepted' | 'confirmed_by_sender' | 'declined' | 'pending' | 'cancelled';
}

interface ChatTimerProps {
  chatId: string;
  expiresAt: string | null;
  timerStopped: boolean;
  currentUserId: string;
}

const ChatTimer = ({ chatId, expiresAt, timerStopped, currentUserId }: ChatTimerProps) => {
  const [timeLeft, setTimeLeft] = useState('');
  const [expired, setExpired] = useState(false);
  const [stopRequest, setStopRequest] = useState<TimerStopRequest | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const loadStopRequest = async () => {
      const { data } = await supabase
        .from('timer_stop_requests')
        .select('*')
        .eq('chat_id', chatId)
        .in('status', ['requested', 'receiver_accepted'])
        .order('created_at', { ascending: false })
        .limit(1);

      if (data && data.length > 0) {
        setStopRequest(data[0] as TimerStopRequest);
      } else {
        setStopRequest(null);
      }
    };

    void loadStopRequest();

    const channel = supabase
      .channel(`timer-${chatId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'timer_stop_requests',
          filter: `chat_id=eq.${chatId}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const inserted = payload.new as TimerStopRequest;
            setStopRequest(inserted);
            if (inserted.sender_id !== currentUserId) {
              toast.info('New timer-stop request received.');
            }
            return;
          }

          if (payload.eventType !== 'UPDATE') return;

          const updated = payload.new as TimerStopRequest;

          if (updated.status === 'requested' || updated.status === 'receiver_accepted') {
            setStopRequest(updated);
          } else {
            setStopRequest(null);
          }

          if (updated.status === 'receiver_accepted' && updated.sender_id === currentUserId) {
            toast.info('They accepted your request. Confirm to stop the timer.');
          } else if (updated.status === 'confirmed_by_sender') {
            toast.success('Timer stopped mutually.');
          } else if (updated.status === 'declined') {
            toast.info('Request declined.');
          } else if (updated.status === 'cancelled') {
            toast.info(updated.sender_id === currentUserId ? 'Timer stop request cancelled.' : 'Timer stop request was cancelled.');
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [chatId, currentUserId]);

  useEffect(() => {
    if (timerStopped || !expiresAt) {
      setTimeLeft('');
      return;
    }

    const update = () => {
      const now = Date.now();
      const end = new Date(expiresAt).getTime();
      const diff = end - now;

      if (diff <= 0) {
        setExpired(true);
        setTimeLeft('Expired');
        return;
      }

      const hours = Math.floor(diff / (1000 * 60 * 60));
      const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const secs = Math.floor((diff % (1000 * 60)) / 1000);
      setTimeLeft(
        `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`,
      );
    };

    update();
    const interval = setInterval(update, 1000);

    return () => clearInterval(interval);
  }, [expiresAt, timerStopped]);

  const sendStopRequest = async () => {
    setSending(true);
    const { error } = await supabase.from('timer_stop_requests').insert({
      chat_id: chatId,
      sender_id: currentUserId,
      status: 'requested',
    } as never);
    setSending(false);

    if (error) {
      toast.error('Failed to send request');
      return;
    }

    toast.success('Stop request sent. Waiting for reply.');
  };

  const respondToStopRequest = async (accept: boolean) => {
    if (!stopRequest) return;

    setSending(true);
    const { error } = await supabase
      .from('timer_stop_requests')
      .update({ status: accept ? 'receiver_accepted' : 'declined' })
      .eq('id', stopRequest.id);
    setSending(false);

    if (error) {
      toast.error('Failed to update request');
      return;
    }

    if (accept) {
      toast.success('Accepted. Waiting for sender confirmation.');
    } else {
      toast.info('Request declined.');
    }
  };

  const cancelStopRequest = async () => {
    if (!stopRequest || stopRequest.sender_id !== currentUserId) return;

    setSending(true);
    const { error } = await supabase
      .from('timer_stop_requests')
      .update({ status: 'cancelled' })
      .eq('id', stopRequest.id)
      .in('status', ['requested', 'receiver_accepted']);
    setSending(false);

    if (error) {
      toast.error('Failed to cancel request');
      return;
    }

    setStopRequest(null);
    toast.success('Timer stop request cancelled.');
  };

  const confirmMutualStop = async () => {
    if (!stopRequest || stopRequest.sender_id !== currentUserId || stopRequest.status !== 'receiver_accepted') return;

    setSending(true);

    const { error: reqError } = await supabase
      .from('timer_stop_requests')
      .update({ status: 'confirmed_by_sender' })
      .eq('id', stopRequest.id);

    if (reqError) {
      setSending(false);
      toast.error('Failed to confirm stop request');
      return;
    }

    const { error: chatError } = await supabase
      .from('chats')
      .update({ timer_stopped: true } as never)
      .eq('id', chatId);

    setSending(false);

    if (chatError) {
      toast.error('Failed to stop timer');
      return;
    }

    setStopRequest(null);
    toast.success('Timer stopped. Chat is now permanent.');
  };

  if (timerStopped) {
    return (
      <div className="flex h-7 items-center gap-1 whitespace-nowrap rounded-full bg-muted/50 px-2 text-[11px] text-muted-foreground">
        <Check className="h-3 w-3 text-primary" />
        <span>Permanent</span>
      </div>
    );
  }

  if (expired) {
    return (
      <div className="flex h-7 items-center gap-1 whitespace-nowrap rounded-full bg-destructive/10 px-2 text-[11px] text-destructive">
        <Clock className="h-3 w-3" />
        <span>Expired</span>
      </div>
    );
  }

  if (stopRequest && stopRequest.sender_id === currentUserId && stopRequest.status === 'receiver_accepted') {
    return (
      <div className="flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-300/50 bg-emerald-500/15 px-2">
        <Check className="h-3 w-3 text-emerald-500" />
        <span className="text-[11px] font-medium text-foreground">Confirm stop?</span>
        <Button
          size="icon"
          variant="default"
          className="h-5 w-5 rounded-full bg-emerald-500 hover:bg-emerald-600"
          disabled={sending}
          onClick={confirmMutualStop}
        >
          <Check className="h-2.5 w-2.5" />
        </Button>
        <Button
          size="icon"
          variant="outline"
          className="h-5 w-5 rounded-full"
          disabled={sending}
          onClick={cancelStopRequest}
        >
          <X className="h-2.5 w-2.5" />
        </Button>
      </div>
    );
  }

  if (stopRequest && stopRequest.sender_id !== currentUserId && stopRequest.status === 'requested') {
    return (
      <div className="flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-border bg-accent/30 px-2">
        <Bell className="h-3 w-3 text-primary" />
        <StopCircle className="h-3 w-3 text-primary" />
        <span className="text-[11px] font-medium text-foreground">Stop timer?</span>
        <Button
          size="icon"
          variant="default"
          className="h-5 w-5 rounded-full"
          disabled={sending}
          onClick={() => respondToStopRequest(true)}
        >
          <Check className="h-2.5 w-2.5" />
        </Button>
        <Button
          size="icon"
          variant="outline"
          className="h-5 w-5 rounded-full"
          disabled={sending}
          onClick={() => respondToStopRequest(false)}
        >
          <X className="h-2.5 w-2.5" />
        </Button>
      </div>
    );
  }

  if (stopRequest && stopRequest.sender_id === currentUserId && stopRequest.status === 'requested') {
    return (
      <div className="flex h-7 items-center gap-1 whitespace-nowrap rounded-full border border-primary/20 bg-primary/10 px-2 text-[11px] font-medium text-primary">
        <Clock className="h-3 w-3 animate-pulse" />
        <span>{timeLeft}</span>
        <span className="text-primary/80">Waiting</span>
        <Button
          size="icon"
          variant="ghost"
          className="h-5 w-5 rounded-full text-primary/80 hover:text-destructive"
          disabled={sending}
          onClick={cancelStopRequest}
          title="Cancel timer stop request"
        >
          <X className="h-2.5 w-2.5" />
        </Button>
      </div>
    );
  }

  return (
    <button
      onClick={sendStopRequest}
      disabled={sending}
      className="flex h-7 items-center gap-1 whitespace-nowrap rounded-full bg-muted/50 px-2 text-[11px] text-muted-foreground transition-colors hover:bg-accent/30 cursor-pointer"
      title="Click to request stopping the timer"
    >
      <Clock className="h-3 w-3" />
      <span>{timeLeft}</span>
      <StopCircle className="h-3 w-3 text-primary opacity-60" />
    </button>
  );
};

export default ChatTimer;