import { Component, inject } from '@angular/core';
import { DemoState } from '../demo/demo.state';
@Component({
  selector: 'kora-landing',
  standalone: true,
  templateUrl: './landing.component.html',
})
export class LandingComponent {
  readonly vm = inject(DemoState);

  scrollTo(id: string) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
  }
}
