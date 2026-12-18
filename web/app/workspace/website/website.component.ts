import { DatePipe } from '@angular/common';
import { Component, OnDestroy, inject } from '@angular/core';
import { WorkspaceState } from '../workspace.state';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

@Component({
  selector: 'kora-website-page',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './website.component.html',
})
export class WebsiteComponent implements OnDestroy {
  readonly vm = inject(WorkspaceState);

  activeTab: 'general' | 'contact' | 'services' | 'posts' = 'general';
  copied = false;

  draftPrimary = '';
  draftSecondary = '';

  uploadingLogo = false;
  uploadingPostMedia = false;
  logoDragOver = false;
  postDragOver = false;
  selectedPostFile: File | null = null;
  selectedPostPreviewUrl = '';
  selectedPostMediaType: 'image' | 'video' | 'none' = 'none';

  get currentPrimary(): string {
    return this.draftPrimary || this.vm.website?.primary_color || '#0ea5e9';
  }

  get currentSecondary(): string {
    return this.draftSecondary || this.vm.website?.secondary_color || '#0284c7';
  }

  get publicUrl(): string {
    const slug = this.vm.website?.slug || 'mon-entreprise';
    if (typeof window !== 'undefined') {
      const host = window.location.hostname.toLowerCase();
      if (host === 'app.koradesk.net') {
        return `https://www.koradesk.net/site/${slug}`;
      }
      return `${window.location.origin}/site/${slug}`;
    }
    return `https://www.koradesk.net/site/${slug}`;
  }

  ngOnDestroy() {
    this.clearSelectedPostFile();
  }

  onPrimaryChange(value: string) {
    this.draftPrimary = value;
  }

  onSecondaryChange(value: string) {
    this.draftSecondary = value;
  }

  formatFileSize(bytes: number): string {
    if (!bytes || bytes < 1024) return `${bytes || 0} o`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
  }

