import { Injectable, NgZone, inject } from '@angular/core';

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

@Injectable({
  providedIn: 'root',
})
export class TranscriptionService {
  private zone = inject(NgZone);
  private worker?: Worker;
  private pending = new Map<
    string,
    { resolve: (value: string) => void; reject: (reason?: unknown) => void }
  >();

  constructor() {
    if (typeof Worker !== 'undefined') {
      this.worker = new Worker(new URL('../workers/transcription.worker', import.meta.url), {
        type: 'module',
      });

      this.worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        console.log('[TranscriptionService] Received message from worker:', data);
        this.zone.run(() => {
          const request = this.pending.get(data.id);
          if (!request) {
            console.warn('[TranscriptionService] No pending request for id:', data.id);
            return;
          }

          this.pending.delete(data.id);

          if (data.type === 'result') {
            console.log('[TranscriptionService] Resolving with text:', data.text);
            request.resolve(data.text ?? '');
          } else {
            console.error('[TranscriptionService] Worker returned error:', data.error);
            request.reject(new Error(data.error ?? 'Unknown worker error'));
          }
        });
      };

      this.worker.onerror = (error) => {
        this.zone.run(() => {
          console.error('Worker error:', error);
        });
      };
    }
  }

  async transcribeAudio(audioBlob: Blob): Promise<string> {
    if (!this.worker) {
      throw new Error('Web Workers are not supported in this environment.');
    }

    console.log('[TranscriptionService] Converting blob to Float32Array...');
    const audioData = await this.blobToMono16kFloat32(audioBlob);
    console.log('[TranscriptionService] Audio data ready, length:', audioData.length, 'samples');
    const id = crypto.randomUUID();

    return new Promise<string>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });

      const message: WorkerRequest = {
        id,
        type: 'transcribe',
        audio: audioData,
      };

      console.log('[TranscriptionService] Posting message to worker, id:', id);
      this.worker!.postMessage(message, [audioData.buffer]);
    });
  }

  private async blobToMono16kFloat32(blob: Blob): Promise<Float32Array> {
    const arrayBuffer = await blob.arrayBuffer();
    const audioContext = new AudioContext();

    try {
      const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));
      const mono = this.toMono(decoded);

      return await this.resampleTo16k(mono, decoded.sampleRate);
    } finally {
      await audioContext.close();
    }
  }

  private toMono(audioBuffer: AudioBuffer): Float32Array {
    const length = audioBuffer.length;

    if (audioBuffer.numberOfChannels === 1) {
      return new Float32Array(audioBuffer.getChannelData(0));
    }

    const output = new Float32Array(length);
    const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, index) =>
      audioBuffer.getChannelData(index)
    );

    for (let i = 0; i < length; i++) {
      let sum = 0;

      for (const channel of channels) {
        sum += channel[i];
      }

      output[i] = sum / channels.length;
    }

    return output;
  }

  private async resampleTo16k(
    audioData: Float32Array,
    originalSampleRate: number
  ): Promise<Float32Array> {
    if (originalSampleRate === 16000) {
      return audioData;
    }

    const targetLength = Math.ceil((audioData.length * 16000) / originalSampleRate);
    const offlineContext = new OfflineAudioContext(1, targetLength, 16000);
    const buffer = offlineContext.createBuffer(1, audioData.length, originalSampleRate);
    const channelData = new Float32Array(audioData.length);

    channelData.set(audioData);
    buffer.copyToChannel(channelData, 0);

    const source = offlineContext.createBufferSource();
    source.buffer = buffer;
    source.connect(offlineContext.destination);
    source.start(0);

    const rendered = await offlineContext.startRendering();
    return new Float32Array(rendered.getChannelData(0));
  }
}
