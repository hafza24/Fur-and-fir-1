import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sun, Moon, Check, X, Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

interface ModeSwitchRequest {
  id: string;
  chat_id: string;
  sender_id: string;
  target_mode: string;
  status: string;
}

interface ChatModeSwitchProps {
  chatId: string;
  chatMode: 'light' | 'dark';
  currentUserId: string;
  onModeChanged: (newMode: 'light' | 'dark') => void;
}

const ChatModeSwitch = ({ chatId, chatMode, currentUserId, onModeChanged }: ChatModeSwitchProps) => {
  const navigate = useNavigate();
  const [request, setRequest] = useState<ModeSwitchRequest | null>(null);
  const [sending, setSending] = useState(false);
  const [lightBlocked, setLightBlocked] = useState(false);
  const [darkBlocked, setDarkBlocked] = useState(false);

  useEffect(() => {
    const loadRestrictions = async () => {
      const { data } = await supabase
        .from('profiles')
        .select('light_mode_blocked, dark_mode_blocked')
        .eq('user_id', currentUserId)
        .single();
      if (data) {
        setLightBlocked((data as any).light_mode_blocked ?? false);
        setDarkBlocked((data as any).dark_mode_blocked ?? false);
      }
    };
    loadRestrictions();
  }, [currentUserId]);

  useEffect(() => {
    const loadRequest = async () => {
      const { data } = await supabase
        .from('mode_switch_requests')
        .select('*')
        .eq('chat_id', chatId)
        .eq('status', 'pending')
        .limit(1);
      if (data && data.length > 0) {
        setRequest(data[0] as ModeSwitchRequest);
      } else {
        setRequest(null);
      }
    };
    loadRequest();

    const channel = supabase
      .channel(`mode-switch-${chatId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'mode_switch_requests',
        filter: `chat_id=eq.${chatId}`,
      }, (payload) => {
        if (payload.eventType === 'INSERT') {
          const inserted = payload.new as ModeSwitchRequest;
          setRequest(inserted);
          if (inserted.sender_id !== currentUserId) {
            toast.info('New mode switch request received.');
          }
        } else if (payload.eventType === 'UPDATE') {
          const updated = payload.new as ModeSwitchRequest;
          if (updated.status !== 'pending') {
            setRequest(null);
            if (updated.status === 'accepted') {
              toast.success(`Chat switched to ${updated.target_mode} mode!`);
              onModeChanged(updated.target_mode as 'light' | 'dark');
            } else if (updated.status === 'declined' && updated.sender_id === currentUserId) {
              toast.info('Mode switch request declined.');
            } else if (updated.status === 'cancelled') {
              toast.info(updated.sender_id === currentUserId ? 'Mode switch request cancelled.' : 'Mode switch request was cancelled.');
            }
          } else {
            setRequest(updated);
          }
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [chatId, currentUserId, onModeChanged]);

  const switchToDark = async () => {
    if (darkBlocked) {
      navigate('/subscription');
      return;
    }
    // Light → Dark requires consent
    setSending(true);
    const { error } = await supabase.from('mode_switch_requests').insert({
      chat_id: chatId,
      sender_id: currentUserId,
      target_mode: 'dark',
    } as any);
    setSending(false);
    if (error) {
      toast.error('Failed to send request');
    } else {
      toast.success('Dark mode request sent!');
    }
  };

  const cancelOwnRequest = async () => {
    if (!request || request.sender_id !== currentUserId) return;
    setSending(true);
    const { error } = await supabase
      .from('mode_switch_requests')
      .update({ status: 'cancelled' })
      .eq('id', request.id)
      .eq('status', 'pending');
    setSending(false);
    if (error) {
      toast.error('Failed to cancel request');
      return;
    }
    setRequest(null);
    toast.success('Mode switch request cancelled.');
  };

  const switchToLight = async () => {
    if (lightBlocked) {
      toast.error('Your access to Light mode has been restricted by an admin.');
      return;
    }
    // Dark → Light is instant, no consent needed
    setSending(true);
    const { error } = await supabase
      .from('chats')
      .update({ mode: 'light' } as any)
      .eq('id', chatId);
    setSending(false);
    if (error) {
      toast.error('Failed to switch mode');
    } else {
      toast.success('Switched to light mode!');
      onModeChanged('light');
    }
  };

  const respondToRequest = async (accept: boolean) => {
    if (!request) return;
    setSending(true);

    if (accept) {
      await supabase
        .from('chats')
        .update({ mode: request.target_mode as any })
        .eq('id', chatId);
    }

    await supabase
      .from('mode_switch_requests')
      .update({ status: accept ? 'accepted' : 'declined' })
      .eq('id', request.id);

    setSending(false);
    setRequest(null);
    if (accept) {
      onModeChanged(request.target_mode as 'light' | 'dark');
    }
    toast.success(accept ? `Switched to ${request.target_mode} mode!` : 'Request declined.');
  };

  // Incoming request from other user
  if (request && request.sender_id !== currentUserId) {
    return (
      <div className="flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-accent/30 px-2">
        <Bell className="h-3 w-3 text-primary" />
        <Moon className="h-3 w-3 text-primary" />
        <span className="text-[11px] font-medium text-foreground">Go dark?</span>
        <Button
          size="icon"
          variant="default"
          className="h-5 w-5 rounded-full"
          disabled={sending}
          onClick={() => respondToRequest(true)}
        >
          <Check className="h-2.5 w-2.5" />
        </Button>
        <Button
          size="icon"
          variant="outline"
          className="h-5 w-5 rounded-full"
          disabled={sending}
          onClick={() => respondToRequest(false)}
        >
          <X className="h-2.5 w-2.5" />
        </Button>
      </div>
    );
  }

  // Pending request sent by current user
  if (request && request.sender_id === currentUserId) {
    return (
      <div className="flex h-7 items-center gap-1 rounded-full bg-muted/60 px-2 text-[11px] text-muted-foreground">
        <Moon className="h-3 w-3 animate-pulse text-primary" />
        <span className="whitespace-nowrap">Request sent</span>
        <Button
          size="icon"
          variant="ghost"
          className="h-5 w-5 rounded-full text-muted-foreground hover:text-destructive"
          disabled={sending}
          onClick={cancelOwnRequest}
          title="Cancel mode switch request"
        >
          <X className="h-2.5 w-2.5" />
        </Button>
      </div>
    );
  }

  // Toggle button
  if (chatMode === 'light') {
    return (
      <button
        onClick={switchToDark}
        disabled={sending}
        className="flex h-7 items-center gap-1 whitespace-nowrap rounded-full bg-muted/50 px-2 text-[11px] text-muted-foreground transition-colors hover:bg-accent/30 cursor-pointer"
        title="Request to switch to dark mode (requires consent)"
      >
        <Sun className="h-3 w-3 text-amber-500" />
        <span>Light</span>
        <Moon className="h-3 w-3 opacity-40" />
      </button>
    );
  }

  return (
    <button
      onClick={switchToLight}
      disabled={sending}
      className="flex h-7 items-center gap-1 whitespace-nowrap rounded-full bg-muted/50 px-2 text-[11px] text-muted-foreground transition-colors hover:bg-accent/30 cursor-pointer"
      title="Switch to light mode (instant)"
    >
      <Moon className="h-3 w-3 text-indigo-400" />
      <span>Dark</span>
      <Sun className="h-3 w-3 opacity-40" />
    </button>
  );
};

export default ChatModeSwitch;
