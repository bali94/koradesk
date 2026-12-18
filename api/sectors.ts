// Shared onboarding presets. A sector only proposes categories; it never limits features.
export const sectorTemplates = [
    {
        id: 'general', label: 'Général / plusieurs activités', categories: ['Général', 'Direction', 'Administration', 'Informatique', 'Maintenance', 'Commercial', 'Logistique']
    },
    {
        id: 'business', label: 'Entreprises et PME', categories: ['Général', 'Administration', 'Commercial', 'Achats', 'Informatique', 'Logistique']
    },
    {
        id: 'it', label: 'Informatique et assistance', categories: ['Général', 'Accès et comptes', 'Logiciels', 'Matériel', 'Réseau', 'Maintenance']
    },
    {
        id: 'industry', label: 'Industrie et ateliers', categories: ['Général', 'Maintenance', 'Production', 'Qualité', 'Achats', 'Logistique']
    },
    {
        id: 'nonprofit', label: 'Associations et ONG', categories: ['Général', 'Missions terrain', 'Logistique', 'Partenariats', 'Administration', 'Événements']
    },
    {
        id: 'property', label: 'Immobilier et gestion de sites', categories: ['Général', 'Interventions', 'Demandes occupants', 'Prestataires', 'Entretien', 'Administration']
    },
    {
        id: 'education', label: 'Écoles et formation', categories: ['Général', 'Administration', 'Pédagogie', 'Maintenance', 'Informatique', 'Événements']
    },
    {
        id: 'accounting', label: 'Cabinet d’expertise comptable', categories: ['Général', 'Tenue comptable', 'Déclarations fiscales (DGI)', 'Social & Paie (CNPS)', 'Audit & Révision', 'Rapprochement bancaire', 'Juridique & Secrétariat']
    }
];
export function sectorTemplate(id: unknown) {
    return sectorTemplates.find(s => s.id === id);
}
