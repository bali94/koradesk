import { Component, inject } from '@angular/core';
import { WorkspaceState } from '../../workspace/workspace.state';
@Component({
  selector: 'kora-categories-page',
  standalone: true,
  templateUrl: './categories.component.html',
})
export class CategoriesComponent {
  readonly vm = inject(WorkspaceState);
  async addCategory(event: Event, input: HTMLInputElement) {
    event.preventDefault();
    await this.vm.run(async () => {
      await this.vm.api('categories', 'POST', {
        name: input.value,
      });
      this.vm.categories = await this.vm.api('categories');
      input.value = '';
    });
  }
}
