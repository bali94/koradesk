import { Component, inject, OnInit } from '@angular/core';
import { AccountingComponent } from '../features/accounting/accounting.component';
import { AuditComponent } from '../features/audit/audit.component';
import { AuthComponent } from '../features/auth/auth.component';
import { SecurityModalComponent } from '../features/auth/security-modal.component';
import { BillingComponent } from '../features/billing/billing.component';
import { CategoriesComponent } from '../features/categories/categories.component';
import { DashboardComponent } from '../features/dashboard/dashboard.component';
import { DocumentsComponent } from '../features/documents/documents.component';
import { MembersComponent } from '../features/members/members.component';
import { NotificationPanel } from '../features/notifications/notifications.component';
import { OperatorComponent } from '../features/operator/operator.component';
import { ProjectsComponent } from '../features/projects/projects.component';
import { TeamPanel } from '../features/reviews/reviews.component';
import { TicketsComponent } from '../features/tickets/tickets.component';
import { WebsiteComponent } from './website/website.component';
import { WorkspaceState } from './workspace.state';
@Component({
  selector: 'kora-live',
  standalone: true,
  providers: [WorkspaceState],
  imports: [
    NotificationPanel,
    TeamPanel,
    AuthComponent,
    DashboardComponent,
    TicketsComponent,
    ProjectsComponent,
    CategoriesComponent,
    MembersComponent,
    BillingComponent,
    OperatorComponent,
    WebsiteComponent,
    AccountingComponent,
    DocumentsComponent,
    AuditComponent,
    SecurityModalComponent,
  ],
  templateUrl: './workspace.component.html',
})
export class LiveApp implements OnInit {
  readonly vm = inject(WorkspaceState);
  ngOnInit() {
    void this.vm.initialize();
  }
}
