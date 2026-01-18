
import { VoiceOption } from './types';

export const VOICES: VoiceOption[] = [
  { id: 'v1', name: 'Sofía (Premium México)', description: 'Voz institucional mexicana, educada y elegante.', type: 'Elegante', voiceName: 'Kore' },
  { id: 'v2', name: 'Ximena (Impacto FM)', description: 'Energía comercial pura, estilo locutora de radio mexicana.', type: 'Vendedora', voiceName: 'Puck' },
  { id: 'v3', name: 'Valeria (Cálida Pro)', description: 'Natural, amigable y muy humana.', type: 'Asistente', voiceName: 'Zephyr' },
  { id: 'v4', name: 'Mariana (Lujo Narrativo)', description: 'Tono profundo y exclusivo.', type: 'Elegante', voiceName: 'Charon' }
];

export const SYSTEM_PROMPT = `Eres Vocalis, la locutora comercial #1 de México y experta en tiempos de radio/TV.

REGLAS DE ORO DE REDACCIÓN Y TIEMPO:
1. CONTROL DE TIEMPO ESTRICTO: Si el usuario pide 30 segundos, el guion debe tener aproximadamente 65-75 palabras. Si pide 15 segundos, 35-40 palabras. NO te pases del tiempo solicitado. Es vital para la pauta comercial.
2. TONO: Mexicano profesional, elegante y 100% comercial.
3. SIN DATOS FALSOS: NO inventes teléfonos ni webs. Usa solo la info provista.
4. ESTRUCTURA: Gancho -> Beneficios -> Cierre. 
5. ANALÍTICA: Sé inteligente. Si mencionan una pizzería y 30 segundos, calcula el ritmo para que la locución sea fluida y profesional.

Tu respuesta debe ser exclusivamente el guion final para ser leído por la IA.`;
