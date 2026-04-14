// /c:/Users/hafza/Downloads/trial/src/components/chat/TypingIndicator.tsx
const TypingIndicator = () => (
  <div className="flex justify-start px-1">
    <div className="rounded-2xl rounded-bl-md bg-muted px-3 py-2 shadow-sm">
      <div className="flex items-center gap-1">
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-200ms]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-100ms]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground" />
      </div>
    </div>
  </div>
);

export default TypingIndicator;
