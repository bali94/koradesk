import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { WorkspaceState } from '../../workspace/workspace.state';
import { Ticket } from '../../workspace/workspace.models';

@Component({
  selector: 'kora-dashboard-page',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent {
  readonly vm = inject(WorkspaceState);

  get totalTickets() {
    return this.vm.tickets.length;
  }

  get openTickets() {
    return this.vm.tickets.filter((t) => t.status === 'new' || t.status === 'in_progress').length;
  }

  get resolvedTickets() {
    return this.vm.tickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length;
  }

  get criticalTickets() {
    return this.vm.tickets.filter(
      (t) => t.priority === 'critical' && t.status !== 'resolved' && t.status !== 'closed',
    ).length;
  }

  get resolutionRate(): number {
    if (!this.totalTickets) return 0;
    return Math.round((this.resolvedTickets / this.totalTickets) * 100);
  }

  get totalHoursSpent(): string {
    const totalMinutes = this.vm.tickets.reduce(
      (sum, t) => sum + (t.total_time_minutes || 0),
      0,
    );
    return this.vm.formatDuration(totalMinutes);
  }

  get priorities() {
    const total = this.totalTickets || 1;
    return this.vm.priorities.map((p) => {
      const count = this.vm.tickets.filter((t) => t.priority === p.value).length;
      return {
        ...p,
        count,
        percent: Math.round((count / total) * 100),
      };
    });
  }

  get statuses() {
    const total = this.totalTickets || 1;
    return this.vm.statuses.map((s) => {
      const count = this.vm.tickets.filter((t) => t.status === s.value).length;
      return {
        ...s,
        count,
        percent: Math.round((count / total) * 100),
      };
    });
  }

  get workload() {
    return this.vm.members.map((m) => {
      const assigned = this.vm.tickets.filter((t) => t.assignee_id === m.id);
      const active = assigned.filter((t) => t.status === 'new' || t.status === 'in_progress').length;
      const resolved = assigned.filter((t) => t.status === 'resolved' || t.status === 'closed').length;
      const totalMinutes = assigned.reduce((sum, t) => sum + (t.total_time_minutes || 0), 0);
      return {
        member: m,
        total: assigned.length,
        active,
        resolved,
        timeFormatted: this.vm.formatDuration(totalMinutes),
      };
    });
  }

  get unassignedCount(): number {
    return this.vm.tickets.filter((t) => !t.assignee_id).length;
  }

  get recentTickets(): Ticket[] {
    return this.vm.tickets.slice(0, 5);
  }

  get projectStats() {
    return this.vm.projects.map((p) => {
      const totalMilestones = p.milestones.length;
      const completedMilestones = p.milestones.filter((m) => m.completed).length;
      const percent = totalMilestones ? Math.round((completedMilestones / totalMilestones) * 100) : 0;
      return {
        project: p,
        totalMilestones,
        completedMilestones,
        percent,
      };
    });
  }

  goToTicket(t: Ticket) {
    this.vm.view = 'Tickets';
    void this.vm.selectTicket(t);
  }

  filterByAssignee(memberId: string) {
    this.vm.assigneeFilter = memberId;
    this.vm.ticketPage = 1;
    this.vm.selectTab('Tickets');
  }

  filterByPriority(priority: string) {
    this.vm.priorityFilter = priority;
    this.vm.ticketPage = 1;
    this.vm.selectTab('Tickets');
  }
}
