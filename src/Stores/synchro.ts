import { defineStore } from 'pinia';
import { ref } from 'vue';

export interface EtatSynchro {
    active: boolean;
    depuis: string | null;
    enAttente: number;
    refuses: number;
    plusAncienAt: string | null;
    dernierEnvoiAt: string | null;
    enRetard: boolean;
}

// État de l'interrupteur « Synchronisation » (Paramètres). Partagé entre le
// bandeau d'avertissement, l'en-tête et les Paramètres : tous doivent dire la
// même chose au même moment.
export const useSynchroStore = defineStore('synchro', () => {
    // Actif tant qu'on n'a pas lu le contraire : même défaut que la caisse.
    const active = ref(true);
    const depuis = ref<string | null>(null);
    const enAttente = ref(0);
    const refuses = ref(0);
    const plusAncienAt = ref<string | null>(null);
    const dernierEnvoiAt = ref<string | null>(null);
    const enRetard = ref(false);
    // « Plus tard » : partagé par tous les écrans, l'alerte revient ensuite.
    const alerteReporteeJusqua = ref(0);

    function appliquer(etat: EtatSynchro): void {
        active.value = etat.active;
        depuis.value = etat.depuis;
        enAttente.value = etat.enAttente;
        refuses.value = etat.refuses;
        plusAncienAt.value = etat.plusAncienAt ?? null;
        dernierEnvoiAt.value = etat.dernierEnvoiAt ?? null;
        enRetard.value = etat.enRetard === true;
    }

    async function charger(): Promise<void> {
        try {
            appliquer(await window.api.config.synchroEtat());
        } catch {
            // IPC indisponible un instant : on garde le dernier état connu.
        }
    }

    async function definir(actif: boolean, acteurUserId: number): Promise<void> {
        appliquer(await window.api.config.definirSynchro({ active: actif, acteurUserId }));
    }

    function reporterAlerte(minutes: number): void {
        alerteReporteeJusqua.value = Date.now() + minutes * 60_000;
    }

    return { active, depuis, enAttente, refuses, plusAncienAt, dernierEnvoiAt, enRetard, alerteReporteeJusqua, charger, definir, reporterAlerte };
});
