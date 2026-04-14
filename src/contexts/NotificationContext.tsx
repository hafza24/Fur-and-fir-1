import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

export interface NotificationItem {
  id: string;
  type:
    | 'chat_request'
    | 'message'
    | 'mode_request'
    | 'mode_update'
    | 'timer_request'
    | 'timer_update'
    | 'chat_ended'
    | 'expiry_alert'
    | 'subscription_expiring'
    | 'subscription_expired'
    | 'payment_pending';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  meta?: { chatId?: string; requestId?: string; path?: string };
}

interface NotificationContextType {
  soundEnabled: boolean;
  desktopEnabled: boolean;
  setSoundEnabled: (value: boolean) => void;
  setDesktopEnabled: (value: boolean) => void;
  notifications: NotificationItem[];
  unreadNotifCount: number;
  markAllRead: () => void;
  dismissNotification: (id: string) => void;
  refreshNotifications: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

const playSound = () => {
  try {
    const context = new AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.frequency.setValueAtTime(880, context.currentTime);
    gain.gain.setValueAtTime(0.22, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, context.currentTime + 0.2);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.2);
  } catch {
    // no-op
  }
};

const showDesktopNotification = (title: string, body: string, path?: string) => {
  if (typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  if (document.hasFocus()) return;

  try {
    const notification = new Notification(title, {
      body,
      icon: '/favicon.ico',
      tag: `notif-${Date.now()}`,
    });
    if (path) {
      notification.onclick = () => {
        window.focus();
        window.location.assign(path);
      };
    }
  } catch {
    // no-op
  }
};

export const NotificationProvider = ({ children }: { children: ReactNode }) => {
  const { user } = useAuth();
  const [soundEnabled, setSoundEnabledState] = useState(() => {
    const stored = localStorage.getItem('notif_sound');
    return stored !== null ? stored === 'true' : true;
  });
  const [desktopEnabled, setDesktopEnabledState] = useState(() => {
    const stored = localStorage.getItem('notif_desktop');
    return stored !== null ? stored === 'true' : false;
  });
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const joinedChatIdsRef = useRef<Set<string>>(new Set());
  const transientNotificationsRef = useRef<NotificationItem[]>([]);

  const setSoundEnabled = (value: boolean) => {
    setSoundEnabledState(value);
    localStorage.setItem('notif_sound', String(value));
  };

  const setDesktopEnabled = async (value: boolean) => {
    if (value && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
      const result = await Notification.requestPermission();
      if (result !== 'granted') return;
    }
    setDesktopEnabledState(value);
    localStorage.setItem('notif_desktop', String(value));
  };

  const mergeReadState = useCallback((incoming: NotificationItem[]) => {
    setNotifications((previous) => {
      const readIds = new Set(previous.filter((entry) => entry.read).map((entry) => entry.id));
      const dismissedTransientIds = new Set(
        previous
          .filter((entry) => entry.type === 'chat_ended' && entry.read)
          .map((entry) => entry.id),
      );

      const retainedTransient = transientNotificationsRef.current.filter(
        (entry) => !dismissedTransientIds.has(entry.id),
      );

      return [...retainedTransient, ...incoming].map((entry) => ({
        ...entry,
        read: readIds.has(entry.id),
      }));
    });
  }, []);

  const refreshNotifications = useCallback(async () => {
    if (!user) {
      setNotifications([]);
      joinedChatIdsRef.current.clear();
      return;
    }

    const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const items: NotificationItem[] = [];

    const { data: participations } = await supabase
      .from('chat_participants')
      .select('chat_id, last_read_at')
      .eq('user_id', user.id);

    const chatIds = (participations ?? []).map((entry) => entry.chat_id);
    joinedChatIdsRef.current = new Set(chatIds);

    const { data: requests } = await supabase
      .from('chat_requests')
      .select('id, sender_id, created_at, status')
      .eq('receiver_id', user.id)
      .eq('status', 'pending')
      .gte('created_at', cutoff)
      .order('created_at', { ascending: false })
      .limit(20);

    if (requests?.length) {
      const senderIds = requests.map((entry) => entry.sender_id);
      const { data: profiles } = await supabase
        .from('profiles')
        .select('user_id, alias, emoji_avatar')
        .in('user_id', senderIds);

      requests.forEach((request) => {
        const profile = profiles?.find((entry) => entry.user_id === request.sender_id);
        items.push({
          id: `req-${request.id}`,
          type: 'chat_request',
          title: 'New Chat Request',
          message: `${profile?.emoji_avatar || '💬'} ${profile?.alias || 'Someone'} wants to chat`,
          timestamp: request.created_at,
          read: false,
          meta: { requestId: request.id, path: '/dashboard' },
        });
      });
    }

    if (participations?.length) {
      const { data: allParts } = await supabase
        .from('chat_participants')
        .select('chat_id, user_id')
        .in('chat_id', chatIds);

      const otherUserIds = Array.from(new Set((allParts ?? [])
        .filter((entry) => entry.user_id !== user.id)
        .map((entry) => entry.user_id)));

      const { data: otherProfiles } = otherUserIds.length
        ? await supabase.rpc('get_public_profile_by_ids', { user_ids: otherUserIds })
        : { data: [] };

      await Promise.all(
        participations.map(async (entry) => {
          let countQuery = supabase
            .from('messages')
            .select('id', { count: 'exact', head: true })
            .eq('chat_id', entry.chat_id)
            .neq('sender_id', user.id);

          if (entry.last_read_at) {
            countQuery = countQuery.gt('created_at', entry.last_read_at);
          }

          const [{ count }, { data: lastMessage }] = await Promise.all([
            countQuery,
            supabase
              .from('messages')
              .select('content, sender_id, created_at')
              .eq('chat_id', entry.chat_id)
              .neq('sender_id', user.id)
              .order('created_at', { ascending: false })
              .limit(1),
          ]);

          if (!count || count <= 0) return;

          const otherPart = allParts?.find((part) => part.chat_id === entry.chat_id && part.user_id !== user.id);
          const otherProfile = otherProfiles?.find((profile: any) => profile.user_id === otherPart?.user_id);
          const snippet = lastMessage?.[0]?.content?.slice(0, 80) || 'You have unread messages';

          items.push({
            id: `msg-${entry.chat_id}`,
            type: 'message',
            title: `${count} unread message${count > 1 ? 's' : ''}`,
            message: `${otherProfile?.emoji_avatar || '💬'} ${otherProfile?.alias || 'Chat'}: ${snippet}`,
            timestamp: lastMessage?.[0]?.created_at || new Date().toISOString(),
            read: false,
            meta: { chatId: entry.chat_id, path: `/chat/${entry.chat_id}` },
          });
        }),
      );

      const { data: modeEvents } = await supabase
        .from('mode_switch_requests')
        .select('id, chat_id, sender_id, status, target_mode, created_at')
        .in('chat_id', chatIds)
        .gte('created_at', cutoff)
        .order('created_at', { ascending: false })
        .limit(20);

      modeEvents?.forEach((event: any) => {
        const incoming = event.sender_id !== user.id;
        if (event.status === 'pending' && incoming) {
          items.push({
            id: `mode-${event.id}`,
            type: 'mode_request',
            title: 'Mode Switch Request',
            message: `Incoming request to switch to ${event.target_mode} mode`,
            timestamp: event.created_at,
            read: false,
            meta: { chatId: event.chat_id, path: `/chat/${event.chat_id}` },
          });
        } else if (['accepted', 'declined', 'cancelled'].includes(event.status) && !incoming) {
          items.push({
            id: `mode-update-${event.id}`,
            type: 'mode_update',
            title: 'Mode Request Update',
            message: `Your mode request was ${event.status}`,
            timestamp: event.created_at,
            read: false,
            meta: { chatId: event.chat_id, path: `/chat/${event.chat_id}` },
          });
        }
      });

      const { data: timerEvents } = await supabase
        .from('timer_stop_requests')
        .select('id, chat_id, sender_id, status, created_at')
        .in('chat_id', chatIds)
        .gte('created_at', cutoff)
        .order('created_at', { ascending: false })
        .limit(20);

      timerEvents?.forEach((event: any) => {
        const incoming = event.sender_id !== user.id;
        if (event.status === 'requested' && incoming) {
          items.push({
            id: `timer-${event.id}`,
            type: 'timer_request',
            title: 'Timer Stop Request',
            message: 'Incoming request to make chat permanent',
            timestamp: event.created_at,
            read: false,
            meta: { chatId: event.chat_id, path: `/chat/${event.chat_id}` },
          });
        } else if (['receiver_accepted', 'declined', 'cancelled', 'confirmed_by_sender'].includes(event.status) && !incoming) {
          items.push({
            id: `timer-update-${event.id}`,
            type: 'timer_update',
            title: 'Timer Request Update',
            message: `Your timer request is now ${event.status.replace(/_/g, ' ')}`,
            timestamp: event.created_at,
            read: false,
            meta: { chatId: event.chat_id, path: `/chat/${event.chat_id}` },
          });
        }
      });
    }

    mergeReadState(items);
  }, [mergeReadState, user]);

  useEffect(() => {
    void refreshNotifications();
  }, [refreshNotifications]);

  useEffect(() => {
    if (!user) return;

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        void refreshNotifications();
      }, 300);
    };

    const channel = supabase
      .channel(`notif-ctx-${user.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'chat_requests',
      }, scheduleRefresh)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'messages',
      }, (payload) => {
        const message = payload.new as { chat_id: string; sender_id: string; content: string };
        if (message.sender_id === user.id) return;
        if (!joinedChatIdsRef.current.has(message.chat_id)) return;
        scheduleRefresh();
        if (soundEnabled) playSound();
        if (desktopEnabled) {
          showDesktopNotification('New Message', message.content?.slice(0, 120) || 'You have a new message', `/chat/${message.chat_id}`);
        }
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'mode_switch_requests',
      }, (payload) => {
        const next = payload.new as { chat_id: string } | null;
        if (!next || !joinedChatIdsRef.current.has(next.chat_id)) return;
        scheduleRefresh();
      })
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'timer_stop_requests',
      }, (payload) => {
        const next = payload.new as { chat_id: string } | null;
        if (!next || !joinedChatIdsRef.current.has(next.chat_id)) return;
        scheduleRefresh();
      })
      .on('postgres_changes', {
        event: 'DELETE',
        schema: 'public',
        table: 'chat_participants',
        filter: `user_id=eq.${user.id}`,
      }, (payload) => {
        const deleted = payload.old as { chat_id?: string };
        const chatId = deleted.chat_id;
        if (!chatId) return;
        const item: NotificationItem = {
          id: `ended-${chatId}-${Date.now()}`,
          type: 'chat_ended',
          title: 'Chat Ended',
          message: 'A chat was ended by the other user.',
          timestamp: new Date().toISOString(),
          read: false,
          meta: { path: '/dashboard' },
        };
        transientNotificationsRef.current = [item, ...transientNotificationsRef.current].slice(0, 10);
        if (desktopEnabled) {
          showDesktopNotification(item.title, item.message, '/dashboard');
        }
        mergeReadState([]);
      })
      .subscribe();

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      supabase.removeChannel(channel);
    };
  }, [desktopEnabled, mergeReadState, refreshNotifications, soundEnabled, user]);

  useEffect(() => {
    const interval = setInterval(() => {
      void refreshNotifications();
    }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [refreshNotifications]);

  const markAllRead = () => {
    setNotifications((previous) => previous.map((entry) => ({ ...entry, read: true })));
  };

  const dismissNotification = (id: string) => {
    setNotifications((previous) => previous.filter((entry) => entry.id !== id));
    transientNotificationsRef.current = transientNotificationsRef.current.filter((entry) => entry.id !== id);
  };

  const unreadNotifCount = useMemo(
    () => notifications.filter((entry) => !entry.read).length,
    [notifications],
  );

  return (
    <NotificationContext.Provider
      value={{
        soundEnabled,
        desktopEnabled,
        setSoundEnabled,
        setDesktopEnabled,
        notifications,
        unreadNotifCount,
        markAllRead,
        dismissNotification,
        refreshNotifications,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within NotificationProvider');
  }
  return context;
};