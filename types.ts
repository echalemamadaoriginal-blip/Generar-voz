
export interface VoiceOption {
  id: string;
  name: string;
  description: string;
  type: 'Elegante' | 'Anime' | 'Vendedora' | 'Asistente';
  voiceName: string;
}

export interface ScriptResult {
  text: string;
  durationSeconds: number;
}

export interface GeneratedVoice {
  id: string;
  url: string;
  blob: Blob;
  script: string;
  timestamp: number;
  voiceName: string;
}
