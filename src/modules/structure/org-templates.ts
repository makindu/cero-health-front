import type { UnitDraft } from './org-rules';

type Lang = 'fr' | 'en';
interface Node { code: string; name: { fr: string; en: string }; children?: readonly Node[] }
export interface OrgTemplate { id: string; levels: Record<Lang, readonly string[]>; tree: readonly Node[] }

const n = (code: string, fr: string, en: string, children?: readonly Node[]): Node => ({ code, name: { fr, en }, ...(children ? { children } : {}) });

/** Modèles de départ : de simples points de départ que l'établissement modifie ensuite librement. */
export const ORG_TEMPLATES: readonly OrgTemplate[] = [
  {
    id: 'rehab',
    levels: { fr: ['Direction', 'Département', 'Service', 'Sous-unité'], en: ['Management', 'Department', 'Service', 'Sub-unit'] },
    tree: [n('DIR', 'Direction', 'Management', [
      n('SEC', 'Secrétariat de direction', 'Management secretariat'),
      n('AUM', 'Aumônerie', 'Chaplaincy'),
      n('HYG', 'Commission hygiène et assainissement', 'Hygiene and sanitation committee'),
      n('DMS', 'Département médico-social', 'Medico-social department', [
        n('NUR', 'Nursing', 'Nursing', [n('NUR-CON', 'Consultation', 'Consultation'), n('NUR-HOS', 'Hospitalisation', 'Inpatient care'), n('NUR-INF', 'Soins infirmiers', 'Nursing care'), n('NUR-LAB', 'Laboratoire', 'Laboratory')]),
        n('RBC', 'RBC', 'CBR', [n('RBC-SOC', 'Social', 'Social'), n('RBC-REC', 'Réception', 'Reception'), n('RBC-STA', 'Statistiques', 'Statistics'), n('RBC-REI', 'Reclassement', 'Reintegration')]),
        n('ORT', 'Orthopédie', 'Orthopaedics', [n('ORT-APP', 'Appareils', 'Devices'), n('ORT-ORT', 'Orthèses', 'Orthoses'), n('ORT-PIE', 'Pièces détachées', 'Spare parts')]),
        n('RAD', 'Radiologie', 'Radiology'),
        n('KIN', 'Kinésithérapie', 'Physiotherapy'),
      ]),
      n('DAF', 'Département administration et finances', 'Administration and finance department', [
        n('PHA', 'Pharmacie', 'Pharmacy'),
        n('COM', 'Comptabilité', 'Accounting', [n('COM-FAC', 'Facturation', 'Invoicing'), n('COM-REC', 'Recettes', 'Revenue'), n('COM-DEP', 'Dépenses', 'Expenses')]),
        n('PER', 'Personnel', 'Staff', [n('PER-TO', 'TO', 'TO'), n('PER-JOU', 'Journal', 'Journal')]),
        n('CAI', 'Caisse', 'Cash office'),
      ]),
      n('DTL', 'Département technique et logistique', 'Technical and logistics department', [
        n('TEC', 'Technique', 'Technical', [n('TEC-ENT', 'Entretien', 'Cleaning'), n('TEC-MAI', 'Maintenance', 'Maintenance'), n('TEC-GAR', 'Garage', 'Garage')]),
        n('LOG', 'Logistique', 'Logistics', [n('LOG-CUI', 'Cuisine', 'Kitchen'), n('LOG-MAG', 'Magasin', 'Store'), n('LOG-INT', 'Internat', 'Boarding')]),
      ]),
      n('DEN', "Département de l'enseignement", 'Education department', [n('ITM', 'ITM', 'ITM'), n('ESP', 'École spéciale', 'Special school')]),
    ])],
  },
  {
    id: 'hospital',
    levels: { fr: ['Direction', 'Département', 'Service'], en: ['Management', 'Department', 'Service'] },
    tree: [n('DIR', 'Direction', 'Management', [
      n('MED', 'Département médical', 'Medical department', [
        n('CEX', 'Consultation externe', 'Outpatient consultation'), n('HOS', 'Hospitalisation', 'Inpatient care'), n('MAT', 'Maternité', 'Maternity'),
        n('URG', 'Urgences', 'Emergency'), n('LAB', 'Laboratoire', 'Laboratory'), n('IMG', 'Imagerie', 'Imaging'), n('PHA', 'Pharmacie', 'Pharmacy'),
      ]),
      n('ADM', 'Administration et finances', 'Administration and finance', [n('CAI', 'Caisse', 'Cash office'), n('COM', 'Comptabilité', 'Accounting'), n('PER', 'Personnel', 'Staff')]),
    ])],
  },
];

export interface FlatUnit extends Pick<UnitDraft, 'code' | 'name'> { parentCode: string | null }

/** Modèle aplati (parents avant enfants) dans la langue demandée (le swahili reprend le français). */
export function flattenTemplate(template: OrgTemplate, lang: string): FlatUnit[] {
  const l: Lang = lang === 'en' ? 'en' : 'fr';
  const out: FlatUnit[] = [];
  const walk = (nodes: readonly Node[], parent: string | null): void => {
    for (const node of nodes) { out.push({ code: node.code, name: node.name[l], parentCode: parent }); if (node.children) walk(node.children, node.code); }
  };
  walk(template.tree, null);
  return out;
}
