
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  X, Mic, RefreshCw, Download, Zap, Check, AudioWaveform, 
  Terminal, ChevronRight, MicOff, Sparkles, Globe, Smartphone, Save, Clock
} from 'lucide-react';
import { VOICES } from './constants';
import { VoiceOption } from './types';
import { generateScript, generateSpeechAudio, rawPcmToWav } from './services/geminiService';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';

// --- Audio Utilities ---
const encode = (bytes: Uint8Array) => {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
};

const decode = (base64: string) => {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
  return bytes;
};

async function decodeAudioData(data: Uint8Array, ctx: AudioContext, sampleRate: number): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const buffer = ctx.createBuffer(1, dataInt16.length, sampleRate);
  const channelData = buffer.getChannelData(0);
  for (let i = 0; i < dataInt16.length; i++) channelData[i] = dataInt16[i] / 32768.0;
  return buffer;
}

const SpriteAvatar: React.FC<{ isTalking?: boolean; isListening?: boolean; className?: string; }> = ({ isTalking = false, isListening = false, className = '' }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [frame, setFrame] = useState(0);
  
  useEffect(() => {
    const img = new Image();
    img.src = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/282.gif";
    img.onload = () => { imageRef.current = img; };
  }, []);

  useEffect(() => {
    const interval = setInterval(() => setFrame(f => (f + 1) % 4), 150);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas && imageRef.current) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const scale = isTalking ? 1.45 + Math.sin(Date.now() / 40) * 0.2 : (isListening ? 1.25 + Math.sin(Date.now() / 80) * 0.1 : 1);
        const w = canvas.width * scale;
        const h = canvas.height * scale;
        ctx.drawImage(imageRef.current, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      }
    }
  }, [frame, isTalking, isListening]);

  return (
    <div className={`relative ${className} flex items-center justify-center`}>
      <div className={`absolute inset-0 bg-pink-500/30 rounded-full blur-[80px] transition-all duration-300 ${isTalking ? 'opacity-100 scale-150' : (isListening ? 'opacity-70 scale-120 animate-pulse' : 'opacity-0 scale-100')}`}></div>
      <canvas ref={canvasRef} width={256} height={256} className="w-48 h-48 md:w-80 md:h-80 object-contain drop-shadow-[0_0_35px_rgba(236,72,153,0.8)]" />
    </div>
  );
};

