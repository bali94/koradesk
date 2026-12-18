import { Component, inject } from '@angular/core';
import { WorkspaceState } from '../../workspace/workspace.state';
@Component({
  selector: 'kora-billing-page',
  standalone: true,
  templateUrl: './billing.component.html',
})
export class BillingComponent {
  readonly vm = inject(WorkspaceState);
}
