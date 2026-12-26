export type Role = 'admin' | 'manager' | 'member' | 'requester';
export type User = {
  id: string;
  name: string;
  email: string;
  is_operator: boolean;
  totp_enabled?: boolean;
};
export type Member = {
  id: string;
  name: string;
  email?: string;
  role: Role;
  totp_enabled?: boolean;
};
export type TenantBranding = {
  found: boolean;
  organisation_id?: string;
  slug?: string;
  name?: string;
  title?: string;
  sector?: string;
  logo_url?: string;
  primary_color?: string;
};
export type Comment = {
  id: string;
  user_id: string;
  body: string;
  created_at: string;
  file_id?: string | null;
  file_name?: string | null;
};
export type Subscription = {
  plan: string;
  status: string;
  accessAllowed: boolean;
  trial_ends_at: string | null;
  paid_through: string | null;
  grace_days: number;
};
export type OrgModuleKey =
  | 'dashboard'
  | 'cabinet'
  | 'dossiers'
  | 'tickets'
  | 'projects'
  | 'reviews'
  | 'chat'
  | 'audit';

export const ORG_MODULES_CATALOG: Array<{ key: OrgModuleKey; label: string; short: string }> = [
  { key: 'cabinet', label: '💼 Cabinet comptable (FNE, Banques, Lettres)', short: 'Cabinet' },
  { key: 'dossiers', label: '📁 Dossiers clients & Portail dépôt', short: 'Dossiers' },
  { key: 'dashboard', label: '📊 Tableau de bord', short: 'Tableau de bord' },
  { key: 'tickets', label: '🎫 Tickets & Board', short: 'Tickets' },
  { key: 'projects', label: '🗂️ Projets', short: 'Projets' },
  { key: 'reviews', label: '📓 Journal', short: 'Journal' },
  { key: 'chat', label: '💬 Messagerie', short: 'Messagerie' },
  { key: 'audit', label: '🕒 Historique d’audit', short: 'Historique' },
];

export type OperatorOrganisation = {
  id: string;
  name: string;
  plan: string;
  status: string;
  sector?: string;
  enabled_modules?: string[] | null;
  created_at?: string;
  paid_through?: string | null;
  trial_ends_at?: string | null;
  members_count?: number;
  tickets_count?: number;
};
export type Org = {
  id: string;
  name: string;
  role: Role;
  sector: string;
  slug?: string | null;
  enabled_modules?: string[] | null;
};
export type TimeEntry = {
  id: string;
  ticket_id: string;
  user_id: string;
  duration_minutes: number;
  description?: string | null;
  billable: boolean;
  created_at: string;
  user_name?: string;
};
export type Ticket = {
  id: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  category: string;
  assignee_id: string | null;
  project_id?: string | null;
  project_title?: string | null;
  created_by?: string;
  created_at?: string;
  total_time_minutes?: number;
};
export type Milestone = {
  id: string;
  title: string;
  completed: boolean;
  due_at: string | null;
};
export type Project = {
  id: string;
  title: string;
  milestones: Milestone[];
};
export type WebsiteServiceItem = {
  title: string;
  description: string;
  icon?: string;
};
export type WebsitePost = {
  id: string;
  organisation_id?: string;
  title: string;
  content: string;
  media_url?: string;
  media_type: 'image' | 'video' | 'none';
  published_at: string;
  created_at?: string;
};
export type OrganisationWebsite = {
  organisation_id: string;
  slug: string;
  title: string;
  tagline: string;
  about_text: string;
  logo_url: string;
  primary_color: string;
  secondary_color: string;
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  services: WebsiteServiceItem[];
  custom_domain?: string | null;
  is_published: boolean;
  created_at?: string;
  updated_at?: string;
};
