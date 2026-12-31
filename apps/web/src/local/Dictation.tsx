import { Mic, MicOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface Recognition {
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: () => void;
}

export function Dictation({
  disabled,
  append,
  notify,
}: {
  disabled: boolean;
  append: (text: string) => void;
  notify: (message: string) => void;
}) {
  const browser = window as Window & {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  const Speech = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const active = useRef<Recognition | null>(null);
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (disabled) setListening(false);
    return () => {
      const current = active.current;
      active.current = null;
      current?.abort();
    };
  }, [disabled]);
  if (!Speech) return null;
  function toggle() {
    if (active.current) {
      active.current.stop();
      return;
    }
    if (!Speech) return;
    const recognition = new Speech();
    active.current = recognition;
    recognition.onresult = (e) => {
      const text = e.results[0]?.[0]?.transcript;
      if (active.current === recognition && text) append(text);
    };
    recognition.onend = () => {
      if (active.current === recognition) {
        active.current = null;
        setListening(false);
      }
    };
    recognition.onerror = () => {
      if (active.current === recognition)
        notify('Dictation unavailable. Check microphone permissions or type your message.');
      recognition.onend();
    };
    try {
      setListening(true);
      recognition.start();
    } catch {
      recognition.onerror();
    }
  }
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={listening ? 'Stop dictation' : 'Dictate message'}
      title="Dictate using your browser’s speech service"
      onClick={toggle}
    >
      {listening ? <MicOff size={17} /> : <Mic size={17} />}
    </button>
  );
}
