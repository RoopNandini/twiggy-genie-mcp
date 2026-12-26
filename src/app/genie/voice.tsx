import { useEffect, useRef, useState } from "react";
import { Mic, Square, Volume2 } from "lucide-react";

type Listener = {
  lang: string; interimResults: boolean; start(): void; stop(): void; abort(): void;
  onresult(event: {results: ArrayLike<ArrayLike<{transcript:string}> & {isFinal:boolean}>}): void;
  onstart(): void; onerror(event: {error:string}): void; onend(): void;
};
type SpeechBrowser = Window & { SpeechRecognition?: new () => Listener; webkitSpeechRecognition?: new () => Listener };

const errors: Record<string,string> = {
  "not-allowed": "Microphone blocked. Allow microphone access in site settings and system privacy settings, then retry.",
  "service-not-allowed": "Speech recognition is blocked by your browser. Try Chrome or keyboard dictation.",
  "audio-capture": "No working microphone found. Check your input device and microphone permissions.",
  "network": "Speech service unreachable. Check your connection or use keyboard dictation.",
  "no-speech": "No speech detected. Check the selected microphone and speak after Listening appears.",
  "language-not-supported": "Indian English is unavailable in this browser. Try keyboard dictation.",
  "aborted": "Dictation interrupted. Tap Dictate to retry.",
};

export function Voice({ disabled, draft, change, reply }: {
  disabled:boolean; draft:string; change:(value:string)=>void; reply:string;
}) {
  const latestDraft = useRef(draft);
  useEffect(() => { latestDraft.current = draft; }, [draft]);
  const listener = useRef<Listener | null>(null);
  const [phase,setPhase] = useState<"idle" | "starting" | "listening" | "finishing">("idle");
  const active = phase !== "idle";
  const timer = useRef<number | undefined>(undefined);
  const [notice,setNotice] = useState("");
  const [speaking,setSpeaking] = useState(false);
  useEffect(() => () => {
    const current = listener.current;
    listener.current = null;
    window.clearTimeout(timer.current);
    current?.abort();
    window.speechSynthesis?.cancel();
  }, []);
  function finish(mic: Listener, message: string) {
    if (listener.current !== mic) return;
    window.clearTimeout(timer.current);
    listener.current = null;
    setPhase("idle");
    setNotice(message);
  }
  function listen() {
    const current = listener.current;
    if (current) {
      // stop lets the recognizer return its last result. Only abort abandoned sessions.
      setPhase("finishing");
      setNotice("Finishing dictation…");
      timer.current = window.setTimeout(() => {
        finish(current, "Speech service timed out. Tap Dictate to retry.");
        current.abort();
      }, 8000);
      try { current.stop(); }
      catch { finish(current, "Dictation interrupted. Tap Dictate to retry."); }
      return;
    }
    const browser = window as SpeechBrowser;
    const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (window.isSecureContext === false) return setNotice("Open Genie over HTTPS or localhost to use the microphone.");
    if (!Recognition) return setNotice("Voice input is unavailable here. Try Chrome or keyboard dictation.");
    try {
      const mic = new Recognition();
      listener.current = mic;
      mic.lang = "en-IN";
      mic.interimResults = true;
      let transcript = "";
      function complete() {
        if (listener.current !== mic) return;
        if (!transcript) return finish(mic, errors["no-speech"]);
        const next = [latestDraft.current, transcript].filter(Boolean).join(" ");
        if (next.length > 600) return finish(mic, "Try a shorter phrase.");
        change(next);
        finish(mic, "Check the transcript before sending.");
      }
      mic.onstart = () => {
        if (listener.current !== mic || timer.current !== undefined) return;
        setPhase("listening");
        setNotice("Listening…");
      };
      mic.onresult = event => {
        if (listener.current !== mic) return;
        // Each event contains the updated result list, including revisions.
        const results = Array.from(event.results);
        transcript = results.map(r => r[0]?.transcript.trim()).filter(Boolean).join(" ");
        if (transcript && results.every(r => r.isFinal !== false)) complete();
        else setNotice(transcript ? "Hearing “" + transcript + "”" : "Listening…");
      };
      mic.onerror = event => finish(mic, errors[event.error] ?? "Speech recognition failed. Tap Dictate to retry.");
      mic.onend = complete;
      timer.current = undefined;
      setPhase("starting");
      setNotice("Starting microphone… Allow access if prompted.");
      mic.start();
    } catch {
      listener.current = null;
      setPhase("idle");
      setNotice("Microphone unavailable. Check site permissions and retry.");
    }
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
    <button type="button" disabled={disabled || speaking || phase === "finishing"} onClick={listen}>{active ? <Square size={15}/> : <Mic size={16}/>}{active ? "Stop listening" : "Dictate"}</button>
    {reply && <button type="button" disabled={disabled || active} onClick={read}><Volume2 size={16}/>{speaking ? "Stop reading" : "Read aloud"}</button>}
    <small role="status">{notice || "Your browser may process speech online."}</small>
  </div>;
}
