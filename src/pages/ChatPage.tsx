import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, Flag, LogOut, MoreVertical, RotateCcw , Send, WandSparkles } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '@/contexts/AuthContext';
import { useMode } from '@/contexts/ModeContext';
import { supabase } from '@/integrations/supabase/client';
import { moderateMessage, isUserBlocked, getWarningCount, resetWarnings } from '@/lib/moderation'

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import ChatModeSwitch from '@/components/ChatModeSwitch';
import ChatTimer from '@/components/ChatTimer';
import SceneGenerator from '@/components/chat/SceneGenerator';
import TypingIndicator from '@/components/chat/TypingIndicator';
import TruthOrDare from '@/components/chat/TruthOrDare';
import MessageBubble from '@/components/chat/MessageBubble';
import ReplyPreview from '@/components/chat/ReplyPreview';
import EmojiPicker from '@/components/chat/EmojiPicker';

import { useTypingIndicator } from '@/hooks/useTypingIndicator';
import { useAdminRole } from '@/hooks/useAdminRole';

interface Message {
  id: string;
  chat_id: string;
  sender_id: string;
  content: string;
  image_url: string | null;
  created_at: string;
  reply_to: string | null;
}

interface ChatInfo {
  id: string;
  expires_at: string | null;
  timer_stopped: boolean;
  mode: 'light' | 'dark';
}

const MODERATION_STOP_REQUEST = '__SYS_WARNING_STOP_REQUEST__';
const MODERATION_STOP_ACCEPTED = '__SYS_WARNING_STOP_ACCEPTED__';
const MODERATION_STOP_DECLINED = '__SYS_WARNING_STOP_DECLINED__';

const isSystemMessage = (content: string) =>
  content === MODERATION_STOP_REQUEST ||
  content === MODERATION_STOP_ACCEPTED ||
  content === MODERATION_STOP_DECLINED;

