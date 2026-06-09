import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { MicrophoneComponent } from './components/microphone/microphone';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, MicrophoneComponent],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  protected readonly title = signal('hf-transformers-whisper');
}