const App: React.FC = () => {
  const [prompt, setPrompt] = useState('');
  const [script, setScript] = useState('');
  const [selectedVoice, setSelectedVoice] = useState<VoiceOption>(VOICES[0]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [activeAudioUrl, setActiveAudioUrl] = useState<string | null>(null);
  const [isLiveActive, setIsLiveActive] = useState(false);
  const [isTalking, setIsTalking] = useState(false);
  const [isVoiceMenuOpen, setIsVoiceMenuOpen] = useState(false);
  
  const audioContextRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const sessionRef = useRef<any>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const lastTranscriptionRef = useRef<string>('');
  
  const silenceTimerRef = useRef<number | null>(null);

  const stopLiveChat = useCallback(() => {
    if (sessionRef.current) {
      sessionRef.current.close();
      sessionRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(t => t.stop());
      micStreamRef.current = null;
    }
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
    }
    setIsLiveActive(false);
    setIsTalking(false);
    nextStartTimeRef.current = 0;
  }, []);

  const processAndGenerate = useCallback(async (finalText: string) => {
    if (!finalText || finalText.length < 5) return;
    setIsGenerating(true);
    setScript('');
    setActiveAudioUrl(null);
    try {
      // Análisis inteligente de la idea para ajustar al tiempo solicitado
      const generated = await generateScript(finalText);
      setScript(generated);
      const pcm = await generateSpeechAudio(generated, selectedVoice.voiceName);
      const blob = await rawPcmToWav(pcm, 24000);
      setActiveAudioUrl(URL.createObjectURL(blob));
    } catch (e) {
      console.error("Error al procesar locución:", e);
    } finally {
      setIsGenerating(false);
    }
  }, [selectedVoice.voiceName]);

  const toggleLiveChat = async () => {
    if (isLiveActive) {
      stopLiveChat();
      return;
    }

    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream;
      lastTranscriptionRef.current = '';

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            setIsLiveActive(true);
            const inputContext = new AudioContext({ sampleRate: 16000 });
            const source = inputContext.createMediaStreamSource(stream);
            const analyzer = inputContext.createAnalyser();
            const processor = inputContext.createScriptProcessor(4096, 1, 1);
            
            analyzer.fftSize = 256;
            const bufferLength = analyzer.frequencyBinCount;
            const dataArray = new Uint8Array(bufferLength);

            processor.onaudioprocess = (e) => {
              if (!sessionRef.current) return;
              
              analyzer.getByteFrequencyData(dataArray);
              let sum = 0;
              for(let i=0; i<bufferLength; i++) sum += dataArray[i];
              const average = sum / bufferLength;

              if (average > 18) { // Umbral de voz
                if (silenceTimerRef.current) {
                  clearTimeout(silenceTimerRef.current);
                  silenceTimerRef.current = null;
                }
              } else if (isLiveActive && !silenceTimerRef.current && lastTranscriptionRef.current.length > 5) {
                // Si el usuario deja de hablar por 1.8 segundos, procesamos automáticamente estilo Gemini
                silenceTimerRef.current = window.setTimeout(() => {
                  const final = lastTranscriptionRef.current;
                  stopLiveChat();
                  processAndGenerate(final);
                }, 1800);
              }

              const inputData = e.inputBuffer.getChannelData(0);
              const int16 = new Int16Array(inputData.length);
              for (let i = 0; i < inputData.length; i++) int16[i] = inputData[i] * 32768;
              
              sessionPromise.then(s => {
                try {
                  s.sendRealtimeInput({
                    media: { data: encode(new Uint8Array(int16.buffer)), mimeType: 'audio/pcm;rate=16000' }
                  });
                } catch (err) { stopLiveChat(); }
              });
            };
            source.connect(analyzer);
            analyzer.connect(processor);
            processor.connect(inputContext.destination);
          },
          onmessage: async (message: LiveServerMessage) => {
            if (message.serverContent?.inputTranscription) {
              lastTranscriptionRef.current += message.serverContent.inputTranscription.text;
              setScript(lastTranscriptionRef.current);
            }
            
            const audioData = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (audioData && audioContextRef.current) {
              setIsTalking(true);
              const buffer = await decodeAudioData(decode(audioData), audioContextRef.current, 24000);
              const source = audioContextRef.current.createBufferSource();
              source.buffer = buffer;
              source.connect(audioContextRef.current.destination);
              const start = Math.max(nextStartTimeRef.current, audioContextRef.current.currentTime);
              source.start(start);
              nextStartTimeRef.current = start + buffer.duration;
              source.onended = () => {
                if (audioContextRef.current && audioContextRef.current.currentTime >= nextStartTimeRef.current - 0.05) {
                  setIsTalking(false);
                }
              };
            }
          },
          onclose: () => stopLiveChat(),
          onerror: () => stopLiveChat(),
        },
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: selectedVoice.voiceName } } },
          systemInstruction: "Eres Vocalis MX. Escuchas al usuario para entender su anuncio y la duración que desea. Confirma brevemente y prepárate para redactar profesionalmente."
        }
      });
      sessionRef.current = await sessionPromise;
    } catch (err) {
      setIsLiveActive(false);
    }
  };

  const handleManualAction = () => {
    if (prompt.trim()) {
      processAndGenerate(prompt);
      setPrompt('');
    }
  };

  const downloadMP3 = () => {
    if (!activeAudioUrl) return;
    const a = document.createElement('a');
    a.href = activeAudioUrl;
    a.download = `LOCUCION_VOCALIS_MX_${Date.now()}.mp3`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="min-h-screen w-screen bg-[#010408] text-white flex flex-col font-sans overflow-hidden selection:bg-pink-500/40">
      
      {/* Header Premium */}
      <header className="z-50 w-full px-6 py-4 border-b border-pink-500/10 bg-slate-950/60 flex justify-between items-center backdrop-blur-3xl shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-pink-600 rounded-2xl shadow-[0_0_20px_rgba(236,72,153,0.4)] animate-pulse">
            <AudioWaveform size={22} className="text-white" />
          </div>
          <div>
            <h1 className="text-xl font-black italic tracking-tighter uppercase leading-none">VOCALIS MX PRO</h1>
            <span className="text-[9px] font-black text-pink-400 uppercase tracking-widest flex items-center gap-1">
              <Clock size={10} /> Control de Tiempo Preciso
            </span>
          </div>
        </div>
        
        <button 
          onClick={() => setIsVoiceMenuOpen(!isVoiceMenuOpen)} 
          className="bg-slate-900/80 border border-white/10 px-5 py-3 rounded-2xl text-[10px] font-black uppercase tracking-widest flex items-center gap-3 hover:border-pink-500/50 transition-all shadow-lg"
        >
          Voz: <span className="text-pink-400">{selectedVoice.name}</span> <ChevronRight size={14} />
        </button>
      </header>

      {/* Main Workspace */}
      <main className="flex-1 w-full max-w-7xl mx-auto p-4 md:p-10 flex flex-col items-center justify-center gap-8 relative">
        
        <SpriteAvatar isTalking={isTalking || isGenerating} isListening={isLiveActive} className="transition-all duration-700 scale-100 md:scale-110" />
        
        <div className="w-full max-w-4xl animate-pop relative z-10">
          <div className="bg-slate-900/40 border-2 border-pink-500/20 p-8 md:p-14 rounded-[4rem] md:rounded-[5rem] backdrop-blur-3xl shadow-[0_0_80px_rgba(0,0,0,0.6)] min-h-[350px] flex flex-col justify-between overflow-hidden relative">
            <div className="absolute top-0 right-0 w-48 h-48 bg-pink-600/5 blur-[80px]"></div>
            
            <div className="flex-1 flex items-center justify-center overflow-y-auto custom-scrollbar px-4 mb-12">
              <p className="text-2xl md:text-5xl italic font-bold text-slate-50 leading-tight md:leading-snug text-center tracking-tight">
                {isLiveActive ? (script || "Te escucho... dime tu idea y el tiempo deseado.") : 
                 (isGenerating ? "Calculando tiempo y redactando locución..." : 
                 (script || "Presiona el botón, dime tu idea (ej: 'Anuncio de 30 seg') y generaré tu audio MP3.")) }
              </p>
            </div>

            {activeAudioUrl && !isGenerating && (
              <div className="flex flex-col sm:flex-row gap-5 animate-slide-up relative z-20">
                <button 
                  onClick={downloadMP3}
                  className="flex-1 bg-white text-black font-black py-7 rounded-[2.5rem] flex items-center justify-center gap-4 hover:bg-pink-100 transition-all uppercase text-sm md:text-base tracking-[0.3em] shadow-[0_20px_40px_rgba(255,255,255,0.1)] active:scale-95"
                >
                  <Download size={28} /> DESCARGAR MP3 PROFESIONAL
                </button>
                <button 
                  onClick={() => { setScript(''); setActiveAudioUrl(null); }} 
                  className="px-12 bg-slate-800/80 rounded-[2.5rem] border border-white/5 hover:bg-slate-700 transition-all text-xs font-black uppercase tracking-widest text-slate-400"
                >
                  NUEVO
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Voice Popover */}
        {isVoiceMenuOpen && (
          <div className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-xl flex items-center justify-center p-6 md:absolute md:inset-auto md:top-24 md:right-8 md:bg-transparent">
            <div className="w-full max-w-sm bg-[#0a0d1a] border border-white/10 rounded-[3rem] p-8 shadow-2xl animate-pop border-pink-500/20">
              <div className="flex justify-between items-center mb-8 px-2">
                <h4 className="text-[11px] font-black uppercase text-pink-500 tracking-[0.3em]">LOCUTORA MODELO</h4>
                <X size={24} className="cursor-pointer text-slate-500 hover:text-white transition-colors" onClick={() => setIsVoiceMenuOpen(false)} />
              </div>
              <div className="space-y-3">
                {VOICES.map(v => (
                  <button 
                    key={v.id} 
                    onClick={() => { setSelectedVoice(v); setIsVoiceMenuOpen(false); }} 
                    className={`w-full text-left p-5 rounded-3xl flex items-center justify-between transition-all ${selectedVoice.id === v.id ? 'bg-pink-600 text-white shadow-[0_10px_30px_rgba(236,72,153,0.3)]' : 'bg-slate-900/50 hover:bg-white/5 text-slate-400 border border-transparent hover:border-white/10'}`}
                  >
                    <div className="flex flex-col">
                      <span className="text-xs font-black uppercase tracking-widest">{v.name}</span>
                      <span className="text-[9px] opacity-60 italic mt-1">{v.description}</span>
                    </div>
                    {selectedVoice.id === v.id && <Check size={20} />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Global Controller Dock */}
      <footer className="z-50 p-8 md:p-14 bg-slate-950 border-t border-pink-500/10 backdrop-blur-3xl shadow-[0_-30px_60px_rgba(0,0,0,0.7)]">
        <div className="max-w-5xl mx-auto flex flex-col md:flex-row gap-8 items-center">
          
          <div className="flex-1 w-full bg-slate-900/40 border border-white/10 rounded-[3rem] p-2 flex items-center gap-5 focus-within:border-pink-500/60 transition-all shadow-inner group">
            <Terminal className="ml-6 text-pink-600 group-focus-within:animate-bounce" size={28} />
            <input 
              value={prompt} 
              onChange={(e) => setPrompt(e.target.value)} 
              onKeyDown={(e) => e.key === 'Enter' && handleManualAction()}
              placeholder="O escribe: 'Pizza 2x1, 30 segundos'..." 
              className="bg-transparent border-none flex-1 text-white placeholder:text-slate-800 focus:ring-0 py-5 text-xl font-bold" 
            />
          </div>
          
          <div className="flex gap-5 w-full md:w-auto">
            <button 
              onClick={toggleLiveChat} 
              disabled={isGenerating}
              className={`flex-1 md:flex-none h-24 px-14 rounded-[3rem] flex items-center justify-center gap-5 border-4 transition-all shadow-2xl font-black uppercase text-sm tracking-[0.3em] ${isLiveActive ? 'border-green-500 bg-green-500 text-white animate-pulse' : 'border-pink-500/30 bg-pink-600 text-white hover:bg-pink-500 active:scale-95 shadow-pink-600/30'}`}
            >
              {isLiveActive ? <MicOff size={40} /> : <Mic size={40} />}
              {isLiveActive ? 'DETENER Y REDACTAR' : 'HABLAR IDEA'}
            </button>
            
            {prompt && (
              <button 
                onClick={handleManualAction} 
                className="w-24 h-24 bg-indigo-600 text-white rounded-[3rem] flex items-center justify-center shadow-xl hover:bg-indigo-500 transition-all active:scale-90 shadow-indigo-600/20"
              >
                <Zap size={40} fill="currentColor" />
              </button>
            )}
          </div>
        </div>
        
        <div className="mt-10 flex justify-center gap-12 md:gap-24 text-[10px] md:text-[12px] font-black uppercase tracking-[0.5em] text-slate-800">
           <span className="flex items-center gap-3"><Globe size={18} className="text-pink-600" /> Locución Premium MX</span>
           <span className="flex items-center gap-3"><Clock size={18} className="text-indigo-600" /> Tiempo Exacto</span>
           <span className="flex items-center gap-3"><Save size={18} className="text-green-600" /> Descarga MP3</span>
        </div>
      </footer>

      {activeAudioUrl && <audio src={activeAudioUrl} autoPlay className="hidden" />}

      <style>{`
        @keyframes pop { from { transform: scale(0.94); opacity: 0; } to { transform: scale(1); opacity: 1; } }
        @keyframes slide-up { from { transform: translateY(40px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
        .animate-pop { animation: pop 0.4s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .animate-slide-up { animation: slide-up 0.6s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
        .custom-scrollbar::-webkit-scrollbar { width: 4px; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: rgba(236, 72, 153, 0.3); border-radius: 10px; }
      `}</style>
    </div>
  );
};

export default App;
