import { Component, inject } from '@angular/core';
import { DemoState } from './demo.state';

@Component({
  selector: 'kora-demo-dialogs',
  standalone: true,
  templateUrl: './demo-dialogs.component.html',
})
export class DemoDialogsComponent {
  readonly vm = inject(DemoState);
}
