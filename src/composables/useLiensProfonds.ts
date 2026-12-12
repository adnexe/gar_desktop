import { onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

interface Options {
    /** Charge la liste de l'écran (les détails se cherchent dedans). */
    charger: () => Promise<void> | void;
    /** `?nouveau=1` : ouvre le formulaire de saisie (raccourci F2, accueil). */
    nouveau?: () => void;
    /** `?voir=<uuid>` : ouvre le détail d'une opération (bouton « Réimprimer » de l'accueil). */
    voir?: (uuid: string) => Promise<void> | void;
    /** `?finDeCaisse=1` : ouvre la fin de caisse (bouton de l'accueil). */
    finDeCaisse?: () => Promise<void> | void;
}

// Liens venant de l'accueil, de la palette Ctrl K ou des raccourcis clavier. Chaque lien est
// consommé une seule fois puis retiré de l'adresse, pour ne pas se rouvrir à l'actualisation.
export function useLiensProfonds({ charger, nouveau, voir, finDeCaisse }: Options) {
    const route = useRoute();
    const router = useRouter();

    async function appliquer(): Promise<void> {
        const { nouveau: n, voir: v, finDeCaisse: f } = route.query;
        if (!n && !v && !f) return;
        await router.replace({ name: route.name as string, query: {} });
        if (n && nouveau) nouveau();
        if (f && finDeCaisse) await finDeCaisse();
        if (typeof v === 'string' && v && voir) await voir(v);
    }

    onMounted(async () => {
        await charger();
        await appliquer();
    });

    // Déjà sur l'écran quand le raccourci est utilisé : le composant n'est pas remonté.
    watch(() => route.query, () => { void appliquer(); });
}