  async onLogoSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.uploadLogoFile(file);
  }

  onLogoDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.logoDragOver = true;
  }

  onLogoDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.logoDragOver = false;
  }

  onLogoDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.logoDragOver = false;
    const file = event.dataTransfer?.files?.[0];
    if (file) void this.uploadLogoFile(file);
  }

  private async uploadLogoFile(file: File) {
    if (!file.type.startsWith('image/')) {
      this.vm.websiteError = 'Veuillez sélectionner une image (PNG, JPG, WebP, GIF ou SVG) pour le logo.';
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      this.vm.websiteError = 'Le logo dépasse la limite de 10 Mo.';
      return;
    }

    this.uploadingLogo = true;
    this.vm.websiteError = '';
    this.vm.websiteMessage = '';
    try {
      const uploaded = await this.vm.uploadWebsiteMedia(file);
      await this.vm.saveWebsite({ logo_url: uploaded.url });
      this.vm.websiteMessage = 'Logo importé et enregistré sur votre site vitrine !';
    } catch (e: any) {
      this.vm.websiteError = e?.message || 'Impossible d’importer le logo.';
    } finally {
      this.uploadingLogo = false;
    }
  }

  async removeLogo() {
    if (!this.vm.website?.logo_url) return;
    await this.vm.saveWebsite({ logo_url: '' });
  }

  onPostFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.applyPostFile(file, input);
  }

  onPostDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.postDragOver = true;
  }

  onPostDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.postDragOver = false;
  }

  onPostDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.postDragOver = false;
    const file = event.dataTransfer?.files?.[0];
    if (file) this.applyPostFile(file);
  }

  private applyPostFile(file: File, input?: HTMLInputElement) {
    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');
    if (!isImage && !isVideo) {
      this.vm.websiteError = 'Format non supporté. Choisissez une image (PNG, JPG, WebP, GIF) ou une vidéo (MP4, WebM, MOV).';
      if (input) input.value = '';
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      this.vm.websiteError = 'Le fichier dépasse la limite autorisée de 10 Mo.';
      if (input) input.value = '';
      return;
    }

    this.clearSelectedPostFile();
    this.vm.websiteError = '';
    this.selectedPostFile = file;
    this.selectedPostMediaType = isVideo ? 'video' : 'image';
    if (typeof URL !== 'undefined') {
      this.selectedPostPreviewUrl = URL.createObjectURL(file);
    }
  }

  clearSelectedPostFile(fileInput?: HTMLInputElement) {
    if (this.selectedPostPreviewUrl && typeof URL !== 'undefined') {
      URL.revokeObjectURL(this.selectedPostPreviewUrl);
    }
    this.selectedPostFile = null;
    this.selectedPostPreviewUrl = '';
    this.selectedPostMediaType = 'none';
    if (fileInput) fileInput.value = '';
  }

  async saveGeneral(
    title: string,
    tagline: string,
    about: string,
    slug: string,
  ) {
    const primary = this.currentPrimary;
    const secondary = this.currentSecondary;
    await this.vm.saveWebsite({
      title,
      tagline,
      about_text: about,
      primary_color: primary,
      secondary_color: secondary,
      slug,
    });
    if (!this.vm.websiteError) {
      this.draftPrimary = '';
      this.draftSecondary = '';
    }
  }

  async saveContact(email: string, address: string) {
    await this.vm.saveWebsite({
      phone: '',
      whatsapp: '',
      email,
      address,
    });
  }

  async addService(titleInput: HTMLInputElement, descInput: HTMLTextAreaElement) {
    const title = titleInput.value.trim();
    const desc = descInput.value.trim();
    if (!title) return;
    const services = [...(this.vm.website?.services || []), { title, description: desc }];
    await this.vm.saveWebsite({ services });
    titleInput.value = '';
    descInput.value = '';
  }

  async removeService(index: number) {
    const services = (this.vm.website?.services || []).filter((_, i) => i !== index);
    await this.vm.saveWebsite({ services });
  }

  async togglePublish() {
    if (!this.vm.website) return;
    await this.vm.saveWebsite({ is_published: !this.vm.website.is_published });
  }

  async addPost(
    titleInput: HTMLInputElement,
    contentInput: HTMLTextAreaElement,
    fileInput: HTMLInputElement,
  ) {
    const title = titleInput.value.trim();
    const content = contentInput.value.trim();
    if (!title || !content) {
      this.vm.websiteError = 'Veuillez saisir un titre et un contenu pour la publication.';
      return;
    }

    let media_url = '';
    let media_type: 'image' | 'video' | 'none' = 'none';

    if (this.selectedPostFile) {
      this.uploadingPostMedia = true;
      this.vm.websiteError = '';
      try {
        const uploaded = await this.vm.uploadWebsiteMedia(this.selectedPostFile);
        media_url = uploaded.url;
        media_type = uploaded.media_type;
      } catch (e: any) {
        this.vm.websiteError = e?.message || 'Erreur lors de l’envoi du média.';
        this.uploadingPostMedia = false;
        return;
      } finally {
        this.uploadingPostMedia = false;
      }
    }

    await this.vm.createWebsitePost({
      title,
      content,
      media_url,
      media_type,
    });

    if (!this.vm.websiteError) {
      titleInput.value = '';
      contentInput.value = '';
      this.clearSelectedPostFile(fileInput);
    }
  }

  async deletePost(id: string) {
    if (!confirm('Supprimer cette publication ?')) return;
    await this.vm.deleteWebsitePost(id);
  }

  goPostsPage(page: number) {
    if (page < 1 || page > this.vm.websitePostsPageCount) return;
    void this.vm.loadWebsite(page);
  }

  copyLink() {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(this.publicUrl);
      this.copied = true;
      setTimeout(() => (this.copied = false), 2500);
    }
  }

  openPreview() {
    if (typeof window !== 'undefined') {
      window.open(this.publicUrl, '_blank');
    }
  }
}
