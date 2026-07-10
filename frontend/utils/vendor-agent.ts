import { Audio } from 'expo-av';
import { API_BASE_URL } from './config';

export type ExtractedItem = {
  name: string;
  raw_name: string;
  price: number | null;
  unit: string;
  quantity: number | null;
  status: string;
  confidence: string;
  note?: string;
  /** Spoken-style phrase for this single item, in the vendor's own
   * language/script — feed directly into text-to-speech. */
  speech?: string;
};

export type ExtractResult = {
  status: 'pending_confirmation' | 'nothing_found' | 'error';
  transcript: string;
  items: ExtractedItem[];
  unclear: string;
  overall_confidence: string;
  message: string;
  /** Spoken-style summary of ALL items + a yes/no question, in the
   * vendor's own language/script — feed directly into text-to-speech. */
  confirmation_speech?: string;
  /** Whisper's detected language code (e.g. "hi", "ta", "te"), used to
   * pick the right text-to-speech voice locale. */
  language?: string;
};

export type SaveResult = {
  status: 'saved';
  saved: string[];
  skipped: string[];
};

let activeRecording: Audio.Recording | null = null;

export async function startVoiceRecording(): Promise<void> {
  const { granted } = await Audio.requestPermissionsAsync();
  if (!granted) throw new Error('Microphone permission denied');

  await Audio.setAudioModeAsync({
    allowsRecordingIOS: true,
    playsInSilentModeIOS: true,
  });

  const { recording } = await Audio.Recording.createAsync(
    Audio.RecordingOptionsPresets.HIGH_QUALITY
  );
  activeRecording = recording;
}

export async function stopAndExtract(): Promise<ExtractResult> {
  if (!activeRecording) throw new Error('No active recording');

  await activeRecording.stopAndUnloadAsync();
  await Audio.setAudioModeAsync({ allowsRecordingIOS: false });
  const uri = activeRecording.getURI();
  activeRecording = null;

  if (!uri) throw new Error('Recording failed — no audio captured');

  // Step 1: upload to Whisper
  const formData = new FormData();
  formData.append('file', {
    uri,
    type: 'audio/m4a',
    name: 'vendor_voice.m4a',
  } as any);

  const transcribeRes = await fetch(`${API_BASE_URL}/vendor-agent/transcribe`, {
    method: 'POST',
    body: formData,
    headers: { 'Content-Type': 'multipart/form-data' },
  });

  if (!transcribeRes.ok) {
    const err = await transcribeRes.json();
    throw new Error(err.detail || 'Transcription failed');
  }

  const { transcript, language } = await transcribeRes.json();
  console.log(`[vendor-agent] lang: ${language} | transcript: ${transcript}`);

  if (!transcript || transcript.trim() === '') {
    throw new Error('Could not hear anything — please try again in a quieter place');
  }

  // Step 2: extract with Gemini (never saves — only extracts for confirmation)
  const extractRes = await fetch(`${API_BASE_URL}/vendor-agent/extract`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transcript }),
  });

  if (!extractRes.ok) {
    const err = await extractRes.json();
    throw new Error(err.detail || 'AI extraction failed');
  }

  const extractData = await extractRes.json();

  // Attach the Whisper-detected language so the UI knows which TTS voice
  // locale to use when speaking confirmation_speech back to the vendor.
  return { ...extractData, language };
}

export async function confirmAndSave(
  vendorId: string,
  items: ExtractedItem[]
): Promise<SaveResult> {
  // Filter out items without price (unless sold out) before sending
  const validItems = items.filter(
    (item) => item.price !== null || item.status === 'sold_out'
  );

  if (validItems.length === 0) {
    throw new Error('No valid items to save — all items are missing price');
  }

  const res = await fetch(`${API_BASE_URL}/vendor-agent/save`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vendor_id: vendorId, items: validItems }),
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.detail || 'Failed to save items');
  }

  return res.json();
}

export function cancelRecording(): void {
  if (activeRecording) {
    activeRecording.stopAndUnloadAsync().catch(() => {});
    activeRecording = null;
  }
}