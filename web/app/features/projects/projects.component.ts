import { Component, inject } from '@angular/core';
import { Milestone, Project, Ticket } from '../../workspace/workspace.models';
import { WorkspaceState } from '../../workspace/workspace.state';

@Component({
  selector: 'kora-projects-page',
  standalone: true,
  templateUrl: './projects.component.html',
})
export class ProjectsComponent {
  readonly vm = inject(WorkspaceState);
  page = 1;
  readonly pageSize = 10;
  selectedProjectId: string | null = null;

  get pageCount(): number {
    return Math.max(1, Math.ceil(this.vm.projects.length / this.pageSize));
  }

  get pagedProjects(): Project[] {
    const start = (this.page - 1) * this.pageSize;
    return this.vm.projects.slice(start, start + this.pageSize);
  }

  get selectedProject(): Project | null {
    if (!this.selectedProjectId) return null;
    return this.vm.projects.find((p) => p.id === this.selectedProjectId) ?? null;
  }

  toggleProject(project: Project) {
    this.selectedProjectId = this.selectedProjectId === project.id ? null : project.id;
  }

  goPage(next: number) {
    if (next < 1 || next > this.pageCount) return;
    this.page = next;
  }

  projectTickets(projectId: string): Ticket[] {
    return this.vm.tickets.filter((t) => t.project_id === projectId);
  }

  completedMilestones(project: Project): number {
    return (project.milestones || []).filter((m) => m.completed).length;
  }

  progressPercent(project: Project): number {
    const total = project.milestones?.length || 0;
    if (!total) return 0;
    return Math.round((this.completedMilestones(project) / total) * 100);
  }

  openTicket(ticket: Ticket) {
    this.vm.selectTab('Tickets');
    void this.vm.selectTicket(ticket);
  }

  async createProject(event: Event, input: HTMLInputElement) {
    event.preventDefault();
    const title = input.value.trim();
    if (!title) return;
    await this.vm.run(async () => {
      const created = await this.vm.api('projects', 'POST', { title });
      this.vm.projects = [{ ...created, milestones: [] }, ...this.vm.projects];
      this.page = 1;
      this.selectedProjectId = created.id;
      input.value = '';
      this.vm.message = 'Projet créé.';
    });
  }

  async addMilestone(
    event: Event,
    project: Project,
    title: HTMLInputElement,
    date: HTMLInputElement,
  ) {
    event.preventDefault();
    await this.vm.run(async () => {
      await this.vm.api('projects/' + project.id + '/milestones', 'POST', {
        title: title.value,
        dueAt: date.value || null,
      });
      project.milestones = await this.vm.api('projects/' + project.id + '/milestones');
      title.value = '';
      date.value = '';
    });
  }

  async complete(project: Project, m: Milestone, completed: boolean) {
    await this.vm.run(async () => {
      const saved = await this.vm.api('projects/' + project.id + '/milestones/' + m.id, 'PATCH', {
        completed,
      });
      m.completed = saved.completed;
    });
  }

  async deleteProject(project: Project, event?: Event) {
    event?.stopPropagation();
    if (!this.vm.canManage) return;
    if (
      !confirm(
        `Supprimer le projet « ${project.title} » et ses jalons ? Les tickets associés seront conservés (sans projet).`,
      )
    )
      return;
    await this.vm.run(async () => {
      await this.vm.api('projects/' + project.id, 'DELETE');
      this.vm.projects = this.vm.projects.filter((p) => p.id !== project.id);
      if (this.selectedProjectId === project.id) this.selectedProjectId = null;
      if (this.page > this.pageCount) this.page = this.pageCount;
      this.vm.tickets = this.vm.tickets.map((t) =>
        t.project_id === project.id ? { ...t, project_id: null, project_title: null } : t,
      );
      this.vm.pagedTickets = this.vm.pagedTickets.map((t) =>
        t.project_id === project.id ? { ...t, project_id: null, project_title: null } : t,
      );
      if (this.vm.selected?.project_id === project.id) {
        this.vm.selected = { ...this.vm.selected, project_id: null, project_title: null };
      }
      this.vm.message = 'Projet supprimé.';
    });
  }
}
