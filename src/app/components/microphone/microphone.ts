import { ChangeDetectorRef, Component, NgZone, OnDestroy, inject, signal } from '@angular/core';
import { TranscriptionService } from '../../services/transcription';

@Component({
  selector: 'app-microphone',
  imports: [],
  templateUrl: './microphone.html',
  styleUrl: './microphone.css',
})
export class MicrophoneComponent implements OnDestroy {
  transcriber = inject(TranscriptionService);
  zone = inject(NgZone);
  cdr = inject(ChangeDetectorRef);
  stream: MediaStream | null = null;
  isRecording = false;
  isTranscribing = false;
  error = '';
  status = 'Idle';
  chunkCount = 0;
  recordedBytes = 0;
  playbackUrl: string | null = null;
  mediaRecorder: MediaRecorder | null = null;
  chunks: BlobPart[] = [];
  
  transcription = signal('');


  async startTranscription() {
    try {
      this.isRecording = true;
      this.isTranscribing = false;
      this.error = '';
      this.status = 'Recording';
      this.chunks = [];
      this.chunkCount = 0;
      this.recordedBytes = 0;
      this.revokePlaybackUrl();

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);

      this.zone.run(() => {
        this.stream = stream;
        this.mediaRecorder = recorder;
        this.status = 'Recording';
      });

      if (this.mediaRecorder) {

        
        this.mediaRecorder.ondataavailable = (event) => {
          this.zone.run(() => {
            if (event.data.size > 0) {
              this.chunks.push(event.data);
              this.chunkCount = this.chunks.length;
              this.recordedBytes += event.data.size;
            }
          });
        };
        
        this.mediaRecorder.onstop = () => {
          void this.zone.run(async () => {
            const audioBlob = new Blob(this.chunks, { type: 'audio/webm' });
            this.playbackUrl = URL.createObjectURL(audioBlob);
            
            if (audioBlob.size === 0) {
              this.error = 'No audio was captured.';
              this.status = 'Recording failed';
              this.cleanupRecorder();
              return;
            }
            
            this.isTranscribing = true;
            this.status = 'Transcribing';
            this.cdr.detectChanges();

            try {
              console.log('[Microphone] Sending blob to transcriber, size:', audioBlob.size);
              const newTranscription = await this.transcriber.transcribeAudio(audioBlob);
              if (this.transcription && newTranscription) {
                this.transcription.update((value) => value + ' ' + newTranscription.trim());
              } else {
                this.transcription.set(newTranscription);
              }
              console.log('[Microphone] Received transcription:', this.transcription);
              this.status = this.transcription() ? 'Transcription complete' : 'Transcription returned no text';
            } catch (error) {
              this.error = error instanceof Error ? error.message : String(error);
              this.status = 'Transcription failed';
              console.error('Transcription error:', error);
            } finally {
              this.isTranscribing = false;
              this.cleanupRecorder();
              this.cdr.detectChanges();
            }
          });
        };
        
        this.mediaRecorder.start(500);
        this.zone.run(() => {
          this.status = 'Recording';
        });
      }
    } catch (error) {
      this.zone.run(() => {
        this.isRecording = false;
        this.error = error instanceof Error ? error.message : String(error);
        this.status = 'Microphone access failed';
      });
      console.error('Microphone access error:', error);
    }
  }

  onChangeTranscription(newValue: string) {
    this.transcription.set(newValue);
  }

  stopTranscription() {
    this.isRecording = false;
    this.status = 'Stopping recording';

    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
  }

  ngOnDestroy() {
    this.cleanupRecorder();
    this.revokePlaybackUrl();
  }

  private cleanupRecorder() {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.mediaRecorder = null;
    this.isRecording = false;
    this.chunks = [];
  }

  private revokePlaybackUrl() {
    if (this.playbackUrl) {
      URL.revokeObjectURL(this.playbackUrl);
      this.playbackUrl = null;
    }
  }
}
