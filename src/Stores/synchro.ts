import { defineStore } from 'pinia';
import { ref } from 'vue';

export interface EtatSynchro {
    active: boolean;
    depuis: string | null;
    enAttente: number;
    refuses: number;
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

    function appliquer(etat: EtatSynchro): void {
        active.value = etat.active;
        depuis.value = etat.depuis;
        enAttente.value = etat.enAttente;
        refuses.value = etat.refuses;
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

    return { active, depuis, enAttente, refuses, charger, definir };
});
