import { computed, ref } from 'vue';
import { useConfigStore } from '@/Stores/config';
import { useSessionStore } from '@/Stores/session';
import { nombre } from '@/lib/montant';
import type { IdApp } from '@/lib/teintes';

export type TypeOperation = 'tickets' | 'bagages' | 'courrier' | 'intl';

export interface OperationDuJour {
    uuid: string;
    type: TypeOperation;
    ref: string;
    client: string;
    telephone: string;
    heure: string; // HH:MM
    detail: string;
    montant: number;
    mobileMoney?: boolean;
}

export const APP_DE_TYPE: Record<TypeOperation, IdApp> = { tickets: 'tickets', bagages: 'bagages', courrier: 'courrier', intl: 'intl' };
export const LIBELLE_TYPE: Record<TypeOperation, string> = { tickets: 'Ticket', bagages: 'Bagage', courrier: 'Courrier', intl: 'Courrier international' };

type Ligne = Record<string, unknown>;
const texte = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const hhmm = (v: unknown): string => texte(v).slice(0, 5);

// Opérations de la journée de tous les modules visibles par l'utilisateur, au même
// format. Même règle que l'ancien tableau de bord : un agent ne voit que ses propres
// opérations, admin et chef de gare voient tout.
export function useOperationsDuJour() {
    const session = useSessionStore();
    const config = useConfigStore();
    const operations = ref<OperationDuJour[]>([]);
    const chargees = ref(false);

    const userIdFiltre = computed(() => (['super_admin', 'admin', 'chef_gare'].includes(session.role) ? null : session.userId));
    const actif = (module: 'ticket' | 'bagage' | 'courrier' | 'courrier_international') => session.peutModule(module) && config.moduleActif(module);

    async function charger(): Promise<void> {
        if (!session.agenceId) return;
        const agence = session.agenceId;
        const filtre = userIdFiltre.value;
        const vide = Promise.resolve([] as Ligne[]);
        const [tickets, bagages, courriers, intl] = await Promise.all([
            actif('ticket') ? (window.api.vente.ventesDuJour(agence, undefined, filtre) as Promise<Ligne[]>) : vide,
            actif('bagage') ? (window.api.bagage.duJour(agence, undefined, filtre) as Promise<Ligne[]>) : vide,
            actif('courrier') ? (window.api.courrier.duJour(agence, undefined, filtre) as Promise<Ligne[]>) : vide,
            actif('courrier_international') ? (window.api.courrierInternational.duJour(agence, undefined, filtre) as Promise<Ligne[]>) : vide,
        ]);

        const liste: OperationDuJour[] = [
            ...tickets.map((t): OperationDuJour => ({
                uuid: texte(t.uuid), type: 'tickets', ref: texte(t.numero_ticket),
                client: texte(t.client) || 'Client', telephone: texte(t.client_telephone), heure: hhmm(t.heure),
                detail: [texte(t.trajet), t.numero_place ? `place ${t.numero_place}` : ''].filter(Boolean).join(' · '),
                montant: typeof t.total === 'number' ? t.total : nombre(t.montant as number) + nombre(t.timbre as number),
                mobileMoney: t.mode_paiement === 'mobile_money',
            })),
            ...bagages.map((b): OperationDuJour => ({
                uuid: texte(b.uuid), type: 'bagages', ref: texte(b.numero_bagage),
                client: texte(b.client) || 'Sans nom', telephone: texte(b.client_telephone), heure: hhmm(b.heure),
                detail: [texte(b.description), b.destination ? `→ ${texte(b.destination)}` : ''].filter(Boolean).join(' ') || (b.numero_ticket ? `Ticket ${texte(b.numero_ticket)}` : 'Bagage'),
                montant: nombre(b.montant as number),
                mobileMoney: b.mode_paiement === 'mobile_money',
            })),
            ...courriers.map((c): OperationDuJour => ({
                uuid: texte(c.uuid), type: 'courrier', ref: texte(c.numero_courrier),
                client: texte(c.destinataire) || 'Destinataire', telephone: texte(c.destinataire_telephone), heure: hhmm(c.heure),
                detail: c.destination ? `→ ${texte(c.destination)}` : 'Courrier',
                montant: nombre(c.montant_total as number),
                mobileMoney: c.mode_paiement === 'mobile_money',
            })),
            ...intl.map((c): OperationDuJour => ({
                uuid: texte(c.uuid), type: 'intl', ref: texte(c.numero_courrier),
                client: texte(c.destinataire) || 'Destinataire', telephone: texte(c.destinataire_telephone), heure: hhmm(c.heure),
                detail: c.destination ? `→ ${texte(c.destination)}` : 'Courrier international',
                montant: nombre(c.montant_total as number),
                mobileMoney: c.mode_paiement === 'mobile_money',
            })),
        ];

        // Plus récentes d'abord (HH:MM tri lexicographique : même jour).
        liste.sort((a, b) => b.heure.localeCompare(a.heure));
        operations.value = liste;
        chargees.value = true;
    }

    return { operations, chargees, charger };
}
