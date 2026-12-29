import { computed } from 'vue';
import { useConfigStore } from '@/Stores/config';
import { useSessionStore } from '@/Stores/session';
import type { IdApp } from '@/lib/teintes';

export interface EntreeNavigation { id: IdApp; titre: string; court: string; route: string }
export interface GroupeNavigation { titre: string; entrees: EntreeNavigation[] }

// Entrées de navigation (menu latéral ET barre flottante) : mêmes règles d'accès partout.
// Module autorisé pour l'agent ET actif dans l'entreprise ; Voyages/Tarifs/Véhicules/Chauffeurs
// suivent le module ticket ; Agents = chef de gare / super admin.
export function useEntreesNavigation() {
    const session = useSessionStore();
    const config = useConfigStore();

    const groupes = computed<GroupeNavigation[]>(() => {
        const guichet: EntreeNavigation[] = [];
        if (session.peutModule('ticket') && config.moduleActif('ticket')) guichet.push({ id: 'tickets', titre: 'Vente de tickets', court: 'Tickets', route: 'vente' });
        if (session.peutModule('bagage') && config.moduleActif('bagage')) guichet.push({ id: 'bagages', titre: 'Bagages', court: 'Bagages', route: 'bagages' });
        if (session.peutModule('courrier') && config.moduleActif('courrier')) guichet.push({ id: 'courrier', titre: 'Courrier', court: 'Courrier', route: 'courrier' });
        if (session.peutModule('courrier_international') && config.moduleActif('courrier_international')) guichet.push({ id: 'intl', titre: 'Courrier international', court: 'Inter.', route: 'courrier-international' });

        // Chacun verse ce qu'il a vendu.
        if (session.agentId || session.role === 'super_admin') guichet.push({ id: 'versement', titre: 'Versement', court: 'Versement', route: 'versement' });

        const exploitation: EntreeNavigation[] = [];
        if (config.moduleActif('ticket')) {
            exploitation.push(
                { id: 'voyages', titre: 'Voyages', court: 'Voyages', route: 'voyages' },
                { id: 'tarifs', titre: 'Tarifs', court: 'Tarifs', route: 'tarifs' },
                { id: 'vehicules', titre: 'Véhicules', court: 'Véhicules', route: 'vehicules' },
                { id: 'chauffeurs', titre: 'Chauffeurs', court: 'Chauffeurs', route: 'chauffeurs' },
            );
        }
        if (config.moduleActif('convoi')) exploitation.push({ id: 'convois', titre: 'Convois', court: 'Convois', route: 'convois' });

        const administration: EntreeNavigation[] = [{ id: 'historique', titre: 'Historique', court: 'Historique', route: 'historique' }];
        if (['chef_gare', 'super_admin'].includes(session.role)) administration.push({ id: 'agents', titre: 'Agents', court: 'Agents', route: 'agents' });
        administration.push({ id: 'parametres', titre: 'Paramètres', court: 'Réglages', route: 'parametres' });

        return [
            { titre: 'Guichet', entrees: guichet },
            { titre: 'Exploitation', entrees: exploitation },
            { titre: 'Administration', entrees: administration },
        ].filter((g) => g.entrees.length > 0);
    });

    // Barre flottante : l'essentiel visible (guichet, voyages, historique), le reste dans « Plus ».
    const toutes = computed(() => groupes.value.flatMap((g) => g.entrees));
    const directes = computed(() => toutes.value.filter((e) => ['tickets', 'bagages', 'courrier', 'intl', 'versement', 'voyages', 'historique'].includes(e.id)));
    const reste = computed(() => toutes.value.filter((e) => !directes.value.includes(e)));

    return { groupes, directes, reste };
}
