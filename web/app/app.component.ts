import { Component, inject } from '@angular/core';
import { DemoComponent } from './features/demo/demo.component';
import { DemoDialogsComponent } from './features/demo/demo-dialogs.component';
import { DemoState } from './features/demo/demo.state';
import { LandingComponent } from './features/landing/landing.component';
import { PublicSiteComponent } from './features/site/site.component';
import { LiveApp } from './workspace/workspace.component';
@Component({
  selector: 'kora-app',
  standalone: true,
  providers: [DemoState],
  imports: [LiveApp, LandingComponent, DemoComponent, DemoDialogsComponent, PublicSiteComponent],
  templateUrl: './app.component.html',
  host: { '(window:keydown.escape)': 'vm.closeDialogs()' },
})
export class App {
  readonly vm = inject(DemoState);
}
