/// <reference lib="webworker" />

import { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';

let transcriber: AutomaticSpeechRecognitionPipeline | null = null;

interface WorkerRequest {
  id: string;
  type: 'transcribe';
  audio: Float32Array;
}

interface WorkerResponse {
  id: string;
  type: 'result' | 'error';
  text?: string;
  error?: string;
}

async function getTranscriber(): Promise<AutomaticSpeechRecognitionPipeline> {
  if (!transcriber) {
    console.log('[Worker] Loading Hugging Face transformers pipeline...');
    const { pipeline } = await import('@huggingface/transformers');

    console.log('[Worker] Creating ASR pipeline with whisper-tiny.en...');
    transcriber = await pipeline('automatic-speech-recognition', 'onnx-community/whisper-tiny.en', {
      dtype: 'fp32',
      device: 'wasm',
    });
    console.log('[Worker] Pipeline ready!');
  }

  return transcriber;
}

addEventListener('message', async ({ data }: MessageEvent<WorkerRequest>) => {
  console.log('[Worker] Received message, type:', data.type, 'id:', data.id);
  if (data.type !== 'transcribe') return;

  try {
    const asr = await getTranscriber();
    // Ensure we have a proper Float32Array (may be needed after transfer)
    const audioData = data.audio instanceof Float32Array
      ? data.audio
      : new Float32Array(data.audio);
    console.log('[Worker] Audio data type:', audioData.constructor.name, 'length:', audioData.length);

    console.log('[Worker] Running transcription...');
    const result = await asr(audioData);
    console.log('[Worker] Raw result:', result);

    const response: WorkerResponse = {
      id: data.id,
      type: 'result',
      text: result.text ?? '',
    };

    console.log('[Worker] Sending response:', response);
    postMessage(response);
  } catch (error) {
    console.error('[Worker] Error during transcription:', error);
    const response: WorkerResponse = {
      id: data.id,
      type: 'error',
      error: error instanceof Error ? error.message : String(error),
    };

    postMessage(response);
  }
});
