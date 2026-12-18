import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDropList,
  CdkDropListGroup,
} from '@angular/cdk/drag-drop';
import { Component, inject } from '@angular/core';
import { Ticket } from '../../workspace/workspace.models';
import { WorkspaceState } from '../../workspace/workspace.state';
@Component({
  selector: 'kora-tickets-page',
  standalone: true,
  imports: [CdkDrag, CdkDragHandle, CdkDropList, CdkDropListGroup],
  templateUrl: './tickets.component.html',
})
export class TicketsComponent {
  readonly vm = inject(WorkspaceState);
  private searchTimer: any = null;

  onSearchInput(value: string) {
    this.vm.query = value;
    if (this.vm.view === 'Tickets') {
      if (this.searchTimer) clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => {
        void this.vm.loadTicketsPage(1);
      }, 250);
    }
  }

  onFilterChange() {
    if (this.vm.view === 'Tickets') {
      void this.vm.loadTicketsPage(1);
    }
  }

  goTicketsPage(page: number) {
    if (page < 1 || page > this.vm.ticketPageCount) return;
    void this.vm.loadTicketsPage(page);
  }

  async dropTicket(event: CdkDragDrop<string>) {
    const ticket = event.item.data as Ticket,
      status = event.container.data;
    if (ticket.status === status) return;
    await this.vm.run(async () => {
      const saved = await this.vm.api('tickets/' + ticket.id, 'PATCH', {
        status,
      });
      this.vm.tickets = this.vm.tickets.map((t) => (t.id === saved.id ? saved : t));
      this.vm.pagedTickets = this.vm.pagedTickets.map((t) => (t.id === saved.id ? saved : t));
      if (this.vm.selected?.id === saved.id) this.vm.selected = saved;
      this.vm.message = 'Statut enregistré.';
    });
  }
  async createTicket(
    event: Event,
    title: string,
    description: string,
    priority: string,
    category: string,
    assigneeId?: string,
    projectId?: string,
  ) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      this.vm.error = 'Veuillez saisir un titre pour le ticket.';
      return;
    }
    await this.vm.run(async () => {
      const created = await this.vm.api('tickets', 'POST', {
        title: cleanTitle,
        description: description.trim(),
        priority: priority || 'normal',
        category: category || this.vm.categories[0]?.name || 'Général',
        assigneeId: assigneeId || null,
        projectId: projectId || null,
      });
      this.vm.tickets = [created, ...this.vm.tickets.filter((t) => t.id !== created.id)];
      this.vm.query = '';
      this.vm.priorityFilter = '';
      this.vm.assigneeFilter = '';
      this.vm.creating = false;
      if (this.vm.view === 'Tickets') {
        await this.vm.loadTicketsPage(1);
      }
      this.vm.message = created.project_title
        ? `Ticket enregistré et associé au projet « ${created.project_title} ».`
        : 'Ticket enregistré.';
    });
  }
  async patchTicket(body: unknown) {
    const ticket = this.vm.selected;
    if (!ticket) return;
    await this.vm.run(async () => {
      const saved = await this.vm.api('tickets/' + ticket.id, 'PATCH', body);
      this.vm.tickets = this.vm.tickets.map((t) => (t.id === saved.id ? saved : t));
      this.vm.pagedTickets = this.vm.pagedTickets.map((t) => (t.id === saved.id ? saved : t));
      this.vm.selected = saved;
      this.vm.message = 'Ticket mis à jour.';
    });
  }
  async deleteTicket(ticket: Ticket, event?: Event) {
    event?.stopPropagation();
    if (!this.vm.canManage) return;
    if (!confirm(`Supprimer définitivement le ticket « ${ticket.title} » ?`)) return;
    await this.vm.run(async () => {
      await this.vm.api('tickets/' + ticket.id, 'DELETE');
      this.vm.tickets = this.vm.tickets.filter((t) => t.id !== ticket.id);
      this.vm.pagedTickets = this.vm.pagedTickets.filter((t) => t.id !== ticket.id);
      this.vm.ticketTotal = Math.max(0, this.vm.ticketTotal - 1);
      if (this.vm.selected?.id === ticket.id) {
        this.vm.selected = null;
        this.vm.comments = [];
        this.vm.timeEntries = [];
      }
      if (this.vm.view === 'Tickets' && !this.vm.pagedTickets.length && this.vm.ticketPage > 1) {
        await this.vm.loadTicketsPage(this.vm.ticketPage - 1);
      }
      this.vm.message = 'Ticket supprimé.';
    });
  }
  async addComment(event: Event, input: HTMLTextAreaElement, fileInput?: HTMLInputElement) {
    event.preventDefault();
    if (!this.vm.selected) return;
    const ticket = this.vm.selected;
    const file = fileInput?.files?.[0];
    await this.vm.run(async () => {
      if (file) {
        const formData = new FormData();
        formData.append('body', input.value);
        formData.append('file', file);
        await this.vm.api('tickets/' + ticket.id + '/comments', 'POST', formData);
      } else {
        await this.vm.api('tickets/' + ticket.id + '/comments', 'POST', {
          body: input.value,
        });
      }
      this.vm.comments = await this.vm.api('tickets/' + ticket.id + '/comments');
      input.value = '';
      if (fileInput) fileInput.value = '';
    });
  }
  timerRunning = false;
  timerSeconds = 0;
  private timerInterval: any = null;

  startTimer() {
    if (this.timerRunning) return;
    this.timerRunning = true;
    this.timerInterval = setInterval(() => {
      this.timerSeconds++;
    }, 1000);
  }

  async stopTimer(desc = 'Session de travail chronométrée') {
    if (!this.timerRunning) return;
    clearInterval(this.timerInterval);
    this.timerRunning = false;
    const minutes = Math.max(1, Math.round(this.timerSeconds / 60));
    this.timerSeconds = 0;
    await this.vm.addTimeEntry(minutes, desc, true);
  }

  cancelTimer() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    this.timerRunning = false;
    this.timerSeconds = 0;
  }

  get timerFormatted(): string {
    const m = Math.floor(this.timerSeconds / 60);
    const s = this.timerSeconds % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }

  async addManualTime(
    event: Event,
    minutesInput: HTMLInputElement,
    descInput: HTMLInputElement,
    billableInput: HTMLInputElement,
  ) {
    event.preventDefault();
    const minutes = parseInt(minutesInput.value, 10);
    if (!minutes || minutes <= 0) return;
    await this.vm.addTimeEntry(minutes, descInput.value, billableInput.checked);
    minutesInput.value = '';
    descInput.value = '';
  }

  async deleteTimeEntry(entryId: string) {
    await this.vm.deleteTimeEntry(entryId);
  }

  async downloadCommentFile(comment: any) {
    if (!this.vm.selected || !comment.file_id) return;
    const ticket = this.vm.selected;
    await this.vm.run(async () => {
      const blob = await this.vm.api('tickets/' + ticket.id + '/comments/' + comment.id + '/file');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = comment.file_name || 'fichier';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });
  }
}
