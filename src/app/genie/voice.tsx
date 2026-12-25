import { useEffect, useRef, useState } from "react";
import { Mic, Square, Volume2 } from "lucide-react";

type Listener = {
  lang: string; start(): void; abort(): void;
  onresult(event: {results: ArrayLike<ArrayLike<{transcript:string}>>}): void;
  onerror(): void; onend(): void;
};
type SpeechBrowser = Window & { SpeechRecognition?: new () => Listener; webkitSpeechRecognition?: new () => Listener };

export function Voice({ disabled, draft, change, reply }: {
  disabled:boolean; draft:string; change:(value:string)=>void; reply:string;
}) {
  const latestDraft = useRef(draft);
  useEffect(() => { latestDraft.current = draft; }, [draft]);
  const listener = useRef<Listener | null>(null);
  const [active,setActive] = useState(false);
  const [notice,setNotice] = useState("");
  const [speaking,setSpeaking] = useState(false);
  useEffect(() => () => {
    const current = listener.current;
    listener.current = null;
    current?.abort();
    window.speechSynthesis?.cancel();
  }, []);
  function listen() {
    if (listener.current) {
      const current = listener.current;
      listener.current = null;
      current.abort(); setActive(false); setNotice(""); return;
    }
    const browser = window as SpeechBrowser;
    const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Recognition) return setNotice("Voice input is unavailable here. Type your request instead.");
    try {
      const mic = new Recognition();
      listener.current = mic;
      mic.lang = "en-IN";
      mic.onresult = e => {
        if (listener.current !== mic) return;
        const words = e.results[0]?.[0]?.transcript?.trim();
        if (!words || latestDraft.current.length + words.length + 1 > 600) return setNotice("Try a shorter phrase.");
        change([latestDraft.current,words].filter(Boolean).join(" "));
        setNotice("Check the transcript before sending.");
      };
      mic.onerror = () => { if (listener.current === mic) setNotice("Couldn’t hear you. Check microphone access or type instead."); };
      mic.onend = () => {
        if (listener.current !== mic) return;
        listener.current = null; setActive(false);
        setNotice(n => n === "Listening…" ? "No speech detected." : n);
      };
      mic.start(); setActive(true); setNotice("Listening…");
    } catch { listener.current = null; setNotice("Microphone unavailable. Type instead."); }
  }
  function read() {
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) return setNotice("Readback is unavailable in this browser.");
    if (speaking) { synth.cancel(); setSpeaking(false); return; }
    const utterance = new window.SpeechSynthesisUtterance(reply.replace(/₹/g," rupees "));
    utterance.lang = "en-IN";
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => { setSpeaking(false); setNotice("Readback stopped."); };
    setNotice(""); setSpeaking(true); synth.speak(utterance);
  }
  return <div className="voice">
    <button type="button" disabled={disabled || speaking} onClick={listen}>{active ? <Square size={15}/> : <Mic size={16}/>}{active ? "Stop listening" : "Dictate"}</button>
    {reply && <button type="button" disabled={disabled || active} onClick={read}><Volume2 size={16}/>{speaking ? "Stop reading" : "Read aloud"}</button>}
    <small role="status">{notice || "Your browser may process speech online."}</small>
  </div>;
}
