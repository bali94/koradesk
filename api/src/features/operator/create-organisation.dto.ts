/** Runtime validation is performed by OperatorService before any write. */
export interface CreateOrganisationDto {
  organisation: string;
  sector?: string;
  name?: string;
  email: string;
  password?: string;
  existingAdmin?: boolean;
  plan?: string;
  status?: string;
  enabledModules?: string[];
}