const ChatPage = () => {
  const { chatId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { mode } = useMode();
  const { isAdmin } = useAdminRole();

  const userId = user?.id;
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);

  const autoScrollRef = useRef(true);        // true = should auto-scroll to bottom
const prevMessagesLengthRef = useRef(0);

const QUICK_EMOJIS = ['😊', '😂', '❤️', '👍', '🔥'];

  const [otherUser, setOtherUser] = useState<{ alias: string; emoji_avatar: string } | null>(null);
  const [otherUserId, setOtherUserId] = useState<string | null>(null);
  const [otherLastReadAt, setOtherLastReadAt] = useState<string | null>(null);

  const [chatInfo, setChatInfo] = useState<ChatInfo | null>(null);
  const [chatMode, setChatMode] = useState<'light' | 'dark'>('light');
  const [expired, setExpired] = useState(false);
  const [chatEnded, setChatEnded] = useState(false);
  const [loadingChat, setLoadingChat] = useState(true);

  const [warningCount, setWarningCount] = useState(0);
  const [isChatBlocked, setIsChatBlocked] = useState(false);
  const [blockExpiresIn, setBlockExpiresIn] = useState<number | null>(null);

  const [continuationTrigger, setContinuationTrigger] = useState(0);

  // 🔥 FIX DUPLICATE STATE – only one declaration
  const [undoSecondsLeft, setUndoSecondsLeft] = useState(5);
  const [warningProtectionEnabled, setWarningProtectionEnabled] = useState(true);
  const [warningStrikeCount, setWarningStrikeCount] = useState(0);
  const [featureLockUntil, setFeatureLockUntil] = useState<number | null>(null);
  const [lockTimeLeft, setLockTimeLeft] = useState('');
  const [incomingWarningRequest, setIncomingWarningRequest] = useState(false);
  const [processingWarningRequest, setProcessingWarningRequest] = useState(false);

  const pendingDeleteRef = useRef<Message | null>(null);
  const handledSystemMessageIdsRef = useRef<Set<string>>(new Set());

  const [reportReason, setReportReason] = useState('');
  const [reportSending, setReportSending] = useState(false);
  const [blockSending, setBlockSending] = useState(false);
  const [showReportDialog, setShowReportDialog] = useState(false);
  const [showBlockDialog, setShowBlockDialog] = useState(false);
  const [showEndDialog, setShowEndDialog] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Message | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  // undoSecondsLeft already declared above
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const highlightTimeoutRef = useRef<number | null>(null);
  const didInitialScrollRef = useRef(false);
  
  const undoTimeoutRef = useRef<number | null>(null);
  const undoIntervalRef = useRef<number | null>(null);

  // 🔥 NEW: localStorage keys for strike system
  const strikeStorageKey = userId ? `chat_strikes_${userId}` : null;
  const lockUntilStorageKey = userId ? `chat_lock_until_${userId}` : null;

  // 🔥 NEW: visible messages (filter system messages)
  const visibleMessages = useMemo(
    () => messages.filter((m) => !isSystemMessage(m.content)),
    [messages]
  );

  const { isOtherTyping, sendTyping } = useTypingIndicator(chatId, userId);

  const messageMap = useMemo(() => {
    return new Map(messages.map((message) => [message.id, message]));
  }, [messages]);

  const canChat = !expired && !chatEnded && !isChatBlocked;
  // 🔥 NEW: alias for clarity (same as canChat)
  const canUseChatFeatures = canChat;

  // 🔥 NEW: load strikes & lock from localStorage on mount
  useEffect(() => {
    if (!userId) return;
    if (strikeStorageKey) {
      const savedStrikes = localStorage.getItem(strikeStorageKey);
      if (savedStrikes) setWarningStrikeCount(parseInt(savedStrikes, 10));
    }
    if (lockUntilStorageKey) {
      const savedLock = localStorage.getItem(lockUntilStorageKey);
      if (savedLock) {
        const lockUntil = parseInt(savedLock, 10);
        if (lockUntil > Date.now()) {
          setFeatureLockUntil(lockUntil);
        } else {
          localStorage.removeItem(lockUntilStorageKey);
        }
      }
    }
  }, [userId, strikeStorageKey, lockUntilStorageKey]);

  // 🔥 FIX SCROLL SYSTEM (replaces old useEffect)
 // Auto-scroll to bottom when:
// - messages are loaded for the first time
// - a new message arrives AND user hasn't scrolled up
useEffect(() => {
  if (!messagesEndRef.current) return;

  const shouldScroll = 
    // Initial load (first time messages appear)
    (prevMessagesLengthRef.current === 0 && visibleMessages.length > 0) ||
    // New message added and user hasn't manually scrolled up
    (visibleMessages.length > prevMessagesLengthRef.current && autoScrollRef.current);

  if (shouldScroll) {
    messagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }

  prevMessagesLengthRef.current = visibleMessages.length;
}, [visibleMessages.length, messagesEndRef]);

// Detect manual scroll to disable auto-scroll when user scrolls up
useEffect(() => {
  const container = scrollContainerRef.current;
  if (!container) return;

  const handleScroll = () => {
    const { scrollTop, scrollHeight, clientHeight } = container;
    const isNearBottom = scrollHeight - scrollTop - clientHeight < 100;
    autoScrollRef.current = isNearBottom;
  };

  container.addEventListener('scroll', handleScroll);
  return () => container.removeEventListener('scroll', handleScroll);
}, []);
const markAsRead = useCallback(async () => {
  if (!chatId || !userId) return;

  await supabase
    .from('chat_participants')
    .update({ last_read_at: new Date().toISOString() })
    .eq('chat_id', chatId)
    .eq('user_id', userId);
}, [chatId, userId]);

  const loadChatInfo = useCallback(async () => {
    if (!chatId) return;
    const { data } = await supabase
      .from('chats')
      .select('id, expires_at, timer_stopped, mode')
      .eq('id', chatId)
      .single();
    if (data) {
      const info = data as ChatInfo;
      setChatInfo(info);
      setChatMode(info.mode || 'light');
    }
  }, [chatId]);
  // Undo deletion state
const [pendingDeletion, setPendingDeletion] = useState<{
  message: Message;
  timeoutId: number;
  secondsLeft: number;
} | null>(null);


// Cleanup on unmount
useEffect(() => {
  return () => {
    if (pendingDeletion?.timeoutId) clearTimeout(pendingDeletion.timeoutId);
    if (undoIntervalRef.current) clearInterval(undoIntervalRef.current);
  };
}, [pendingDeletion]);


  const loadMessages = useCallback(async () => {
    if (!chatId) return;
    const { data } = await supabase
      .from('messages')
      .select('*')
      .eq('chat_id', chatId)
      .order('created_at', { ascending: true });
    if (data) {
      setMessages(data as Message[]);
    }
  }, [chatId]);

  const loadOtherUser = useCallback(async () => {
    if (!chatId || !userId) return;
    const { data: participants } = await supabase
      .from('chat_participants')
      .select('user_id, last_read_at')
      .eq('chat_id', chatId);
    const otherParticipants = participants?.filter((participant) => participant.user_id !== userId) || [];
    if (!otherParticipants.length) {
      setOtherUserId(null);
      setChatEnded(true);
      return;
    }
    const other = otherParticipants[0];
    if (other.last_read_at) {
      setOtherLastReadAt(other.last_read_at);
    }
    if (!other.user_id) return;
    setOtherUserId(other.user_id);
    const { data: profile } = await supabase.rpc('get_public_profile_by_ids', { user_ids: [other.user_id] });
    if (profile?.length) {
      setOtherUser(profile[0]);
    }
  }, [chatId, userId]);

  useEffect(() => {
    if (!chatId || !userId) return;
    const init = async () => {
      setLoadingChat(true);
      await Promise.all([loadChatInfo(), loadMessages(), loadOtherUser()]);
      setLoadingChat(false);
    };
    void init();

    const messageChannel = supabase
      .channel(`chat-msg-${chatId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `chat_id=eq.${chatId}` },
        () => {
          void loadMessages();
          void markAsRead();
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'messages', filter: `chat_id=eq.${chatId}` },
        () => {
          void loadMessages();
        },
      )
      .subscribe();

    const chatChannel = supabase
      .channel(`chat-info-${chatId}`)
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chats', filter: `id=eq.${chatId}` },
        (payload) => {
          const updated = payload.new as Partial<ChatInfo>;
          setChatInfo((previous) => {
            if (!previous) return previous;
            return {
              ...previous,
              timer_stopped: updated.timer_stopped ?? previous.timer_stopped,
              expires_at: updated.expires_at ?? previous.expires_at,
              mode: updated.mode ?? previous.mode,
            };
          });
          if (updated.mode) setChatMode(updated.mode);
        },
      )
      .subscribe();

    const participantChannel = supabase
      .channel(`chat-participants-${chatId}`)
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'chat_participants', filter: `chat_id=eq.${chatId}` },
        (payload) => {
          const deleted = payload.old as { user_id?: string };
          if (deleted.user_id !== userId) setChatEnded(true);
        },
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'chat_participants', filter: `chat_id=eq.${chatId}` },
        (payload) => {
          const updated = payload.new as { user_id?: string; last_read_at?: string };
          if (updated.user_id !== userId && updated.last_read_at) setOtherLastReadAt(updated.last_read_at);
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(messageChannel);
      supabase.removeChannel(chatChannel);
      supabase.removeChannel(participantChannel);
    };
  }, [chatId, loadChatInfo, loadMessages, loadOtherUser, markAsRead, userId]);

  useEffect(() => {
    if (!messages.length) return;
    void markAsRead();
  }, [markAsRead, messages.length]);

  useEffect(() => {
    if (!chatInfo || chatInfo.timer_stopped || !chatInfo.expires_at) {
      setExpired(false);
      return;
    }
    const checkExpiry = () => {
      if (new Date(chatInfo.expires_at!).getTime() <= Date.now()) setExpired(true);
    };
    checkExpiry();
    const interval = window.setInterval(checkExpiry, 1000);
    return () => window.clearInterval(interval);
  }, [chatInfo]);

  useEffect(() => {
    if (!userId) return;
    const checkBlockStatus = () => {
      const blockStatus = isUserBlocked(userId);
      setIsChatBlocked(blockStatus.blocked);
      setBlockExpiresIn(blockStatus.expiresIn || null);
      setWarningCount(getWarningCount(userId));
    };
    checkBlockStatus();
    const interval = setInterval(checkBlockStatus, 1000);
    return () => clearInterval(interval);
  }, [userId]);

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current) window.clearTimeout(highlightTimeoutRef.current);
    };
  }, []);

  const handleEmojiSelect = useCallback((emoji: string) => {
    setNewMessage((previous) => previous + emoji);
    setShowEmojiPicker(false);
  }, []);

  const handleQuickEmoji = useCallback((emoji: string) => {
    setNewMessage((previous) => `${previous}${emoji}`);
  }, []);

  const handleReply = useCallback((message: Message) => {
    if (!canChat) return;
    setReplyTo(message);
  }, [canChat]);

  const handleJumpToMessage = useCallback((messageId: string) => {
    const target = document.getElementById(`message-${messageId}`);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMessageId(messageId);
    if (highlightTimeoutRef.current) window.clearTimeout(highlightTimeoutRef.current);
    highlightTimeoutRef.current = window.setTimeout(() => setHighlightedMessageId(null), 1300);
  }, []);

 const handleDeleteMessage = useCallback((message: Message) => {
  // Allow if user is the sender OR is admin
  const canDelete = message.sender_id === userId || isAdmin;
  if (!canDelete) return;

  // Immediately hide the message locally
  setMessages((prev) => prev.filter((m) => m.id !== message.id));

  // Clear any previous pending deletion
  if (pendingDeletion?.timeoutId) {
    clearTimeout(pendingDeletion.timeoutId);
    if (undoIntervalRef.current) clearInterval(undoIntervalRef.current);
  }

  let secondsLeft = 5;
  const intervalId = window.setInterval(() => {
    secondsLeft -= 1;
    setPendingDeletion((prev) => (prev ? { ...prev, secondsLeft } : null));
    if (secondsLeft <= 0 && intervalId) clearInterval(intervalId);
  }, 1000);

  const timeoutId = window.setTimeout(async () => {
    // Permanently delete from DB
    const { error } = await supabase
      .from('messages')
      .delete()
      .eq('id', message.id)
      .eq('chat_id', message.chat_id);

    if (error) {
      toast.error('Failed to delete message');
      // Restore message locally if deletion failed
      setMessages((prev) => [...prev, message].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()));
    } else {
      toast.success('Message deleted');
    }

    setPendingDeletion(null);
    if (undoIntervalRef.current) clearInterval(undoIntervalRef.current);
  }, 5000);

  setPendingDeletion({ message, timeoutId, secondsLeft: 5 });
  undoIntervalRef.current = intervalId;
}, [userId, isAdmin, pendingDeletion, supabase]);
  // 🔥 FIX handleSend (NEW VERSION with strike system)
  const handleSend = useCallback(async (event: React.FormEvent) => {
    event.preventDefault();

    if (!newMessage.trim() || !userId || !chatId || !canUseChatFeatures) return;

    // Check feature lock (1 hour ban after 10 strikes)
    if (featureLockUntil && featureLockUntil > Date.now()) {
      const remainingMinutes = Math.ceil((featureLockUntil - Date.now()) / 60000);
      toast.error(`Chat locked for ${remainingMinutes} more minute(s) due to repeated violations.`);
      return;
    } else if (featureLockUntil && featureLockUntil <= Date.now()) {
      setFeatureLockUntil(null);
      if (lockUntilStorageKey) localStorage.removeItem(lockUntilStorageKey);
      setWarningStrikeCount(0);
      if (strikeStorageKey) localStorage.removeItem(strikeStorageKey);
    }

    const moderationResult = moderateMessage(newMessage, chatMode, userId);

    if (moderationResult.blocked) {
      const nextStrikeCount = warningStrikeCount + 1;
      setWarningStrikeCount(nextStrikeCount);
      if (strikeStorageKey) localStorage.setItem(strikeStorageKey, String(nextStrikeCount));

      if (nextStrikeCount >= 10) {
        const lockUntil = Date.now() + (60 * 60 * 1000);
        setFeatureLockUntil(lockUntil);
        if (lockUntilStorageKey) localStorage.setItem(lockUntilStorageKey, String(lockUntil));
        toast.error('Chat locked for 1 hour due to repeated violations.');
        return;
      }

      toast.error(moderationResult.reason);

      // Log to moderation_logs (safe logging)
      if (userId && chatId) {
        await supabase.from('moderation_logs').insert({
          user_id: userId,
          chat_id: chatId,
          message_text: newMessage.trim(),
          violation_type: nextStrikeCount >= 5 ? 'mute' : 'warning',
          strike_count: nextStrikeCount,
          reason: moderationResult.reason || 'unknown',
        });
      }
      return;
    }

    setSending(true);
    const { error } = await supabase.from('messages').insert({
      chat_id: chatId,
      sender_id: userId,
      content: newMessage.trim(),
      reply_to: replyTo?.id || null,
    });
    if (error) toast.error('Failed to send message');
    setSending(false);
    setNewMessage('');
    setReplyTo(null);
  }, [
    chatId,
    userId,
    newMessage,
    replyTo,
    chatMode,
    canUseChatFeatures,
    warningStrikeCount,
    featureLockUntil,
    strikeStorageKey,
    lockUntilStorageKey,
  ]);

  const sendGameMessage = useCallback(async (content: string) => {
    if (!userId || !chatId || !canChat) return;
    await supabase.from('messages').insert({
      chat_id: chatId,
      sender_id: userId,
      content,
    });
    setShowEmojiPicker(false);
  }, [canChat, chatId, userId]);

  const sendGeneratedScene = useCallback(async (content: string) => {
    await sendGameMessage(content);
  }, [sendGameMessage]);

  const handleEndChat = useCallback(async () => {
    if (!chatId || !userId) return;
    try {
      const { error } = await supabase.from('chat_participants').delete().eq('chat_id', chatId).eq('user_id', userId);
      if (error) throw error;
      toast.success('You left the chat.');
      navigate('/dashboard');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      toast.error(`Failed to end chat: ${message}`);
    }
  }, [chatId, navigate, userId]);

  const handleReport = useCallback(async () => {
    if (!userId || !chatId || !reportReason.trim()) return;
    const cleanReason = reportReason.trim();
    if (cleanReason.length < 5 || cleanReason.length > 500) {
      toast.error('Please provide a reason (5-500 characters)');
      return;
    }
    setReportSending(true);
    const { data: recentMessages } = await supabase
      .from('messages')
      .select('sender_id, content, created_at')
      .eq('chat_id', chatId)
      .order('created_at', { ascending: false })
      .limit(5);
    const messageContext = (recentMessages ?? [])
      .reverse()
      .map((entry) => `[${entry.sender_id === userId ? 'Me' : otherUser?.alias || 'Other'}] ${entry.content}`)
      .join('\n');
    const ticketMessage = `**Report against:** ${otherUser?.alias || 'Unknown'} (${otherUser?.emoji_avatar || ''})\n**Chat ID:** ${chatId}\n**Chat Mode:** ${chatMode}\n\n**Reason:**\n${cleanReason}\n\n**Recent messages:**\n${messageContext || '(no messages)'}`;
    const { error } = await supabase.from('support_tickets').insert({
      user_id: userId,
      subject: `Report: ${otherUser?.alias || 'User'} in chat`,
      message: ticketMessage,
    } as never);
    if (otherUserId) {
      await supabase.rpc('record_user_report', { _reported_user_id: otherUserId });
    }
    setReportSending(false);
    if (error) {
      toast.error('Failed to submit report');
      return;
    }
    toast.success('Report submitted. Our team will review it.');
    setReportReason('');
    setShowReportDialog(false);
  }, [chatId, chatMode, otherUser?.alias, otherUser?.emoji_avatar, otherUserId, reportReason, userId]);

  const handleBlockUser = useCallback(async () => {
    if (!userId || !otherUserId || !chatId) return;
    setBlockSending(true);
    const { error } = await supabase.from('blocked_users').insert({
      blocker_id: userId,
      blocked_id: otherUserId,
    } as never);
    setBlockSending(false);
    if (error) {
      if (error.code === '23505') toast.info('User already blocked');
      else toast.error('Failed to block user');
      return;
    }
    toast.success(`${otherUser?.alias || 'User'} has been blocked.`);
    await supabase.from('chat_participants').delete().eq('chat_id', chatId).eq('user_id', userId);
    navigate('/dashboard');
  }, [chatId, navigate, otherUser?.alias, otherUserId, userId]);

  const handleInputChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    setNewMessage(event.target.value);
    sendTyping();
  }, [sendTyping]);

  if (loadingChat) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
        Loading chat...
      </div>
    );
  }

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-background">
      <header className="sticky top-0 z-50 border-b border-border bg-card/90 px-3 pb-2 pt-[calc(env(safe-area-inset-top)+0.5rem)] backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-2xl items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => navigate('/dashboard')} className="h-8 w-8 rounded-full">
            <ArrowLeft className="h-4 w-4" />
          </Button>

          <span className="text-xl">{otherUser?.emoji_avatar || '\uD83D\uDCAC'}</span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold leading-none text-foreground">{otherUser?.alias || 'Anonymous'}</h2>
            <span className="text-[11px] text-muted-foreground">
              {isOtherTyping ? 'typing...' : chatMode === 'light' ? '\uD83C\uDF1E Light' : '\uD83C\uDF11 Dark'}
            </span>
          </div>

          <div className="flex flex-shrink-0 items-center gap-1">
            {chatInfo && userId && (
              <ChatModeSwitch
                chatId={chatId!}
                chatMode={chatMode}
                currentUserId={userId}
                onModeChanged={(newMode) => {
                  setChatMode(newMode);
                  setChatInfo((previous) => (previous ? { ...previous, mode: newMode } : previous));
                }}
              />
            )}
            {chatInfo && userId && (
              <ChatTimer
                chatId={chatId!}
                expiresAt={chatInfo.expires_at}
                timerStopped={chatInfo.timer_stopped}
                currentUserId={userId}
              />
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 rounded-full">
                  <MoreVertical className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => setShowReportDialog(true)} className="text-amber-500 focus:text-amber-500">
                  <Flag className="mr-2 h-4 w-4" />
                  Report User
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setShowBlockDialog(true)} className="text-muted-foreground focus:text-destructive">
                  <Ban className="mr-2 h-4 w-4" />
                  Block User
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setShowEndDialog(true)} className="text-destructive focus:text-destructive">
                  <LogOut className="mr-2 h-4 w-4" />
                  End Chat
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      <AlertDialog open={showReportDialog} onOpenChange={setShowReportDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Report {otherUser?.alias || 'this user'}?</AlertDialogTitle>
            <AlertDialogDescription>
              Describe the issue. Recent messages will be included for context.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            placeholder="What happened? (min 5 characters)"
            value={reportReason}
            onChange={(event) => setReportReason(event.target.value)}
            maxLength={500}
            className="min-h-[80px]"
          />
          <p className="text-right text-xs text-muted-foreground">{reportReason.length}/500</p>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setReportReason('')}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleReport}
              disabled={reportSending || reportReason.trim().length < 5}
              className="bg-amber-500 text-white hover:bg-amber-600"
            >
              {reportSending ? 'Sending...' : 'Submit Report'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showBlockDialog} onOpenChange={setShowBlockDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Block {otherUser?.alias || 'this user'}?</AlertDialogTitle>
            <AlertDialogDescription>
              They won&apos;t be able to contact you and you&apos;ll never be matched again. This will also end the current chat.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleBlockUser}
              disabled={blockSending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {blockSending ? 'Blocking...' : 'Block User'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showEndDialog} onOpenChange={setShowEndDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>End this chat?</AlertDialogTitle>
            <AlertDialogDescription>You will leave this conversation. This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleEndChat}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              End Chat
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {chatEnded && (
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="text-center">
            <div className="mb-4 text-6xl">{'\uD83D\uDEAB'}</div>
            <h3 className="mb-2 text-xl font-semibold text-foreground">Chat Ended</h3>
            <p className="mb-6 text-sm text-muted-foreground">This chat has been ended.</p>
            <Button onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>
          </div>
        </div>
      )}

      {!chatEnded && expired && !chatInfo?.timer_stopped && (
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="text-center">
            <div className="mb-4 text-6xl">{'\u23F0'}</div>
            <h3 className="mb-2 text-xl font-semibold text-foreground">Chat Expired</h3>
            <p className="mb-6 text-sm text-muted-foreground">This 24-hour chat has ended.</p>
            <Button onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>
          </div>
        </div>
      )}
{/* Undo deletion bar */}
{pendingDeletion && (
  <div className="shrink-0 mx-2 mb-2 rounded-lg bg-destructive/10 p-2 flex items-center justify-between border border-destructive/20">
    <span className="text-sm text-destructive">
      Message deleted — undo in {pendingDeletion.secondsLeft}s
    </span>
    <Button
      size="sm"
      variant="outline"
      onClick={() => {
        if (pendingDeletion.timeoutId) clearTimeout(pendingDeletion.timeoutId);
        if (undoIntervalRef.current) clearInterval(undoIntervalRef.current);
        setMessages((prev) => [...prev, pendingDeletion.message].sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        ));
        setPendingDeletion(null);
        toast.info('Deletion cancelled');
      }}
      className="h-7 px-2 text-xs"
    >
      Undo
    </Button>
  </div>
)}
      {!chatEnded && (!expired || chatInfo?.timer_stopped) && (
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col overflow-hidden">
          {/* Warning/Block Banners */}
          {warningCount > 0 && !isChatBlocked && (
            <div className="shrink-0 bg-yellow-500/10 px-4 py-2 text-center border-b border-yellow-500/20">
              <p className="text-sm text-yellow-600 dark:text-yellow-500">
                ⚠️ Warning {warningCount}/5 · {5 - warningCount} more violation{5 - warningCount !== 1 ? 's' : ''} will result in a 1‑hour chat ban
              </p>
            </div>
          )}
          
          {isChatBlocked && (
            <div className="shrink-0 bg-red-500/10 px-4 py-3 text-center border-b border-red-500/20">
              <p className="text-sm font-medium text-red-600 dark:text-red-500">
                🚫 Chat access temporarily blocked
              </p>
              <p className="text-xs text-red-500/80 mt-0.5">
                {blockExpiresIn ? (
                  <>Block expires in {Math.ceil(blockExpiresIn / 60)} minute{Math.ceil(blockExpiresIn / 60) !== 1 ? 's' : ''}</>
                ) : (
                  'Please wait'
                )}
              </p>
            </div>
          )}

          {/* Timer Banner */}
          <div className="shrink-0 flex justify-center py-2">
            <div className="max-w-xs rounded-full bg-muted/50 px-4 py-1.5 text-center text-xs text-muted-foreground">
              {chatInfo?.timer_stopped
                ? '✅ Timer stopped – this chat is permanent'
                : '⏳ This chat expires in 24 hours.'}
            </div>
          </div>

          {/* Messages Area (using visibleMessages) */}
          <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-2 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="space-y-2 pb-1 [touch-action:pan-y]">
              
              {visibleMessages.map((message) => {
                const isMe = message.sender_id === userId;
                const isSeen =
                  isMe && !!otherLastReadAt && new Date(otherLastReadAt).getTime() >= new Date(message.created_at).getTime();
                const isScene = message.content.startsWith('📖 Scene');
                const isOtherScene = isScene && !isMe;

                return (
                  <div key={message.id} className="group animate-in fade-in slide-in-from-bottom-1 duration-150">
                    <MessageBubble
                      message={message}
                      replyMessage={message.reply_to ? messageMap.get(message.reply_to) || null : null}
                      isMe={isMe}
                      isSeen={isSeen}
                      isAdmin={isAdmin}
                      isScene={isScene}
                      isHighlighted={highlightedMessageId === message.id}
                      currentUserId={userId}
                      otherUserAlias={otherUser?.alias}
                      canInteract={canChat}
                      onReply={handleReply}
                      onDeleteMessage={handleDeleteMessage}
                      onJumpToMessage={handleJumpToMessage}
                    />

                    {isOtherScene && canChat && (
                      <div className="ml-12 mt-1 flex justify-start">
                        <button
                          type="button"
                          onClick={() => setContinuationTrigger(Date.now())}
                          className="flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-xs text-primary transition-colors hover:bg-primary/15"
                        >
                          <WandSparkles className="h-3 w-3" />
                          Continue scene
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {isOtherTyping && <TypingIndicator />}
              <div ref={messagesEndRef} />
            </div>
          </div>

          {/* Reply Preview */}
          {replyTo && (
            <ReplyPreview
              message={replyTo}
              otherUserAlias={otherUser?.alias}
              isMe={replyTo.sender_id === userId}
              onDismiss={() => setReplyTo(null)}
            />
          )}

          {/* Input Area */}
          <div className="shrink-0 border-t border-border bg-card/95 px-3 pb-[calc(env(safe-area-inset-bottom)+0.55rem)] pt-2 backdrop-blur-md">
            <div className="mb-2 flex items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  className="h-8 min-w-8 rounded-full bg-muted px-2 text-sm transition-colors hover:bg-muted/70"
                  onClick={() => handleQuickEmoji(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <form onSubmit={handleSend} className="flex items-end gap-1.5">
              <EmojiPicker open={showEmojiPicker} onOpenChange={setShowEmojiPicker} onSelect={handleEmojiSelect} />
              <TruthOrDare onSend={sendGameMessage} disabled={!canChat} />
              {chatId && otherUserId && (
                <SceneGenerator
                  mode={mode as 'light' | 'dark'}
                  chatId={chatId}
                  otherUserId={otherUserId}
                  disabled={!canChat || sending}
                  onSend={sendGeneratedScene}
                  continuationTrigger={continuationTrigger}
                />
              )}
              <Input
                value={newMessage}
                onChange={handleInputChange}
                placeholder={isChatBlocked ? "Chat blocked temporarily" : "Type a message..."}
                className="h-10 flex-1 rounded-full text-sm"
                maxLength={2000}
                disabled={isChatBlocked}
              />
              <Button
                type="submit"
                size="icon"
                disabled={!newMessage.trim() || sending || !canChat || isChatBlocked}
                className="h-10 w-10 flex-shrink-0 rounded-full"
              >
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ChatPage;