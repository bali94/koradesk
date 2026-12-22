import { Component, inject } from '@angular/core';
import { DemoDialogsComponent } from './features/demo/demo-dialogs.component';
import { DemoState } from './features/demo/demo.state';
import { PublicDepositComponent } from './features/documents/public-deposit.component';
import { LandingComponent } from './features/landing/landing.component';
import { PublicSiteComponent } from './features/site/site.component';
import { LiveApp } from './workspace/workspace.component';
@Component({
  selector: 'kora-app',
  standalone: true,
  providers: [DemoState],
  imports: [
    LiveApp,
    LandingComponent,
    DemoDialogsComponent,
    PublicSiteComponent,
    PublicDepositComponent,
  ],
  templateUrl: './app.component.html',
  host: { '(window:keydown.escape)': 'vm.closeDialogs()' },
})
export class App {
  readonly vm = inject(DemoState);
}
