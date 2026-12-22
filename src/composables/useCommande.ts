import { ref } from 'vue';

// État partagé de la palette de commande (Ctrl K) : l'en-tête l'ouvre, la mise en
// page l'affiche, le clavier la ferme.
const ouverte = ref(false);

export function useCommande() {
    return {
        ouverte,
        ouvrir: () => { ouverte.value = true; },
        fermer: () => { ouverte.value = false; },
    };
}
