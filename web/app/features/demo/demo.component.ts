import { CdkDrag, CdkDragHandle, CdkDropList, CdkDropListGroup } from '@angular/cdk/drag-drop';
import { Component, inject } from '@angular/core';
import { DemoState } from '../demo/demo.state';
import { NotificationPanel } from '../notifications/notifications.component';
import { TeamPanel } from '../reviews/reviews.component';
@Component({
  selector: 'kora-demo',
  standalone: true,
  imports: [NotificationPanel, TeamPanel, CdkDrag, CdkDragHandle, CdkDropList, CdkDropListGroup],
  templateUrl: './demo.component.html',
})
export class DemoComponent {
  readonly vm = inject(DemoState);
}
